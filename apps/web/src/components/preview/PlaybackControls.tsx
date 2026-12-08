"use client";

import { useMemo } from "react";
import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { formatTimecode, getProjectDuration } from "@video-editor/engine";
import { useProjectStore } from "@/stores";

export function PlaybackControls() {
  const project = useProjectStore((s) => s.project);
  const currentTime = useProjectStore((s) => s.currentTime);
  const isPlaying = useProjectStore((s) => s.isPlaying);
  const setCurrentTime = useProjectStore((s) => s.setCurrentTime);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);

  const totalDuration = useMemo(() => getProjectDuration(project), [project]);

  const handleSkipStart = () => {
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const handleTogglePlay = () => {
    if (!isPlaying && totalDuration > 0 && currentTime >= totalDuration) {
      setCurrentTime(0);
    }
    setIsPlaying(!isPlaying);
  };

  const handleSkipEnd = () => {
    setIsPlaying(false);
    setCurrentTime(totalDuration);
  };

  return (
    <div className="flex items-center justify-between py-2.5">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={handleSkipStart}
          aria-label="Về đầu timeline"
          title="Về đầu timeline"
          className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <SkipBack className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={isPlaying ? "Tạm dừng (Space)" : "Phát (Space)"}
          title={isPlaying ? "Tạm dừng (Space)" : "Phát (Space)"}
          className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-100 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          {isPlaying ? (
            <Pause className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4 translate-x-[1px]" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={handleSkipEnd}
          aria-label="Đến cuối timeline"
          title="Đến cuối timeline"
          className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <SkipForward className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div
        aria-label="Thời gian hiện tại và tổng thời lượng"
        className="font-mono text-xs tracking-wider text-zinc-400 tabular-nums"
      >
        <span className="text-zinc-200">{formatTimecode(currentTime)}</span>
        <span className="mx-1.5 text-zinc-600">/</span>
        <span>{formatTimecode(totalDuration)}</span>
      </div>
    </div>
  );
}
