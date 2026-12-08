"use client";

import type { ProjectJSON } from "@video-editor/schema";
import {
  browserMediaCache,
  getExportDimensions,
  renderTextClipToPngBytes,
  type ExportResolution,
} from "@video-editor/engine";
import type { ExportProgressUpdate } from "./ffmpegExporter";

export interface ServerExportResult {
  jobId: string;
  downloadUrl: string;
  fileName: string;
}

interface PresignResponse {
  uploadUrl: string;
  objectKey: string;
  expiresIn: number;
}

interface ExportJobStatusResponse {
  jobId: string;
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;
  stage: string;
  downloadUrl: string | null;
  outputFileName?: string | null;
  error?: string | null;
}

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000";
  return raw.replace(/\/+$/, "");
}

/**
 * Kiểm tra backend API đã sẵn sàng chưa (timeout ngắn 2s).
 * Tuyệt đối không ném lỗi khi Docker/Backend chưa bật để web app luôn chạy độc lập local.
 */
export async function checkBackendHealth(timeoutMs = 2000): Promise<boolean> {
  if (typeof window === "undefined") return false;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${getApiBaseUrl()}/health`, {
      method: "GET",
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Đã hủy quá trình xuất video trên server", "AbortError");
  }
}

async function requestPresignedUrl(
  payload: {
    projectId: string;
    assetId: string;
    fileName: string;
    contentType: string;
    scope: "upload" | "overlay";
    sizeBytes?: number;
  },
  signal?: AbortSignal,
): Promise<PresignResponse> {
  const res = await fetch(`${getApiBaseUrl()}/api/uploads/presign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Không xin được Presigned URL (${res.status}): ${body}`);
  }

  return (await res.json()) as PresignResponse;
}

async function uploadBlobToStorage(
  uploadUrl: string,
  body: Blob | Uint8Array,
  contentType: string,
  signal?: AbortSignal,
): Promise<void> {
  let uploadBody: BodyInit;
  if (body instanceof Uint8Array) {
    const copy = new Uint8Array(body.byteLength);
    copy.set(body);
    uploadBody = new Blob([copy.buffer], { type: contentType });
  } else {
    uploadBody = body;
  }

  const res = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: uploadBody,
    signal,
  });

  if (!res.ok) {
    throw new Error(`Upload file lên S3/MinIO thất bại (${res.status})`);
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Đã hủy", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Đã hủy", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Luồng Cloud Export (Phase 2):
 * 1. Upload các file gốc cục bộ + lớp chữ PNG lên S3/MinIO bằng Presigned URL.
 * 2. Gọi POST /api/exports đẩy job vào BullMQ.
 * 3. Poll GET /api/exports/:jobId cho tới khi hoàn tất và trả link tải MP4.
 */
export async function exportProjectViaServer(
  project: ProjectJSON,
  resolution: ExportResolution,
  onProgress: (update: ExportProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<ServerExportResult> {
  throwIfAborted(signal);

  onProgress({
    stage: "preparing-media",
    percent: 5,
    message: "Đang kiểm tra và chuẩn bị upload media lên Cloud Storage...",
  });

  const assetKeys: Record<string, string> = {};
  const textOverlayKeys: Record<string, string> = {};

  // 1. Gom danh sách asset cục bộ cần upload (chống trùng lặp)
  const uploadTargets: Array<{ keyId: string; file: File }> = [];
  const seenSrc = new Set<string>();

  for (const track of project.tracks) {
    if (track.muted || track.type === "text") continue;
    for (const clip of track.clips) {
      if (!clip.src || seenSrc.has(clip.src)) continue;
      const file = browserMediaCache.getFile(clip.src);
      if (!file) continue;
      seenSrc.add(clip.src);
      uploadTargets.push({
        keyId: clip.assetId ?? clip.id,
        file,
      });
    }
  }

  for (let i = 0; i < uploadTargets.length; i += 1) {
    throwIfAborted(signal);
    const { keyId, file } = uploadTargets[i];
    const contentType = file.type || "application/octet-stream";

    onProgress({
      stage: "preparing-media",
      percent: 8 + Math.round((i / Math.max(1, uploadTargets.length)) * 18),
      message: `Đang upload file gốc lên S3/MinIO (${i + 1}/${uploadTargets.length}): ${file.name}`,
    });

    const signed = await requestPresignedUrl(
      {
        projectId: project.id,
        assetId: keyId,
        fileName: file.name,
        contentType,
        scope: "upload",
        sizeBytes: file.size,
      },
      signal,
    );

    await uploadBlobToStorage(signed.uploadUrl, file, contentType, signal);
    assetKeys[keyId] = signed.objectKey;
  }

  // 2. Render & upload các lớp chữ PNG để server giữ đúng font tiếng Việt
  const { width, height } = getExportDimensions(project.aspectRatio, resolution);
  const textClips = project.tracks
    .filter((t) => !t.muted && t.type === "text")
    .flatMap((t) => t.clips)
    .filter((c) => Boolean(c.textContent?.trim()));

  for (let i = 0; i < textClips.length; i += 1) {
    throwIfAborted(signal);
    const clip = textClips[i];
    const pngBytes = await renderTextClipToPngBytes(clip, width, height);
    const signed = await requestPresignedUrl(
      {
        projectId: project.id,
        assetId: clip.id,
        fileName: `${clip.id}.png`,
        contentType: "image/png",
        scope: "overlay",
        sizeBytes: pngBytes.byteLength,
      },
      signal,
    );
    await uploadBlobToStorage(signed.uploadUrl, pngBytes, "image/png", signal);
    textOverlayKeys[clip.id] = signed.objectKey;
  }

  throwIfAborted(signal);

  onProgress({
    stage: "rendering",
    percent: 30,
    message: "Đang gửi job render lên hàng đợi BullMQ...",
  });

  // 3. Tạo job export trên API server
  const createRes = await fetch(`${getApiBaseUrl()}/api/exports`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project,
      resolution,
      assetKeys,
      textOverlayKeys,
    }),
    signal,
  });

  if (!createRes.ok) {
    const detail = await createRes.text().catch(() => "");
    throw new Error(`Tạo job render trên server thất bại (${createRes.status}): ${detail}`);
  }

  const created = (await createRes.json()) as { jobId: string };
  const { jobId } = created;

  // 4. Poll tiến độ từ GET /api/exports/:jobId
  while (true) {
    throwIfAborted(signal);
    await sleep(1200, signal);

    const statusRes = await fetch(`${getApiBaseUrl()}/api/exports/${jobId}`, {
      method: "GET",
      signal,
    });

    if (!statusRes.ok) {
      throw new Error(`Không kiểm tra được trạng thái job (${statusRes.status})`);
    }

    const statusData = (await statusRes.json()) as ExportJobStatusResponse;

    if (statusData.status === "failed") {
      throw new Error(
        statusData.error || "Server worker render thất bại. Vui lòng thử lại.",
      );
    }

    if (statusData.status === "completed") {
      if (!statusData.downloadUrl) {
        throw new Error("Server render xong nhưng chưa trả về link tải MP4.");
      }

      onProgress({
        stage: "done",
        percent: 100,
        message: "Render trên server hoàn tất! Đang tải file MP4...",
      });

      return {
        jobId,
        downloadUrl: statusData.downloadUrl,
        fileName: statusData.outputFileName || `export-${resolution}.mp4`,
      };
    }

    const mappedPercent = Math.min(
      98,
      Math.max(30, Math.round(30 + (statusData.progress / 100) * 68)),
    );
    onProgress({
      stage: "rendering",
      percent: mappedPercent,
      message: statusData.stage || `Server đang render (${statusData.progress}%)...`,
    });
  }
}
