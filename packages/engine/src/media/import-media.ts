import type { Asset, AssetType, Clip } from "@video-editor/schema";

export const DEFAULT_IMAGE_DURATION_MS = 5000;

export interface ImportedMediaResult {
  asset: Asset;
  file: File;
  objectUrl: string;
  thumbnailUrl?: string;
}

const VIDEO_EXTS = [".mp4", ".webm", ".mov", ".m4v", ".ogv"];
const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".webp", ".gif"];
const AUDIO_EXTS = [".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac"];

export function isWebCodecsSupported(): boolean {
  return (
    typeof globalThis !== "undefined" &&
    "VideoDecoder" in globalThis &&
    typeof (globalThis as { VideoDecoder?: unknown }).VideoDecoder === "function"
  );
}

export function inferAssetTypeFromFile(file: File): AssetType | null {
  const mime = file.type.toLowerCase();
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";

  const lowerName = file.name.toLowerCase();
  if (VIDEO_EXTS.some((ext) => lowerName.endsWith(ext))) return "video";
  if (IMAGE_EXTS.some((ext) => lowerName.endsWith(ext))) return "image";
  if (AUDIO_EXTS.some((ext) => lowerName.endsWith(ext))) return "audio";
  return null;
}

function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

async function readImageMetadata(
  objectUrl: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: Math.max(1, img.naturalWidth || 1920),
        height: Math.max(1, img.naturalHeight || 1080),
      });
    };
    img.onerror = () => reject(new Error("Không thể đọc metadata ảnh"));
    img.src = objectUrl;
  });
}

async function readAudioMetadata(objectUrl: string): Promise<{ duration: number }> {
  return new Promise((resolve, reject) => {
    const audio = document.createElement("audio");
    audio.preload = "metadata";

    const cleanup = () => {
      audio.removeAttribute("src");
      audio.load();
    };

    audio.onloadedmetadata = () => {
      const durationMs =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.max(100, Math.round(audio.duration * 1000))
          : 5000;
      cleanup();
      resolve({ duration: durationMs });
    };

    audio.onerror = () => {
      cleanup();
      reject(new Error("Không thể đọc metadata file âm thanh"));
    };

    audio.src = objectUrl;
  });
}

async function readVideoMetadata(objectUrl: string): Promise<{
  duration: number;
  width: number;
  height: number;
  thumbnailUrl?: string;
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const cleanup = () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
    };

    const finish = (thumbnailUrl?: string) => {
      if (settled) return;
      settled = true;
      const durationMs =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(100, Math.round(video.duration * 1000))
          : 5000;
      const width = Math.max(1, video.videoWidth || 1920);
      const height = Math.max(1, video.videoHeight || 1080);
      cleanup();
      resolve({ duration: durationMs, width, height, thumbnailUrl });
    };

    const captureThumbnail = () => {
      try {
        const vw = video.videoWidth || 320;
        const vh = video.videoHeight || 180;
        const thumbW = 180;
        const thumbH = Math.max(1, Math.round((vh / vw) * thumbW));
        const canvas = document.createElement("canvas");
        canvas.width = thumbW;
        canvas.height = thumbH;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, thumbW, thumbH);
          finish(canvas.toDataURL("image/jpeg", 0.72));
          return;
        }
      } catch {
        // Fallback không thumbnail nếu trình duyệt chặn drawImage
      }
      finish(undefined);
    };

    video.onloadedmetadata = () => {
      const targetSec =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.min(0.4, video.duration / 2)
          : 0;
      if (targetSec > 0.01) {
        video.onseeked = captureThumbnail;
        try {
          video.currentTime = targetSec;
        } catch {
          video.onloadeddata = captureThumbnail;
        }
      } else {
        video.onloadeddata = captureThumbnail;
      }
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Không thể đọc metadata file video"));
    };

    // Timeout dự phòng nếu sự kiện seeked không bắn trên một số codec
    window.setTimeout(() => {
      if (!settled && video.readyState >= 1) {
        finish(undefined);
      }
    }, 4000);

    video.src = objectUrl;
  });
}

/**
 * Import file cục bộ bằng URL.createObjectURL và tự đọc metadata (duration, width, height, thumbnail).
 */
export async function extractMediaMetadata(
  file: File,
): Promise<ImportedMediaResult> {
  const assetType = inferAssetTypeFromFile(file);
  if (!assetType) {
    throw new Error(
      `Định dạng file "${file.name}" chưa được hỗ trợ (hỗ trợ mp4, webm, png, jpg, webp, mp3, wav).`,
    );
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const id = generateId(`asset_${assetType}`);

    if (assetType === "image") {
      const { width, height } = await readImageMetadata(objectUrl);
      const asset: Asset = {
        id,
        type: "image",
        name: file.name,
        src: objectUrl,
        width,
        height,
      };
      return { asset, file, objectUrl, thumbnailUrl: objectUrl };
    }

    if (assetType === "audio") {
      const { duration } = await readAudioMetadata(objectUrl);
      const asset: Asset = {
        id,
        type: "audio",
        name: file.name,
        src: objectUrl,
        duration,
      };
      return { asset, file, objectUrl };
    }

    const { duration, width, height, thumbnailUrl } =
      await readVideoMetadata(objectUrl);
    const asset: Asset = {
      id,
      type: "video",
      name: file.name,
      src: objectUrl,
      duration,
      width,
      height,
    };
    return { asset, file, objectUrl, thumbnailUrl };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

/** Tạo Clip hợp lệ theo ProjectJSONSchema từ một Asset trong thư viện. */
export function createClipFromAsset(
  asset: Asset,
  startTime: number,
  clipId?: string,
): Clip {
  const duration =
    asset.type === "image"
      ? DEFAULT_IMAGE_DURATION_MS
      : Math.max(100, Math.round(asset.duration ?? DEFAULT_IMAGE_DURATION_MS));

  return {
    id: clipId ?? generateId(`clip_${asset.type}`),
    name: asset.name,
    assetId: asset.id,
    src: asset.src,
    startTime: Math.max(0, Math.round(startTime)),
    duration,
    trimStart: 0,
    trimEnd: duration,
    speed: 1,
    volume: asset.type === "image" ? 0 : 1,
    transform:
      asset.type === "audio"
        ? undefined
        : {
            x: 0,
            y: 0,
            scale: 1,
            rotation: 0,
            opacity: 1,
          },
    effects: [],
  };
}

/** Tạo một clip chữ mới hợp lệ theo ProjectJSONSchema. */
export function createTextClip(
  startTime: number,
  content = "Chữ mới",
  durationMs = 5000,
  clipId?: string,
): Clip {
  const safeDuration = Math.max(500, Math.round(durationMs));
  return {
    id: clipId ?? generateId("clip_text"),
    name: content,
    startTime: Math.max(0, Math.round(startTime)),
    duration: safeDuration,
    trimStart: 0,
    trimEnd: safeDuration,
    speed: 1,
    volume: 0,
    textContent: content,
    textStyle: {
      font: "Inter",
      sizePx: 54,
      color: "#ffffff",
      align: "center",
    },
    effects: [],
  };
}
