"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  Film,
  Laptop,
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
import {
  checkBackendHealth,
  exportProjectViaServer,
} from "@/lib/cloudExportClient";

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
}

type RenderTarget = "browser" | "server";

const RESOLUTIONS: ReadonlyArray<{
  value: ExportResolution;
  label: string;
  desc: string;
  serverOnly?: boolean;
}> = [
  { value: "720p", label: "720p HD", desc: "Nhanh, nhẹ" },
  { value: "1080p", label: "1080p Full HD", desc: "Sắc nét tiêu chuẩn" },
  {
    value: "4k",
    label: "4K Ultra HD",
    desc: "Render trên Server",
    serverOnly: true,
  },
];

export function ExportModal({ open, onClose }: ExportModalProps) {
  const project = useProjectStore((s) => s.project);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);

  const [resolution, setResolution] = useState<ExportResolution>("720p");
  const [renderTarget, setRenderTarget] = useState<RenderTarget>("browser");
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<ExportProgressUpdate>({
    stage: "idle",
    percent: 0,
    message: "",
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadState, setDownloadState] = useState<{
    url: string;
    fileName: string;
    sizeLabel?: string;
    isBlobUrl: boolean;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const blobUrlRef = useRef<string | null>(null);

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

  // Khi mở modal: kiểm tra backend (không chặn UI) và chọn chế độ Hybrid phù hợp
  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    void checkBackendHealth().then((ok) => {
      if (!cancelled) {
        setBackendOnline(ok);
        if (analysis.overThreeMinutes && ok) {
          setRenderTarget("server");
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [open, analysis.overThreeMinutes]);

  const clearDownloadUrl = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setDownloadState(null);
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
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
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSelectResolution = (nextRes: ExportResolution) => {
    setResolution(nextRes);
    if (nextRes === "4k") {
      setRenderTarget("server");
    }
  };

  const handleSelectTarget = (nextTarget: RenderTarget) => {
    setRenderTarget(nextTarget);
    if (nextTarget === "browser" && resolution === "4k") {
      setResolution("1080p");
    }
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
      if (renderTarget === "server") {
        const result = await exportProjectViaServer(
          project,
          resolution,
          (update) => setProgress(update),
          controller.signal,
        );

        setDownloadState({
          url: result.downloadUrl,
          fileName: result.fileName,
          sizeLabel: "Cloud S3/MinIO",
          isBlobUrl: false,
        });
        triggerDownload(result.downloadUrl, result.fileName);
      } else {
        const result = await exportProjectToMp4(
          project,
          resolution,
          (update) => setProgress(update),
          controller.signal,
        );

        const blobUrl = URL.createObjectURL(result.blob);
        blobUrlRef.current = blobUrl;
        const sizeMb = `${(result.blob.size / (1024 * 1024)).toFixed(2)} MB`;
        setDownloadState({
          url: blobUrl,
          fileName: result.fileName,
          sizeLabel: sizeMb,
          isBlobUrl: true,
        });
        triggerDownload(blobUrl, result.fileName);
      }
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
            : "Đã xảy ra lỗi trong quá trình xuất video.";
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
  const serverUnavailable = renderTarget === "server" && backendOnline === false;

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
        className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-[#18181b] p-5 shadow-2xl shadow-black/70"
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
                Xuất video MP4 (Hybrid Render)
              </h2>
              <p className="text-xs text-zinc-400">
                {project.name} · Chọn render trình duyệt hoặc Cloud Server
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
          {/* 1. Chọn nơi Render (Hybrid Export) */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">
                Nơi thực hiện render
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  backendOnline === true
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                    : "bg-zinc-800 text-zinc-400 border border-zinc-700"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    backendOnline === true ? "bg-emerald-400" : "bg-zinc-500"
                  }`}
                />
                {backendOnline === true
                  ? "Cloud Backend sẵn sàng"
                  : backendOnline === false
                    ? "Chế độ Local (Backend chưa bật)"
                    : "Đang kiểm tra Backend..."}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleSelectTarget("browser")}
                aria-pressed={renderTarget === "browser"}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${
                  renderTarget === "browser"
                    ? "border-indigo-500 bg-indigo-500/15 text-zinc-100"
                    : "border-zinc-800 bg-[#141417] text-zinc-300 hover:border-zinc-700"
                }`}
              >
                <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" aria-hidden="true" />
                <div>
                  <span className="block text-xs font-semibold">
                    Trình duyệt (FFmpeg.wasm)
                  </span>
                  <span className="mt-0.5 block text-[11px] text-zinc-400">
                    Mặc định cho video ≤ 3 phút (720p / 1080p)
                  </span>
                </div>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleSelectTarget("server")}
                aria-pressed={renderTarget === "server"}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${
                  renderTarget === "server"
                    ? "border-emerald-500 bg-emerald-500/15 text-zinc-100"
                    : "border-zinc-800 bg-[#141417] text-zinc-300 hover:border-zinc-700"
                }`}
              >
                <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
                <div>
                  <span className="block text-xs font-semibold">
                    Server Cloud (BullMQ / 4K)
                  </span>
                  <span className="mt-0.5 block text-[11px] text-zinc-400">
                    Tối ưu cho video &gt; 3 phút hoặc xuất 4K
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* 2. Chọn độ phân giải (720p / 1080p / 4K) */}
          <div>
            <span className="mb-2 block text-xs font-medium text-zinc-300">
              Độ phân giải đầu ra
            </span>
            <div className="grid grid-cols-3 gap-2">
              {RESOLUTIONS.map((opt) => {
                const dims = getExportDimensions(project.aspectRatio, opt.value);
                const isSelected = resolution === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isExporting}
                    onClick={() => handleSelectResolution(opt.value)}
                    aria-pressed={isSelected}
                    className={`rounded-xl border p-2.5 text-left transition-colors disabled:opacity-50 ${
                      isSelected
                        ? "border-indigo-500 bg-indigo-500/15 text-zinc-100"
                        : "border-zinc-800 bg-[#141417] text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    <span className="block text-xs font-semibold">
                      {opt.label}
                    </span>
                    <span className="mt-0.5 block font-mono text-[10px] text-zinc-400">
                      {dims.width}×{dims.height}
                    </span>
                    <span className="mt-1 block text-[10px] text-zinc-500">
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tóm tắt thông số */}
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
              <span className="block text-[11px] text-zinc-500">Engine</span>
              <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
                <Cpu className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                {renderTarget === "server"
                  ? "FFmpeg Native"
                  : isCrossOriginIsolated
                    ? "WASM Đa luồng"
                    : "WASM Đơn luồng"}
              </span>
            </div>
          </div>

          {/* Thông báo khi chọn Server nhưng chưa bật Backend/Docker */}
          {serverUnavailable && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                aria-hidden="true"
              />
              <span>
                Backend API chưa chạy. Hãy khởi động{" "}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">
                  docker compose up -d
                </code>{" "}
                cùng{" "}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">
                  apps/api
                </code>{" "}
                và{" "}
                <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[11px]">
                  apps/worker
                </code>
                , hoặc chuyển sang chế độ <strong>Trình duyệt (FFmpeg.wasm)</strong> để xuất ngay tại máy.
              </span>
            </div>
          )}

          {/* Cảnh báo (> 3 phút, clip mẫu, COOP/COEP) */}
          {analysis.warnings.length > 0 && (
            <div className="space-y-2">
              {analysis.warnings
                .filter(
                  (w) =>
                    !(
                      renderTarget === "server" &&
                      (w.code === "DURATION_OVER_3_MIN" ||
                        w.code === "NO_CROSS_ORIGIN_ISOLATION")
                    ),
                )
                .map((warning) => (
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

          {/* Thanh tiến độ */}
          {(isExporting ||
            progress.stage === "done" ||
            progress.stage === "cancelled") && (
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
                    progress.stage === "done" ? "bg-emerald-500" : "bg-indigo-500"
                  }`}
                  style={{ width: `${progress.percent}%` }}
                />
              </div>

              {downloadState && (
                <div className="flex items-center justify-between pt-1 text-[11px] text-zinc-400">
                  <span className="truncate">
                    {downloadState.fileName}
                    {downloadState.sizeLabel ? ` (${downloadState.sizeLabel})` : ""}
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

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200"
            >
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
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
                disabled={analysis.totalDurationMs <= 0 || serverUnavailable}
                onClick={handleStartExport}
                className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {downloadState
                    ? "Xuất lại MP4"
                    : renderTarget === "server"
                      ? "Gửi render trên Server"
                      : "Bắt đầu xuất MP4"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
