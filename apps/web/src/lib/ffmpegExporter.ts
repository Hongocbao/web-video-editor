"use client";

import type { ProjectJSON } from "@video-editor/schema";
import {
  buildFFmpegExportPlan,
  browserMediaCache,
  getExportDimensions,
  renderTextClipToPngBytes,
  type ExportResolution,
} from "@video-editor/engine";

export type ExportStage =
  | "idle"
  | "loading-ffmpeg"
  | "preparing-media"
  | "rendering"
  | "finalizing"
  | "done"
  | "cancelled"
  | "error";

export interface ExportProgressUpdate {
  stage: ExportStage;
  percent: number;
  message: string;
}

export interface ExportMp4Result {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  durationMs: number;
  usedSyntheticFallback: boolean;
}

const FFMPEG_CORE_VERSION = "0.12.10";
const FFMPEG_MT_BASE = `https://cdn.jsdelivr.net/npm/@ffmpeg/core-mt@${FFMPEG_CORE_VERSION}/dist/umd`;
const FFMPEG_ST_BASE = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${FFMPEG_CORE_VERSION}/dist/umd`;

function sanitizeDownloadName(projectName: string, resolution: ExportResolution): string {
  const safeBase = projectName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return `${safeBase || "video-export"}-${resolution}.mp4`;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Đã hủy quá trình xuất video", "AbortError");
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof DOMException && error.name === "AbortError"
  ) || (error instanceof Error && error.name === "AbortError");
}

/**
 * Chạy pipeline xuất video MP4 bằng FFmpeg.wasm trong Web Worker (tích hợp sẵn trong @ffmpeg/ffmpeg).
 * Hỗ trợ:
 * - Đa luồng (SharedArrayBuffer) khi bật COOP/COEP, fallback đơn luồng nếu không hỗ trợ
 * - Tiến độ chi tiết (percent + stage)
 * - Hủy an toàn qua AbortSignal (terminate worker ngay lập tức)
 * - Tự động dọn sạch toàn bộ file ảo bằng ffmpeg.deleteFile() trong finally
 */
export async function exportProjectToMp4(
  project: ProjectJSON,
  resolution: ExportResolution,
  onProgress: (update: ExportProgressUpdate) => void,
  signal?: AbortSignal,
): Promise<ExportMp4Result> {
  throwIfAborted(signal);

  const [{ FFmpeg }, { fetchFile, toBlobURL }] = await Promise.all([
    import("@ffmpeg/ffmpeg"),
    import("@ffmpeg/util"),
  ]);

  const ffmpeg = new FFmpeg();
  const writtenFiles: string[] = [];
  const logTail: string[] = [];

  const handleAbort = () => {
    try {
      ffmpeg.terminate();
    } catch {
      // Bỏ qua nếu worker đã dừng
    }
  };
  signal?.addEventListener("abort", handleAbort, { once: true });

  const { width, height } = getExportDimensions(project.aspectRatio, resolution);

  try {
    onProgress({
      stage: "loading-ffmpeg",
      percent: 5,
      message: "Đang tải lõi FFmpeg.wasm trong Web Worker...",
    });

    const useMultiThread =
      typeof window !== "undefined" &&
      window.crossOriginIsolated === true &&
      typeof SharedArrayBuffer !== "undefined";

    const loadSingleThread = async () => {
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${FFMPEG_ST_BASE}/ffmpeg-core.js`, "text/javascript"),
        toBlobURL(`${FFMPEG_ST_BASE}/ffmpeg-core.wasm`, "application/wasm"),
      ]);
      await ffmpeg.load({ coreURL, wasmURL }, { signal });
    };

    if (useMultiThread) {
      try {
        const [coreURL, wasmURL, workerURL] = await Promise.all([
          toBlobURL(`${FFMPEG_MT_BASE}/ffmpeg-core.js`, "text/javascript"),
          toBlobURL(`${FFMPEG_MT_BASE}/ffmpeg-core.wasm`, "application/wasm"),
          toBlobURL(`${FFMPEG_MT_BASE}/ffmpeg-core.worker.js`, "text/javascript"),
        ]);
        await ffmpeg.load({ coreURL, wasmURL, workerURL }, { signal });
      } catch (mtErr) {
        if (signal?.aborted) throw mtErr;
        await loadSingleThread();
      }
    } else {
      await loadSingleThread();
    }

    throwIfAborted(signal);

    onProgress({
      stage: "preparing-media",
      percent: 18,
      message: "Đang nạp file media và dựng lớp phụ đề...",
    });

    // Bước 1: Lập kế hoạch sơ bộ để biết danh sách file nguồn thật cần nạp vào FFmpeg FS
    const hasRealSource = (src: string) => browserMediaCache.hasRealSource(src);
    const preliminaryPlan = buildFFmpegExportPlan(
      project,
      { resolution },
      { hasRealSource },
    );

    // Bước 2: Nạp các file media cục bộ vào hệ thống file ảo của FFmpeg.wasm
    const audioStreamMap = new Map<string, boolean>();
    for (let i = 0; i < preliminaryPlan.mediaFiles.length; i += 1) {
      throwIfAborted(signal);
      const spec = preliminaryPlan.mediaFiles[i];
      const cachedFile = browserMediaCache.getFile(spec.src);
      const bytes = await fetchFile(cachedFile ?? spec.src);

      await ffmpeg.writeFile(spec.virtualName, bytes, { signal });
      writtenFiles.push(spec.virtualName);

      // Kiểm tra chính xác file video có audio stream hay không (tránh lỗi ':a matches no streams')
      if (spec.kind === "video") {
        const probeExit = await ffmpeg.exec(
          [
            "-v",
            "error",
            "-i",
            spec.virtualName,
            "-map",
            "0:a:0",
            "-t",
            "0.01",
            "-f",
            "null",
            "-",
          ],
          10_000,
          { signal },
        );
        audioStreamMap.set(spec.src, probeExit === 0);
      } else if (spec.kind === "audio") {
        audioStreamMap.set(spec.src, true);
      } else {
        audioStreamMap.set(spec.src, false);
      }

      const prepProgress =
        18 + Math.round(((i + 1) / Math.max(1, preliminaryPlan.mediaFiles.length)) * 12);
      onProgress({
        stage: "preparing-media",
        percent: Math.min(30, prepProgress),
        message: `Đang nạp media (${i + 1}/${preliminaryPlan.mediaFiles.length})...`,
      });
    }

    // Bước 3: Lập kế hoạch lệnh FFmpeg chính thức kèm thông tin audio stream chuẩn xác
    const finalPlan = buildFFmpegExportPlan(
      project,
      { resolution },
      {
        hasRealSource,
        hasAudioStream: (src) => audioStreamMap.get(src) ?? false,
      },
    );

    // Bước 4: Render các clip chữ thành ảnh PNG trong suốt (đủ dấu tiếng Việt, khớp Canvas Preview)
    for (let i = 0; i < finalPlan.textOverlayFiles.length; i += 1) {
      throwIfAborted(signal);
      const textSpec = finalPlan.textOverlayFiles[i];
      const pngBytes = await renderTextClipToPngBytes(
        textSpec.clip,
        width,
        height,
      );
      await ffmpeg.writeFile(textSpec.virtualName, pngBytes, { signal });
      writtenFiles.push(textSpec.virtualName);
    }

    throwIfAborted(signal);

    onProgress({
      stage: "rendering",
      percent: 35,
      message: "Đang render video & trộn âm thanh (H.264 / AAC)...",
    });

    const totalDurationUs = Math.max(1, finalPlan.totalDurationMs * 1000);

    const handleLog = ({ message }: { type: string; message: string }) => {
      if (message) {
        logTail.push(message);
        if (logTail.length > 25) logTail.shift();
      }
    };

    const handleProgress = ({
      progress,
      time,
    }: {
      progress: number;
      time: number;
    }) => {
      let ratio = 0;
      if (Number.isFinite(time) && time > 0) {
        ratio = Math.min(1, time / totalDurationUs);
      } else if (Number.isFinite(progress) && progress >= 0 && progress <= 1) {
        ratio = progress;
      }

      const mappedPercent = Math.min(95, Math.max(35, Math.round(35 + ratio * 60)));
      onProgress({
        stage: "rendering",
        percent: mappedPercent,
        message: `Đang render video (${mappedPercent}%)...`,
      });
    };

    ffmpeg.on("log", handleLog);
    ffmpeg.on("progress", handleProgress);

    let exitCode = 1;
    try {
      exitCode = await ffmpeg.exec(finalPlan.args, undefined, { signal });
    } finally {
      ffmpeg.off("log", handleLog);
      ffmpeg.off("progress", handleProgress);
    }

    throwIfAborted(signal);

    if (exitCode !== 0) {
      const detail = logTail.slice(-4).join(" | ");
      throw new Error(
        `FFmpeg kết thúc với mã lỗi ${exitCode}${detail ? `: ${detail}` : ""}`,
      );
    }

    onProgress({
      stage: "finalizing",
      percent: 97,
      message: "Đang đọc file MP4 và dọn bộ nhớ tạm...",
    });

    writtenFiles.push(finalPlan.outputFileName);
    const rawOutput = await ffmpeg.readFile(finalPlan.outputFileName, undefined, {
      signal,
    });

    if (!(rawOutput instanceof Uint8Array)) {
      throw new Error("Dữ liệu file MP4 đầu ra không hợp lệ");
    }

    // Copy sang ArrayBuffer thường (tránh lỗi Blob với SharedArrayBuffer khi chạy đa luồng)
    const cleanBytes = new Uint8Array(rawOutput.byteLength);
    cleanBytes.set(rawOutput);
    const blob = new Blob([cleanBytes.buffer], { type: "video/mp4" });

    onProgress({
      stage: "done",
      percent: 100,
      message: "Xuất video MP4 hoàn tất!",
    });

    return {
      blob,
      fileName: sanitizeDownloadName(project.name, resolution),
      width: finalPlan.width,
      height: finalPlan.height,
      durationMs: finalPlan.totalDurationMs,
      usedSyntheticFallback: finalPlan.usedSyntheticFallback,
    };
  } finally {
    signal?.removeEventListener("abort", handleAbort);

    // Dọn sạch toàn bộ hệ thống file ảo để tránh rò rỉ RAM WASM
    if (ffmpeg.loaded && !signal?.aborted) {
      for (const fileName of writtenFiles) {
        try {
          await ffmpeg.deleteFile(fileName);
        } catch {
          // Bỏ qua nếu file chưa kịp tạo hoặc đã xóa
        }
      }
    }

    try {
      ffmpeg.terminate();
    } catch {
      // Bỏ qua
    }
  }
}
