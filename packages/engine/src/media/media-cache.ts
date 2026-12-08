import type { Asset, AssetType } from "@video-editor/schema";

export interface CachedMediaEntry {
  src: string;
  kind: AssetType;
  element: HTMLVideoElement | HTMLAudioElement | HTMLImageElement | null;
  file?: File;
  objectUrl?: string;
  thumbnailUrl?: string;
  ready: boolean;
  failed: boolean;
  isSeeking: boolean;
  pendingSeekSec: number | null;
}

export type MediaUpdateListener = () => void;

export function isMockMediaSrc(src: string | undefined): boolean {
  if (!src) return true;
  return src.startsWith("/mock/");
}

/**
 * Quản lý tập trung media elements, File cục bộ, object URL và cơ chế seek coalescing.
 * Thuần TypeScript (không import React/Zustand) theo skill browser-media-engine.
 */
export class MediaCache {
  private readonly entries = new Map<string, CachedMediaEntry>();
  private readonly listeners = new Set<MediaUpdateListener>();

  subscribe(listener: MediaUpdateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  registerImportedFile(
    asset: Asset,
    file: File,
    objectUrl: string,
    thumbnailUrl?: string,
  ): CachedMediaEntry {
    const existing = this.entries.get(asset.src);
    if (existing) {
      existing.file = file;
      existing.objectUrl = objectUrl;
      existing.thumbnailUrl = thumbnailUrl ?? existing.thumbnailUrl;
      return existing;
    }

    const entry = this.createEntry(asset.src, asset.type, file, objectUrl, thumbnailUrl);
    this.entries.set(asset.src, entry);
    return entry;
  }

  getEntry(src: string | undefined): CachedMediaEntry | null {
    if (!src) return null;
    return this.entries.get(src) ?? null;
  }

  getFile(src: string | undefined): File | undefined {
    if (!src) return undefined;
    return this.entries.get(src)?.file;
  }

  getThumbnail(src: string | undefined): string | undefined {
    if (!src) return undefined;
    return this.entries.get(src)?.thumbnailUrl;
  }

  hasRealSource(src: string | undefined): boolean {
    if (!src || isMockMediaSrc(src)) return false;
    const entry = this.entries.get(src);
    if (entry?.file) return true;
    return src.startsWith("blob:") || src.startsWith("http://") || src.startsWith("https://");
  }

  ensureMedia(src: string | undefined, kind: AssetType): CachedMediaEntry | null {
    if (!src || isMockMediaSrc(src)) {
      return null;
    }

    const existing = this.entries.get(src);
    if (existing) {
      if (!existing.element && typeof document !== "undefined") {
        this.attachElement(existing);
      }
      return existing;
    }

    const entry = this.createEntry(src, kind);
    this.entries.set(src, entry);
    return entry;
  }

  private createEntry(
    src: string,
    kind: AssetType,
    file?: File,
    objectUrl?: string,
    thumbnailUrl?: string,
  ): CachedMediaEntry {
    const entry: CachedMediaEntry = {
      src,
      kind,
      element: null,
      file,
      objectUrl,
      thumbnailUrl,
      ready: false,
      failed: false,
      isSeeking: false,
      pendingSeekSec: null,
    };

    if (typeof document !== "undefined" && !isMockMediaSrc(src)) {
      this.attachElement(entry);
    }

    return entry;
  }

  private attachElement(entry: CachedMediaEntry): void {
    if (entry.kind === "image") {
      const img = new Image();
      if (entry.src.startsWith("http://") || entry.src.startsWith("https://")) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        entry.ready = true;
        entry.failed = false;
        this.notify();
      };
      img.onerror = () => {
        entry.failed = true;
        this.notify();
      };
      img.src = entry.src;
      entry.element = img;
      return;
    }

    if (entry.kind === "video") {
      const video = document.createElement("video");
      video.playsInline = true;
      video.preload = "auto";
      if (entry.src.startsWith("http://") || entry.src.startsWith("https://")) {
        video.crossOrigin = "anonymous";
      }

      const markReady = () => {
        entry.ready = true;
        entry.failed = false;
        this.notify();
      };

      video.addEventListener("loadeddata", markReady);
      video.addEventListener("canplay", markReady);
      video.addEventListener("seeked", () => {
        entry.isSeeking = false;
        this.notify();
        if (entry.pendingSeekSec !== null) {
          const nextTarget = entry.pendingSeekSec;
          entry.pendingSeekSec = null;
          this.seekMediaCoalesced(entry, nextTarget);
        }
      });
      video.addEventListener("error", () => {
        entry.failed = true;
        entry.isSeeking = false;
        entry.pendingSeekSec = null;
        this.notify();
      });

      video.src = entry.src;
      video.load();
      entry.element = video;
      return;
    }

    // Audio
    const audio = document.createElement("audio");
    audio.preload = "auto";
    if (entry.src.startsWith("http://") || entry.src.startsWith("https://")) {
      audio.crossOrigin = "anonymous";
    }
    audio.addEventListener("loadeddata", () => {
      entry.ready = true;
      entry.failed = false;
      this.notify();
    });
    audio.addEventListener("seeked", () => {
      entry.isSeeking = false;
      if (entry.pendingSeekSec !== null) {
        const nextTarget = entry.pendingSeekSec;
        entry.pendingSeekSec = null;
        this.seekMediaCoalesced(entry, nextTarget);
      }
    });
    audio.addEventListener("error", () => {
      entry.failed = true;
      entry.isSeeking = false;
      entry.pendingSeekSec = null;
    });

    audio.src = entry.src;
    audio.load();
    entry.element = audio;
  }

  /**
   * Coalescing seek: chỉ giữ tối đa 1 lệnh seek đang chạy trên mỗi phần tử media,
   * bỏ qua các yêu cầu trung gian cũ khi người dùng kéo playhead nhanh.
   */
  seekMediaCoalesced(entry: CachedMediaEntry, targetSec: number): void {
    const el = entry.element;
    if (!el || !(el instanceof HTMLMediaElement)) return;
    if (el.readyState < 1) return;

    const duration = Number.isFinite(el.duration) ? el.duration : targetSec;
    const clamped = Math.max(0, Math.min(duration, targetSec));

    if (Math.abs(el.currentTime - clamped) < 0.02 && !entry.isSeeking) {
      return;
    }

    if (entry.isSeeking) {
      entry.pendingSeekSec = clamped;
      return;
    }

    entry.isSeeking = true;
    entry.pendingSeekSec = null;
    try {
      el.currentTime = clamped;
    } catch {
      entry.isSeeking = false;
    }
  }

  pauseAll(): void {
    for (const entry of this.entries.values()) {
      if (entry.element instanceof HTMLMediaElement && !entry.element.paused) {
        entry.element.pause();
      }
    }
  }

  getAllEntries(): IterableIterator<CachedMediaEntry> {
    return this.entries.values();
  }

  revokeAsset(src: string): void {
    const entry = this.entries.get(src);
    if (!entry) return;

    if (entry.element instanceof HTMLMediaElement) {
      entry.element.pause();
      entry.element.removeAttribute("src");
      entry.element.load();
    }
    if (entry.objectUrl && entry.objectUrl.startsWith("blob:")) {
      URL.revokeObjectURL(entry.objectUrl);
    }
    this.entries.delete(src);
    this.notify();
  }

  dispose(): void {
    for (const src of Array.from(this.entries.keys())) {
      this.revokeAsset(src);
    }
  }
}

export const browserMediaCache = new MediaCache();
