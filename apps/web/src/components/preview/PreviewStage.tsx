"use client";

import { useEffect, useMemo, useRef } from "react";
import { Pause, Play, Volume2 } from "lucide-react";
import {
  browserMediaCache,
  findActiveClipsAtTime,
  getProjectDuration,
  renderFrame,
  syncMediaPlayback,
} from "@video-editor/engine";
import { useProjectStore } from "@/stores";

function getPreviewCanvasSize(aspectRatio: "16:9" | "9:16" | "1:1"): {
  width: number;
  height: number;
} {
  if (aspectRatio === "9:16") return { width: 540, height: 960 };
  if (aspectRatio === "1:1") return { width: 720, height: 720 };
  return { width: 960, height: 540 };
}

export function PreviewStage() {
  const project = useProjectStore((s) => s.project);
  const currentTime = useProjectStore((s) => s.currentTime);
  const isPlaying = useProjectStore((s) => s.isPlaying);
  const setCurrentTime = useProjectStore((s) => s.setCurrentTime);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const totalDuration = useMemo(() => getProjectDuration(project), [project]);
  const canvasSize = useMemo(
    () => getPreviewCanvasSize(project.aspectRatio),
    [project.aspectRatio],
  );

  const activeVideo = useMemo(
    () => findActiveClipsAtTime(project, currentTime, "video").at(-1)?.clip ?? null,
    [project, currentTime],
  );

  const activeAudio = useMemo(
    () => findActiveClipsAtTime(project, currentTime, "audio").at(-1)?.clip ?? null,
    [project, currentTime],
  );

  // Đồng bộ media (seek / play / pause / speed / volume) và vẽ khung hình lên Canvas 2D
  useEffect(() => {
    syncMediaPlayback(project, currentTime, isPlaying, browserMediaCache);

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (ctx) {
      renderFrame(project, currentTime, ctx, browserMediaCache);
    }
  }, [project, currentTime, isPlaying, canvasSize.width, canvasSize.height]);

  // Vẽ lại khung hình ngay khi video/ảnh hoàn tất load hoặc seek xong (khi đang dừng/scrubbing)
  useEffect(() => {
    return browserMediaCache.subscribe(() => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!ctx) return;
      const state = useProjectStore.getState();
      renderFrame(state.project, state.currentTime, ctx, browserMediaCache);
    });
  }, []);

  const handleTogglePlay = () => {
    if (!isPlaying && totalDuration > 0 && currentTime >= totalDuration) {
      setCurrentTime(0);
    }
    setIsPlaying(!isPlaying);
  };

  const frameDimensionClass =
    project.aspectRatio === "9:16"
      ? "h-full aspect-[9/16]"
      : project.aspectRatio === "1:1"
        ? "h-full aspect-square"
        : "w-full max-w-full max-h-full aspect-video";

  return (
    <section
      aria-label="Khung xem trước video Canvas 2D"
      className="relative flex h-[320px] sm:h-[380px] md:h-[420px] w-full items-center justify-center overflow-hidden rounded-xl border border-zinc-800/80 bg-[#09090b] p-3"
    >
      <div
        onClick={handleTogglePlay}
        role="button"
        tabIndex={0}
        aria-label={isPlaying ? "Tạm dừng xem trước" : "Phát xem trước"}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleTogglePlay();
          }
        }}
        className={`group relative flex cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-zinc-800/70 bg-black transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${frameDimensionClass}`}
      >
        {/* Canvas 2D render realtime */}
        <canvas
          ref={canvasRef}
          width={canvasSize.width}
          height={canvasSize.height}
          className="h-full w-full block object-contain"
        />

        {/* Badges góc trên hiển thị clip đang hoạt động & tỷ lệ khung hình */}
        <div className="pointer-events-none absolute top-3 left-3 right-3 flex items-center justify-between gap-2 text-[11px]">
          <span className="rounded-md border border-zinc-800/80 bg-zinc-900/80 px-2 py-0.5 font-medium text-zinc-200 backdrop-blur-xs">
            {activeVideo ? (activeVideo.name ?? activeVideo.id) : "Khoảng trống"}
          </span>

          <div className="flex items-center gap-1.5">
            {activeAudio && (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-800/50 bg-emerald-950/75 px-2 py-0.5 text-emerald-300 backdrop-blur-xs">
                <Volume2 className="h-3 w-3" aria-hidden="true" />
                <span className="max-w-28 truncate">
                  {activeAudio.name ?? "Âm thanh"}
                </span>
              </span>
            )}
            <span className="rounded-md border border-zinc-800/80 bg-zinc-900/80 px-1.5 py-0.5 font-mono text-zinc-400 backdrop-blur-xs">
              {project.aspectRatio}
            </span>
          </div>
        </div>

        {/* Nút Play / Pause nổi ở giữa */}
        <div
          className={`pointer-events-none absolute flex h-14 w-14 items-center justify-center rounded-full text-zinc-200 transition-all group-hover:scale-105 ${
            isPlaying
              ? "bg-black/45 opacity-0 group-hover:opacity-100"
              : "bg-black/35 opacity-95 group-hover:bg-black/55"
          }`}
          aria-hidden="true"
        >
          {isPlaying ? (
            <Pause className="h-7 w-7 stroke-[1.6]" />
          ) : (
            <Play className="h-8 w-8 translate-x-0.5 stroke-[1.6]" />
          )}
        </div>
      </div>
    </section>
  );
}
