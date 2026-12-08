"use client";

import { useMemo } from "react";
import {
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { findSplittableClipId } from "@video-editor/engine";
import {
  DEFAULT_PX_PER_MS,
  MAX_PX_PER_MS,
  MIN_PX_PER_MS,
  useProjectHistory,
  useProjectStore,
} from "@/stores";

export function EditorToolbar() {
  const project = useProjectStore((s) => s.project);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const currentTime = useProjectStore((s) => s.currentTime);
  const pxPerMs = useProjectStore((s) => s.pxPerMs);
  const splitClip = useProjectStore((s) => s.splitClip);
  const deleteClip = useProjectStore((s) => s.deleteClip);
  const zoomIn = useProjectStore((s) => s.zoomIn);
  const zoomOut = useProjectStore((s) => s.zoomOut);
  const resetZoom = useProjectStore((s) => s.resetZoom);

  const canUndo = useProjectHistory((s) => s.pastStates.length > 0);
  const canRedo = useProjectHistory((s) => s.futureStates.length > 0);
  const undo = useProjectHistory((s) => s.undo);
  const redo = useProjectHistory((s) => s.redo);

  const splittableClipId = useMemo(
    () => findSplittableClipId(project, selectedClipId, currentTime),
    [project, selectedClipId, currentTime],
  );

  const canDelete = useMemo(() => {
    if (!selectedClipId) return false;
    for (const track of project.tracks) {
      if (track.clips.some((c) => c.id === selectedClipId)) {
        return !track.locked;
      }
    }
    return false;
  }, [project, selectedClipId]);

  const zoomPercent = Math.round((pxPerMs / DEFAULT_PX_PER_MS) * 100);
  const canZoomIn = pxPerMs < MAX_PX_PER_MS - 1e-6;
  const canZoomOut = pxPerMs > MIN_PX_PER_MS + 1e-6;

  const handleSplit = () => {
    if (splittableClipId) {
      splitClip(splittableClipId, currentTime);
    }
  };

  const handleDelete = () => {
    if (selectedClipId && canDelete) {
      deleteClip(selectedClipId);
    }
  };

  const baseButtonClass =
    "flex h-10 items-center justify-center rounded-lg border border-zinc-800 bg-[#1a1a1e] text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-[#232329] active:bg-[#2a2a31] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-zinc-800 disabled:hover:bg-[#1a1a1e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400";

  return (
    <div
      role="toolbar"
      aria-label="Thanh công cụ chỉnh sửa timeline"
      className="grid grid-cols-5 gap-2 pb-3"
    >
      {/* 1. Split */}
      <button
        type="button"
        onClick={handleSplit}
        disabled={!splittableClipId}
        aria-label="Cắt clip tại vị trí playhead (S)"
        title={
          splittableClipId
            ? "Cắt clip tại vị trí playhead (S)"
            : "Đặt playhead vào giữa clip để cắt (S)"
        }
        className={baseButtonClass}
      >
        <Scissors className="h-4 w-4" aria-hidden="true" />
      </button>

      {/* 2. Delete */}
      <button
        type="button"
        onClick={handleDelete}
        disabled={!canDelete}
        aria-label="Xóa clip đang chọn (Delete)"
        title={
          canDelete
            ? "Xóa clip đang chọn (Delete)"
            : "Chọn một clip trên timeline để xóa"
        }
        className={baseButtonClass}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>

      {/* 3. Undo */}
      <button
        type="button"
        onClick={() => undo()}
        disabled={!canUndo}
        aria-label="Hoàn tác (Ctrl+Z)"
        title="Hoàn tác (Ctrl+Z)"
        className={baseButtonClass}
      >
        <Undo2 className="h-4 w-4" aria-hidden="true" />
      </button>

      {/* 4. Redo */}
      <button
        type="button"
        onClick={() => redo()}
        disabled={!canRedo}
        aria-label="Làm lại (Ctrl+Shift+Z)"
        title="Làm lại (Ctrl+Shift+Z)"
        className={baseButtonClass}
      >
        <Redo2 className="h-4 w-4" aria-hidden="true" />
      </button>

      {/* 5. Zoom Controls */}
      <div
        role="group"
        aria-label="Thu phóng timeline"
        className="flex h-10 items-center justify-between rounded-lg border border-zinc-800 bg-[#1a1a1e] px-1"
      >
        <button
          type="button"
          onClick={zoomOut}
          disabled={!canZoomOut}
          aria-label="Thu nhỏ timeline (-)"
          title="Thu nhỏ timeline (-)"
          className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={resetZoom}
          aria-label={`Mức phóng hiện tại ${zoomPercent}%, nhấn để đặt lại 100%`}
          title="Nhấn để đặt lại mức zoom 100%"
          className="rounded px-1.5 py-0.5 font-mono text-[11px] text-zinc-300 tabular-nums transition-colors hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          {zoomPercent}%
        </button>

        <button
          type="button"
          onClick={zoomIn}
          disabled={!canZoomIn}
          aria-label="Phóng to timeline (+)"
          title="Phóng to timeline (+)"
          className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
