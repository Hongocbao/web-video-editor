"use client";

import { create, useStore } from "zustand";
import { temporal, type TemporalState } from "zundo";
import {
  addAsset as addAssetOp,
  addClip as addClipOp,
  createClipFromAsset,
  createTextClip,
  DEFAULT_IMAGE_DURATION_MS,
  deleteClip as deleteClipOp,
  findNextAvailableStartTime,
  moveClip as moveClipOp,
  resetClipFilters as resetClipFiltersOp,
  setClipChromaKey as setClipChromaKeyOp,
  setClipFilter as setClipFilterOp,
  setClipSpeed as setClipSpeedOp,
  setClipTextStyle as setClipTextStyleOp,
  setClipTransition as setClipTransitionOp,
  setClipVolume as setClipVolumeOp,
  setProjectAspectRatio as setProjectAspectRatioOp,
  setProjectName as setProjectNameOp,
  setTrackLocked as setTrackLockedOp,
  setTrackMuted as setTrackMutedOp,
  splitClip as splitClipOp,
  trimClip as trimClipOp,
  updateClip as updateClipOp,
  type BasicFilterType,
  type TrimClipParams,
} from "@video-editor/engine";
import {
  createMockProject,
  parseProjectJSON,
  type AspectRatio,
  type Asset,
  type ChromaKeyConfig,
  type Clip,
  type ClipTransition,
  type ProjectJSON,
  type TextStyle,
} from "@video-editor/schema";

export const DEFAULT_PX_PER_MS = 0.0095;
export const MIN_PX_PER_MS = 0.004;
export const MAX_PX_PER_MS = 0.08;

export type EditorToolTab = "library" | "effects" | "text" | "audio";

export interface ProjectHistorySlice {
  project: ProjectJSON;
}

export interface ProjectStoreState extends ProjectHistorySlice {
  /** Trạng thái UI tạm thời (KHÔNG lưu vào ProjectJSON và KHÔNG đưa vào lịch sử undo/redo) */
  selectedClipId: string | null;
  /** Vị trí playhead hiện tại tính bằng số nguyên mili giây (ms) */
  currentTime: number;
  isPlaying: boolean;
  /** Mức zoom của timeline (px trên mỗi ms) */
  pxPerMs: number;
  activeToolTab: EditorToolTab | null;

  /** Thao tác project (được ghi vào lịch sử undo/redo thông qua zundo) */
  loadProject: (input: unknown) => void;
  resetToMockProject: () => void;
  setProjectName: (name: string) => void;
  setAspectRatio: (aspectRatio: AspectRatio) => void;
  addAsset: (asset: Asset) => void;
  addClip: (trackId: string, clip: Clip) => void;
  addClipFromAsset: (
    asset: Asset,
    desiredStartTime?: number,
    preferredTrackId?: string,
  ) => Clip | null;
  addTextClipAtPlayhead: (content?: string) => Clip | null;
  updateClip: (clipId: string, patch: Partial<Omit<Clip, "id">>) => void;
  moveClip: (clipId: string, targetTrackId: string, newStartTime: number) => void;
  trimClip: (clipId: string, params: TrimClipParams) => void;
  splitClip: (clipId: string, splitTimeMs: number, newClipId?: string) => void;
  deleteClip: (clipId: string) => void;
  setClipVolume: (clipId: string, volume: number) => void;
  setClipSpeed: (clipId: string, speed: number) => void;
  setClipFilter: (
    clipId: string,
    filterType: BasicFilterType,
    value: number,
  ) => void;
  resetClipFilters: (clipId: string) => void;
  setClipChromaKey: (clipId: string, patch: Partial<ChromaKeyConfig>) => void;
  setClipTransition: (
    clipId: string,
    edge: "in" | "out",
    transition: ClipTransition,
  ) => void;
  setClipTextStyle: (clipId: string, stylePatch: Partial<TextStyle>) => void;
  setTrackMuted: (trackId: string, muted: boolean) => void;
  setTrackLocked: (trackId: string, locked: boolean) => void;

  /** Thao tác trạng thái UI tạm thời */
  selectClip: (clipId: string | null) => void;
  setCurrentTime: (timeMs: number) => void;
  setIsPlaying: (isPlaying: boolean) => void;
  setPxPerMs: (pxPerMs: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  setActiveToolTab: (tab: EditorToolTab | null) => void;
}

export const useProjectStore = create<ProjectStoreState>()(
  temporal(
    (set) => ({
      project: createMockProject(),
      selectedClipId: null,
      currentTime: 12000,
      isPlaying: false,
      pxPerMs: DEFAULT_PX_PER_MS,
      activeToolTab: null,

      loadProject: (input) => {
        const parsed = parseProjectJSON(input);
        set({
          project: parsed,
          selectedClipId: null,
          currentTime: 0,
          isPlaying: false,
          pxPerMs: DEFAULT_PX_PER_MS,
        });
        useProjectStore.temporal.getState().clear();
      },

      resetToMockProject: () => {
        set({
          project: createMockProject(),
          selectedClipId: null,
          currentTime: 12000,
          isPlaying: false,
          pxPerMs: DEFAULT_PX_PER_MS,
        });
        useProjectStore.temporal.getState().clear();
      },

      setProjectName: (name) =>
        set((state) => {
          const next = setProjectNameOp(state.project, name);
          return next === state.project ? state : { project: next };
        }),

      setAspectRatio: (aspectRatio) =>
        set((state) => {
          const next = setProjectAspectRatioOp(state.project, aspectRatio);
          return next === state.project ? state : { project: next };
        }),

      addAsset: (asset) =>
        set((state) => {
          const next = addAssetOp(state.project, asset);
          return next === state.project ? state : { project: next };
        }),

      addClip: (trackId, clip) =>
        set((state) => {
          const next = addClipOp(state.project, trackId, clip);
          return next === state.project ? state : { project: next };
        }),

      addClipFromAsset: (asset, desiredStartTime, preferredTrackId) => {
        let createdClip: Clip | null = null;
        set((state) => {
          const requiredTrackType = asset.type === "audio" ? "audio" : "video";
          const targetTrack =
            (preferredTrackId
              ? state.project.tracks.find(
                  (t) =>
                    t.id === preferredTrackId &&
                    t.type === requiredTrackType &&
                    !t.locked,
                )
              : undefined) ??
            state.project.tracks.find(
              (t) => t.type === requiredTrackType && !t.locked,
            );

          if (!targetTrack) {
            return state;
          }

          const withAsset = addAssetOp(state.project, asset);
          const clipDuration =
            asset.type === "image"
              ? DEFAULT_IMAGE_DURATION_MS
              : Math.max(100, Math.round(asset.duration ?? DEFAULT_IMAGE_DURATION_MS));
          const startTime = findNextAvailableStartTime(
            targetTrack,
            desiredStartTime ?? state.currentTime,
            clipDuration,
          );
          const clip = createClipFromAsset(asset, startTime);
          const nextProject = addClipOp(withAsset, targetTrack.id, clip);
          createdClip = clip;

          return {
            project: nextProject,
            selectedClipId: clip.id,
          };
        });
        return createdClip;
      },

      addTextClipAtPlayhead: (content = "Chữ mới") => {
        let createdClip: Clip | null = null;
        set((state) => {
          const textTrack = state.project.tracks.find(
            (t) => t.type === "text" && !t.locked,
          );
          if (!textTrack) {
            return state;
          }
          const durationMs = 5000;
          const startTime = findNextAvailableStartTime(
            textTrack,
            state.currentTime,
            durationMs,
          );
          const clip = createTextClip(startTime, content, durationMs);
          const nextProject = addClipOp(state.project, textTrack.id, clip);
          createdClip = clip;
          return {
            project: nextProject,
            selectedClipId: clip.id,
          };
        });
        return createdClip;
      },

      updateClip: (clipId, patch) =>
        set((state) => {
          const next = updateClipOp(state.project, clipId, patch);
          return next === state.project ? state : { project: next };
        }),

      moveClip: (clipId, targetTrackId, newStartTime) =>
        set((state) => {
          const next = moveClipOp(state.project, clipId, targetTrackId, newStartTime);
          return next === state.project ? state : { project: next };
        }),

      trimClip: (clipId, params) =>
        set((state) => {
          const next = trimClipOp(state.project, clipId, params);
          return next === state.project ? state : { project: next };
        }),

      splitClip: (clipId, splitTimeMs, newClipId) =>
        set((state) => {
          const next = splitClipOp(state.project, clipId, splitTimeMs, newClipId);
          return next === state.project ? state : { project: next };
        }),

      deleteClip: (clipId) =>
        set((state) => {
          const next = deleteClipOp(state.project, clipId);
          if (next === state.project) {
            return state;
          }
          return {
            project: next,
            selectedClipId:
              state.selectedClipId === clipId ? null : state.selectedClipId,
          };
        }),

      setClipVolume: (clipId, volume) =>
        set((state) => {
          const next = setClipVolumeOp(state.project, clipId, volume);
          return next === state.project ? state : { project: next };
        }),

      setClipSpeed: (clipId, speed) =>
        set((state) => {
          const next = setClipSpeedOp(state.project, clipId, speed);
          return next === state.project ? state : { project: next };
        }),

      setClipFilter: (clipId, filterType, value) =>
        set((state) => {
          const next = setClipFilterOp(state.project, clipId, filterType, value);
          return next === state.project ? state : { project: next };
        }),

      resetClipFilters: (clipId) =>
        set((state) => {
          const next = resetClipFiltersOp(state.project, clipId);
          return next === state.project ? state : { project: next };
        }),

      setClipChromaKey: (clipId, patch) =>
        set((state) => {
          const next = setClipChromaKeyOp(state.project, clipId, patch);
          return next === state.project ? state : { project: next };
        }),

      setClipTransition: (clipId, edge, transition) =>
        set((state) => {
          const next = setClipTransitionOp(state.project, clipId, edge, transition);
          return next === state.project ? state : { project: next };
        }),

      setClipTextStyle: (clipId, stylePatch) =>
        set((state) => {
          const next = setClipTextStyleOp(state.project, clipId, stylePatch);
          return next === state.project ? state : { project: next };
        }),

      setTrackMuted: (trackId, muted) =>
        set((state) => {
          const next = setTrackMutedOp(state.project, trackId, muted);
          return next === state.project ? state : { project: next };
        }),

      setTrackLocked: (trackId, locked) =>
        set((state) => {
          const next = setTrackLockedOp(state.project, trackId, locked);
          return next === state.project ? state : { project: next };
        }),

      selectClip: (clipId) => set({ selectedClipId: clipId }),

      setCurrentTime: (timeMs) =>
        set({ currentTime: Math.max(0, Math.round(timeMs)) }),

      setIsPlaying: (isPlaying) => set({ isPlaying }),

      setPxPerMs: (pxPerMs) =>
        set({
          pxPerMs: Math.min(MAX_PX_PER_MS, Math.max(MIN_PX_PER_MS, pxPerMs)),
        }),

      zoomIn: () =>
        set((state) => ({
          pxPerMs: Math.min(MAX_PX_PER_MS, state.pxPerMs * 1.35),
        })),

      zoomOut: () =>
        set((state) => ({
          pxPerMs: Math.max(MIN_PX_PER_MS, state.pxPerMs / 1.35),
        })),

      resetZoom: () => set({ pxPerMs: DEFAULT_PX_PER_MS }),

      setActiveToolTab: (tab) =>
        set((state) => ({
          activeToolTab: state.activeToolTab === tab ? null : tab,
        })),
    }),
    {
      limit: 50,
      partialize: (state): ProjectHistorySlice => ({
        project: state.project,
      }),
      equality: (pastState, currentState) =>
        pastState.project === currentState.project,
    },
  ),
);

/**
 * Hook đọc trạng thái lịch sử undo/redo của project (từ zundo temporal store).
 * Ví dụ: const undo = useProjectHistory((s) => s.undo);
 */
export function useProjectHistory<T>(
  selector: (state: TemporalState<ProjectHistorySlice>) => T,
): T {
  return useStore(useProjectStore.temporal, selector);
}

/** Lấy trực tiếp temporal API ngoài React (phím tắt, gộp thao tác kéo chuột với pause/resume). */
export function getProjectHistory(): TemporalState<ProjectHistorySlice> {
  return useProjectStore.temporal.getState();
}
