import type { AssetType, Clip, ProjectJSON } from "@video-editor/schema";
import { isMockMediaSrc, type MediaCache } from "./media-cache";

/**
 * Tính thời điểm nguồn trong file gốc (ms) cho một clip tại thời điểm timeline timeMs:
 * sourceMs = trimStart + (timeMs - startTime) * speed
 */
export function computeClipSourceMs(clip: Clip, timeMs: number): number {
  const elapsed = Math.max(0, timeMs - clip.startTime);
  const rawSourceMs = clip.trimStart + elapsed * clip.speed;
  return Math.max(clip.trimStart, Math.min(clip.trimEnd, rawSourceMs));
}

/**
 * Master clock dựa trên AudioContext.currentTime theo skill browser-media-engine.
 * Tránh cộng dồn dt trong requestAnimationFrame gây trôi nhịp giữa hình và tiếng.
 */
export class AudioMasterClock {
  private audioContext: AudioContext | null = null;
  private anchorAudioSec = 0;
  private anchorTimelineMs = 0;
  private anchorPerfMs = 0;
  private running = false;

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.audioContext) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.audioContext = new AudioCtx();
      }
    }
    return this.audioContext;
  }

  start(startTimelineMs: number): void {
    this.anchorTimelineMs = Math.max(0, Math.round(startTimelineMs));
    this.anchorPerfMs = performance.now();
    this.running = true;

    const ctx = this.ensureAudioContext();
    if (ctx) {
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      this.anchorAudioSec = ctx.currentTime;
    }
  }

  stop(): void {
    this.running = false;
  }

  isRunning(): boolean {
    return this.running;
  }

  getCurrentTimeMs(): number {
    if (!this.running) {
      return this.anchorTimelineMs;
    }

    const ctx = this.audioContext;
    if (ctx && ctx.state === "running") {
      const deltaMs = (ctx.currentTime - this.anchorAudioSec) * 1000;
      if (deltaMs >= 0) {
        return Math.round(this.anchorTimelineMs + deltaMs);
      }
    }

    const fallbackDelta = performance.now() - this.anchorPerfMs;
    return Math.round(this.anchorTimelineMs + Math.max(0, fallbackDelta));
  }

  dispose(): void {
    this.running = false;
    if (this.audioContext && this.audioContext.state !== "closed") {
      this.audioContext.close().catch(() => {});
    }
    this.audioContext = null;
  }
}

function resolveClipMediaKind(project: ProjectJSON, clip: Clip, trackType: "video" | "audio"): AssetType {
  if (trackType === "audio") return "audio";
  if (clip.assetId) {
    const asset = project.assets.find((a) => a.id === clip.assetId);
    if (asset?.type === "image") return "image";
  }
  return "video";
}

/**
 * Đồng bộ trạng thái phát/tạm dừng, tốc độ (speed), âm lượng (volume) và vị trí seek
 * giữa các clip video và track nhạc nền với mốc thời gian timeMs hiện tại.
 */
export function syncMediaPlayback(
  project: ProjectJSON,
  timeMs: number,
  isPlaying: boolean,
  mediaCache: MediaCache,
): void {
  const activeSrcSet = new Set<string>();

  for (const track of project.tracks) {
    if (track.type === "text") continue;

    const activeClip = track.muted
      ? undefined
      : track.clips.find(
          (clip) =>
            timeMs >= clip.startTime && timeMs < clip.startTime + clip.duration,
        );

    if (!activeClip || isMockMediaSrc(activeClip.src)) continue;

    const kind = resolveClipMediaKind(project, activeClip, track.type);
    const entry = mediaCache.ensureMedia(activeClip.src, kind);
    if (!entry) continue;

    if (entry.src) {
      activeSrcSet.add(entry.src);
    }

    if (!(entry.element instanceof HTMLMediaElement)) {
      continue;
    }

    const el = entry.element;
    const sourceSec = computeClipSourceMs(activeClip, timeMs) / 1000;
    const clampedRate = Math.min(4, Math.max(0.25, activeClip.speed));
    const clampedVolume = Math.min(1, Math.max(0, activeClip.volume));

    if (Math.abs(el.playbackRate - clampedRate) > 0.01) {
      el.playbackRate = clampedRate;
    }
    if (Math.abs(el.volume - clampedVolume) > 0.01) {
      el.volume = clampedVolume;
    }
    el.muted = clampedVolume <= 0.001;

    if (isPlaying) {
      const drift = Math.abs(el.currentTime - sourceSec);
      if (el.paused) {
        if (el.readyState >= 1 && drift > 0.08) {
          try {
            el.currentTime = sourceSec;
          } catch {
            // Bỏ qua nếu trình duyệt chưa sẵn sàng seek
          }
        }
        el.play().catch(() => {});
      } else if (el.readyState >= 1 && drift > 0.25) {
        // Bù lệch nhẹ nếu audio/video trôi quá 250ms so với master clock
        try {
          el.currentTime = sourceSec;
        } catch {
          // Bỏ qua
        }
      }
    } else {
      if (!el.paused) {
        el.pause();
      }
      mediaCache.seekMediaCoalesced(entry, sourceSec);
    }
  }

  // Tạm dừng tất cả media không đang hoạt động tại timeMs
  for (const entry of mediaCache.getAllEntries()) {
    if (
      entry.element instanceof HTMLMediaElement &&
      !activeSrcSet.has(entry.src) &&
      !entry.element.paused
    ) {
      entry.element.pause();
    }
  }
}
