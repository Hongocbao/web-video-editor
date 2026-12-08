"use client";

import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  AudioMasterClock,
  browserMediaCache,
  findSplittableClipId,
  getProjectDuration,
} from "@video-editor/engine";
import { getProjectHistory, useProjectStore } from "@/stores";
import {
  clearDraftFromIndexedDB,
  restoreDraftFromIndexedDB,
  saveDraftToIndexedDB,
} from "@/lib/projectPersistence";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { EditorHeader, type AutosaveStatus } from "./EditorHeader";
import { PreviewStage } from "./preview/PreviewStage";
import { PlaybackControls } from "./preview/PlaybackControls";
import { EditorToolbar } from "./timeline/EditorToolbar";
import { TimelinePanel } from "./timeline/TimelinePanel";
import { BottomToolBar } from "./BottomToolBar";
import { ExportModal } from "./export/ExportModal";
import { SupabaseCloudModal } from "./cloud/SupabaseCloudModal";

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
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>("idle");
  const clockRef = useRef<AudioMasterClock | null>(null);
  const hydratedRef = useRef(false);

  // Theo dõi phiên đăng nhập Supabase (an toàn nếu chưa cấu hình env)
  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    let mounted = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (mounted) setCloudUser(data.user ?? null);
    });

    const { data: authSub } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (mounted) setCloudUser(session?.user ?? null);
      },
    );

    return () => {
      mounted = false;
      authSub.subscription.unsubscribe();
    };
  }, []);

  // Tự động khôi phục dự án + media từ IndexedDB khi mở trang / F5
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      try {
        const restored = await restoreDraftFromIndexedDB();
        if (cancelled) return;
        if (restored) {
          useProjectStore.getState().loadProject(restored.project);
          setAutosaveStatus("saved");
        }
      } finally {
        if (!cancelled) {
          hydratedRef.current = true;
        }
      }
    };

    void hydrate();

    // Debounce 1s tự động lưu vào IndexedDB mỗi khi project thay đổi
    let debounceTimer: number | null = null;
    let lastProjectRef = useProjectStore.getState().project;

    const unsubscribe = useProjectStore.subscribe((state) => {
      if (!hydratedRef.current) {
        lastProjectRef = state.project;
        return;
      }
      if (state.project === lastProjectRef) return;
      lastProjectRef = state.project;

      setAutosaveStatus("saving");
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }

      const snapshot = state.project;
      debounceTimer = window.setTimeout(() => {
        void saveDraftToIndexedDB(snapshot)
          .then(() => {
            if (!cancelled) setAutosaveStatus("saved");
          })
          .catch(() => {
            if (!cancelled) setAutosaveStatus("error");
          });
      }, 1000);
    });

    return () => {
      cancelled = true;
      unsubscribe();
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
    };
  }, []);

  // Giải phóng AudioContext và tạm dừng media khi thoát editor
  useEffect(() => {
    const clock = new AudioMasterClock();
    clockRef.current = clock;
    return () => {
      clock.dispose();
      clockRef.current = null;
      browserMediaCache.pauseAll();
    };
  }, []);

  // Vòng lặp phát dựa trên master clock AudioContext.currentTime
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
    if (isExportModalOpen || isCloudModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) return;

      const state = useProjectStore.getState();
      const history = getProjectHistory();
      const mod = e.ctrlKey || e.metaKey;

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

      if (e.code === "Space" && !mod) {
        e.preventDefault();
        const total = getProjectDuration(state.project);
        if (!state.isPlaying && total > 0 && state.currentTime >= total) {
          state.setCurrentTime(0);
        }
        state.setIsPlaying(!state.isPlaying);
        return;
      }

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

      if ((e.key === "Delete" || e.key === "Backspace") && !mod) {
        if (state.selectedClipId) {
          e.preventDefault();
          state.deleteClip(state.selectedClipId);
        }
        return;
      }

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
  }, [isExportModalOpen, isCloudModalOpen]);

  const handleResetDraft = async () => {
    const confirmed =
      typeof window === "undefined" ||
      window.confirm(
        "Xóa bản nháp đang lưu trong trình duyệt và khởi tạo lại dự án mẫu?",
      );
    if (!confirmed) return;

    useProjectStore.getState().setIsPlaying(false);
    browserMediaCache.dispose();
    try {
      await clearDraftFromIndexedDB();
    } catch {
      // Bỏ qua nếu trình duyệt chặn IndexedDB
    }
    hydratedRef.current = false;
    useProjectStore.getState().resetToMockProject();
    setAutosaveStatus("idle");
    window.setTimeout(() => {
      hydratedRef.current = true;
    }, 50);
  };

  return (
    <main className="min-h-screen w-full bg-[#111113] px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto w-full max-w-5xl rounded-2xl border border-zinc-800/90 bg-[#18181b] p-4 sm:p-5 shadow-2xl shadow-black/50">
        <EditorHeader
          autosaveStatus={autosaveStatus}
          cloudUserEmail={cloudUser?.email ?? null}
          onOpenCloud={() => {
            useProjectStore.getState().setIsPlaying(false);
            setIsCloudModalOpen(true);
          }}
          onResetDraft={() => void handleResetDraft()}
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

      <SupabaseCloudModal
        open={isCloudModalOpen}
        user={cloudUser}
        onClose={() => setIsCloudModalOpen(false)}
      />
    </main>
  );
}
