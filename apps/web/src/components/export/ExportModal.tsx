"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  Film,
  Loader2,
  X,
} from "lucide-react";
import {
  analyzeProjectForExport,
  browserMediaCache,
  formatTimecode,
  getExportDimensions,
  type ExportResolution,
} from "@video-editor/engine";
import { useProjectStore } from "@/stores";
import {
  exportProjectToMp4,
  isAbortError,
  type ExportProgressUpdate,
} from "@/lib/ffmpegExporter";

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
}

const RESOLUTIONS: ReadonlyArray<{
  value: ExportResolution;
  label: string;
  desc: string;
}> = [
  { value: "720p", label: "720p HD", desc: "Xuất nhanh, dung lượng nhẹ" },
  { value: "1080p", label: "1080p Full HD", desc: "Sắc nét, phù hợp YouTube / TikTok" },
];

export function ExportModal({ open, onClose }: ExportModalProps) {
  const project = useProjectStore((s) => s.project);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);

  const [resolution, setResolution] = useState<ExportResolution>("720p");
  const [progress, setProgress] = useState<ExportProgressUpdate>({
    stage: "idle",
    percent: 0,
    message: "",
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadState, setDownloadState] = useState<{
    url: string;
    fileName: string;
    sizeMb: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const downloadUrlRef = useRef<string | null>(null);

  const isExporting =
    progress.stage === "loading-ffmpeg" ||
    progress.stage === "preparing-media" ||
    progress.stage === "rendering" ||
    progress.stage === "finalizing";

  const isCrossOriginIsolated =
    typeof window !== "undefined" ? Boolean(window.crossOriginIsolated) : true;

  const analysis = useMemo(
    () =>
      analyzeProjectForExport(
        project,
        (src) => browserMediaCache.hasRealSource(src),
        isCrossOriginIsolated,
      ),
    [project, isCrossOriginIsolated],
  );

  // Dọn URL tải xuống khi đóng modal hoặc unmount
  const clearDownloadUrl = () => {
    if (downloadUrlRef.current) {
      URL.revokeObjectURL(downloadUrlRef.current);
      downloadUrlRef.current = null;
    }
    setDownloadState(null);
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (downloadUrlRef.current) {
        URL.revokeObjectURL(downloadUrlRef.current);
        downloadUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isExporting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, isExporting, onClose]);

  if (!open) return null;

  const triggerDownload = (url: string, fileName: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleStartExport = async () => {
    if (isExporting || analysis.totalDurationMs <= 0) return;

    setIsPlaying(false);
    browserMediaCache.pauseAll();
    clearDownloadUrl();
    setErrorMsg(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await exportProjectToMp4(
        project,
        resolution,
        (update) => setProgress(update),
        controller.signal,
      );

      const blobUrl = URL.createObjectURL(result.blob);
      downloadUrlRef.current = blobUrl;
      const sizeMb = (result.blob.size / (1024 * 1024)).toFixed(2);
      setDownloadState({
        url: blobUrl,
        fileName: result.fileName,
        sizeMb,
      });

      // Tự động tải file MP4 về máy sau khi render hoàn tất
      triggerDownload(blobUrl, result.fileName);
    } catch (err) {
      if (isAbortError(err)) {
        setProgress({
          stage: "cancelled",
          percent: 0,
          message: "Đã hủy quá trình xuất video và giải phóng bộ nhớ.",
        });
      } else {
        const message =
          err instanceof Error
            ? err.message
            : "Đã xảy ra lỗi khi xuất video bằng FFmpeg.wasm.";
        setErrorMsg(message);
        setProgress({
          stage: "error",
          percent: 0,
          message: "Xuất video thất bại",
        });
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const handleClose = () => {
    if (isExporting) return;
    clearDownloadUrl();
    setErrorMsg(null);
    setProgress({ stage: "idle", percent: 0, message: "" });
    onClose();
  };

  const selectedDims = getExportDimensions(project.aspectRatio, resolution);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#18181b] p-5 shadow-2xl shadow-black/70"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800 text-zinc-200">
              <Film className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="export-modal-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Xuất video MP4 (FFmpeg.wasm)
              </h2>
              <p className="text-xs text-zinc-400">
                Render trực tiếp trên trình duyệt · {project.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isExporting}
            aria-label="Đóng hộp thoại xuất video"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="mt-4 space-y-4">
          {/* Chọn độ phân giải 720p / 1080p */}
          <div>
            <span className="mb-2 block text-xs font-medium text-zinc-300">
              Chọn độ phân giải đầu ra
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {RESOLUTIONS.map((opt) => {
                const dims = getExportDimensions(project.aspectRatio, opt.value);
                const isSelected = resolution === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setResolution(opt.value)}
                    aria-pressed={isSelected}
                    className={`rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${
                      isSelected
                        ? "border-indigo-500 bg-indigo-500/15 text-zinc-100"
                        : "border-zinc-800 bg-[#141417] text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{opt.label}</span>
                      <span className="font-mono text-[11px] text-zinc-400">
                        {dims.width}×{dims.height}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-400">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tóm tắt thông số xuất */}
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-800 bg-[#141417] p-3 text-xs">
            <div>
              <span className="block text-[11px] text-zinc-500">Thời lượng</span>
              <span className="font-mono font-medium text-zinc-200">
                {formatTimecode(analysis.totalDurationMs)}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-zinc-500">Khung hình</span>
              <span className="font-mono font-medium text-zinc-200">
                {project.aspectRatio} · {selectedDims.width}×{selectedDims.height}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-zinc-500">Chế độ WASM</span>
              <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
                <Cpu className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                {isCrossOriginIsolated ? "Đa luồng" : "Đơn luồng"}
              </span>
            </div>
          </div>

          {/* Cảnh báo (> 3 phút, clip mẫu, COOP/COEP) */}
          {analysis.warnings.length > 0 && (
            <div className="space-y-2">
              {analysis.warnings.map((warning) => (
                <div
                  key={warning.code}
                  role="alert"
                  className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
                    warning.code === "DURATION_OVER_3_MIN"
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                      : "border-zinc-700/80 bg-zinc-900/80 text-zinc-300"
                  }`}
                >
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      warning.code === "DURATION_OVER_3_MIN"
                        ? "text-amber-400"
                        : "text-zinc-400"
                    }`}
                    aria-hidden="true"
                  />
                  <span>{warning.message}</span>
                </div>
              ))}
            </div>
          )}

          {/* Thanh tiến độ khi đang render */}
          {(isExporting || progress.stage === "done" || progress.stage === "cancelled") && (
            <div
              role="status"
              aria-live="polite"
              className="space-y-2 rounded-xl border border-zinc-800 bg-[#141417] p-3.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 font-medium text-zinc-200">
                  {isExporting && (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin text-indigo-400"
                      aria-hidden="true"
                    />
                  )}
                  {progress.stage === "done" && (
                    <CheckCircle2
                      className="h-3.5 w-3.5 text-emerald-400"
                      aria-hidden="true"
                    />
                  )}
                  <span>{progress.message}</span>
                </span>
                <span className="font-mono text-zinc-300 tabular-nums">
                  {progress.percent}%
                </span>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    progress.stage === "done"
                      ? "bg-emerald-500"
                      : "bg-indigo-500"
                  }`}
                  style={{ width: `${progress.percent}%` }}
                />
              </div>

              {downloadState && (
                <div className="flex items-center justify-between pt-1 text-[11px] text-zinc-400">
                  <span className="truncate">
                    {downloadState.fileName} ({downloadState.sizeMb} MB)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      triggerDownload(downloadState.url, downloadState.fileName)
                    }
                    className="ml-2 inline-flex shrink-0 items-center gap-1 font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    <span>Tải lại MP4</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Thông báo lỗi nếu có */}
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
            >
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-zinc-800 pt-4">
          {isExporting ? (
            <button
              type="button"
              onClick={handleCancelExport}
              className="inline-flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/15 px-4 py-2 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/25"
            >
              Hủy export
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={analysis.totalDurationMs <= 0}
                onClick={handleStartExport}
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {downloadState ? "Xuất lại MP4" : "Bắt đầu xuất MP4"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
