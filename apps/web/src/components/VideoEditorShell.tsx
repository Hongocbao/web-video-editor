"use client";

import { useEffect, useRef, useState } from "react";
import {
  AudioMasterClock,
  browserMediaCache,
  findSplittableClipId,
  getProjectDuration,
} from "@video-editor/engine";
import { getProjectHistory, useProjectStore } from "@/stores";
import { EditorHeader } from "./EditorHeader";
import { PreviewStage } from "./preview/PreviewStage";
import { PlaybackControls } from "./preview/PlaybackControls";
import { EditorToolbar } from "./timeline/EditorToolbar";
import { TimelinePanel } from "./timeline/TimelinePanel";
import { BottomToolBar } from "./BottomToolBar";
import { ExportModal } from "./export/ExportModal";

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function VideoEditorShell() {
  const isPlaying = useProjectStore((s) => s.isPlaying);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const clockRef = useRef<AudioMasterClock | null>(null);

  // Giải phóng AudioContext và object URL media khi thoát editor
  useEffect(() => {
    const clock = new AudioMasterClock();
    clockRef.current = clock;
    return () => {
      clock.dispose();
      clockRef.current = null;
      browserMediaCache.pauseAll();
    };
  }, []);

  // Vòng lặp phát dựa trên master clock AudioContext.currentTime (không tự cộng dồn dt)
  useEffect(() => {
    const clock = clockRef.current;
    if (!isPlaying) {
      clock?.stop();
      browserMediaCache.pauseAll();
      return;
    }

    const startState = useProjectStore.getState();
    const activeClock = clock ?? new AudioMasterClock();
    clockRef.current = activeClock;
    activeClock.start(startState.currentTime);

    let rafId = 0;

    const tick = () => {
      const state = useProjectStore.getState();
      if (!state.isPlaying) return;

      const totalDuration = getProjectDuration(state.project);
      if (totalDuration <= 0) {
        state.setIsPlaying(false);
        return;
      }

      const nextTime = activeClock.getCurrentTimeMs();
      if (nextTime >= totalDuration) {
        state.setCurrentTime(totalDuration);
        state.setIsPlaying(false);
        activeClock.stop();
        browserMediaCache.pauseAll();
        return;
      }

      if (nextTime !== state.currentTime) {
        state.setCurrentTime(nextTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      activeClock.stop();
    };
  }, [isPlaying]);

  // Phím tắt chuẩn theo skill timeline-ui
  useEffect(() => {
    if (isExportModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) return;

      const state = useProjectStore.getState();
      const history = getProjectHistory();
      const mod = e.ctrlKey || e.metaKey;

      // Ctrl/Cmd + Z (Undo) & Ctrl/Cmd + Shift + Z / Ctrl + Y (Redo)
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          history.redo();
        } else {
          history.undo();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        history.redo();
        return;
      }

      // Space: Phát / Tạm dừng
      if (e.code === "Space" && !mod) {
        e.preventDefault();
        const total = getProjectDuration(state.project);
        if (!state.isPlaying && total > 0 && state.currentTime >= total) {
          state.setCurrentTime(0);
        }
        state.setIsPlaying(!state.isPlaying);
        return;
      }

      // S: Cắt clip tại playhead
      if (e.key.toLowerCase() === "s" && !mod) {
        e.preventDefault();
        const targetId = findSplittableClipId(
          state.project,
          state.selectedClipId,
          state.currentTime,
        );
        if (targetId) {
          state.splitClip(targetId, state.currentTime);
        }
        return;
      }

      // Delete / Backspace: Xóa clip đang chọn
      if ((e.key === "Delete" || e.key === "Backspace") && !mod) {
        if (state.selectedClipId) {
          e.preventDefault();
          state.deleteClip(state.selectedClipId);
        }
        return;
      }

      // + / = : Zoom in, - : Zoom out
      if ((e.key === "+" || e.key === "=") && !mod) {
        e.preventDefault();
        state.zoomIn();
        return;
      }

      if (e.key === "-" && !mod) {
        e.preventDefault();
        state.zoomOut();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isExportModalOpen]);

  return (
    <main className="min-h-screen w-full bg-[#111113] px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto w-full max-w-5xl rounded-2xl border border-zinc-800/90 bg-[#18181b] p-4 sm:p-5 shadow-2xl shadow-black/50">
        <EditorHeader
          onExportClick={() => {
            useProjectStore.getState().setIsPlaying(false);
            setIsExportModalOpen(true);
          }}
        />

        <PreviewStage />

        <PlaybackControls />

        <EditorToolbar />

        <TimelinePanel />

        <BottomToolBar />
      </div>

      <ExportModal
        open={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
      />
    </main>
  );
}
