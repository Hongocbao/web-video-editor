"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { Lock, Unlock, Volume2, VolumeX } from "lucide-react";
import type { Clip, Track, TrackType } from "@video-editor/schema";
import {
  DEFAULT_SNAP_THRESHOLD_PX,
  collectSnapTargets,
  findSnapPosition,
  formatRulerLabel,
  formatTimecode,
  getClipChromaKey,
  getProjectDuration,
  getRulerStepMs,
  msToPx,
  pxToMs,
  resolveNonOverlappingStartTime,
  resolveTrimHandleBounds,
} from "@video-editor/engine";
import { useProjectStore } from "@/stores";
import { ASSET_DRAG_MIME } from "@/components/BottomToolBar";

interface ActiveMoveState {
  mode: "move";
  clipId: string;
  trackId: string;
  initialStartTime: number;
  currentStartTime: number;
  duration: number;
  pointerStartX: number;
  guideMs: number | null;
}

interface ActiveTrimState {
  mode: "trim";
  edge: "left" | "right";
  clipId: string;
  trackId: string;
  initialClip: Clip;
  startTime: number;
  duration: number;
  trimStart: number;
  trimEnd: number;
  isSourceBounded: boolean;
  assetDurationMs?: number;
  pointerStartX: number;
  guideMs: number | null;
}

type ClipInteractionState = ActiveMoveState | ActiveTrimState;

const CLIP_THEME: Record<TrackType, { idle: string; selected: string }> = {
  video: {
    idle: "bg-[#252238] border-[#423b66] text-[#b8acee] hover:border-[#5b528c]",
    selected:
      "bg-[#2e2a47] border-[#8b7ce8] text-[#dcd6ff] ring-1 ring-[#8b7ce8]/60",
  },
  audio: {
    idle: "bg-[#182b1d] border-[#2b5234] text-[#55d673] hover:border-[#3c7348]",
    selected:
      "bg-[#1e3724] border-[#5ee67e] text-[#9bf5af] ring-1 ring-[#5ee67e]/60",
  },
  text: {
    idle: "bg-[#162b2a] border-[#28524e] text-[#4ecdc1] hover:border-[#39756f]",
    selected:
      "bg-[#1c3836] border-[#5ee6d9] text-[#9ff5ec] ring-1 ring-[#5ee6d9]/60",
  },
};

export function TimelinePanel() {
  const project = useProjectStore((s) => s.project);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const currentTime = useProjectStore((s) => s.currentTime);
  const pxPerMs = useProjectStore((s) => s.pxPerMs);

  const selectClip = useProjectStore((s) => s.selectClip);
  const setCurrentTime = useProjectStore((s) => s.setCurrentTime);
  const setIsPlaying = useProjectStore((s) => s.setIsPlaying);
  const addClipFromAsset = useProjectStore((s) => s.addClipFromAsset);
  const moveClip = useProjectStore((s) => s.moveClip);
  const trimClip = useProjectStore((s) => s.trimClip);
  const setTrackMuted = useProjectStore((s) => s.setTrackMuted);
  const setTrackLocked = useProjectStore((s) => s.setTrackLocked);
  const zoomIn = useProjectStore((s) => s.zoomIn);
  const zoomOut = useProjectStore((s) => s.zoomOut);

  const lanesRef = useRef<HTMLDivElement | null>(null);
  const [interaction, setInteraction] = useState<ClipInteractionState | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [dropHoverTrackId, setDropHoverTrackId] = useState<string | null>(null);

  const projectDuration = useMemo(() => getProjectDuration(project), [project]);

  const timelineEndMs = useMemo(() => {
    let activeEnd = 0;
    if (interaction?.mode === "move") {
      activeEnd = interaction.currentStartTime + interaction.duration;
    } else if (interaction?.mode === "trim") {
      activeEnd = interaction.startTime + interaction.duration;
    }
    return Math.max(90000, projectDuration, activeEnd);
  }, [projectDuration, interaction]);

  const rulerStepMs = useMemo(() => getRulerStepMs(pxPerMs, 160), [pxPerMs]);

  const rulerTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let ms = 0; ms <= timelineEndMs; ms += rulerStepMs) {
      ticks.push(ms);
    }
    if (ticks[ticks.length - 1] !== timelineEndMs) {
      ticks.push(timelineEndMs);
    }
    return ticks;
  }, [timelineEndMs, rulerStepMs]);

  const timelineWidthPx = useMemo(
    () => Math.ceil(msToPx(timelineEndMs, pxPerMs)) + 36,
    [timelineEndMs, pxPerMs],
  );

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const lanesEl = lanesRef.current;
      if (!lanesEl) return;
      const rect = lanesEl.getBoundingClientRect();
      const relativeX = Math.max(0, clientX - rect.left);
      const nextTimeMs = Math.min(timelineEndMs, pxToMs(relativeX, pxPerMs));
      setCurrentTime(nextTimeMs);
    },
    [pxPerMs, setCurrentTime, timelineEndMs],
  );

  // Kéo / click thước đo hoặc đầu playhead màu đỏ
  const handleScrubPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPlaying(false);
    setIsScrubbing(true);
    seekFromClientX(e.clientX);
  };

  const handleScrubPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!isScrubbing) return;
    seekFromClientX(e.clientX);
  };

  const handleScrubPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    if (!isScrubbing) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsScrubbing(false);
  };

  // Kéo thân clip để di chuyển (1 bước undo khi thả chuột)
  const handleClipPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    track: Track,
    clip: Clip,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    selectClip(clip.id);
    if (track.locked) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    setInteraction({
      mode: "move",
      clipId: clip.id,
      trackId: track.id,
      initialStartTime: clip.startTime,
      currentStartTime: clip.startTime,
      duration: clip.duration,
      pointerStartX: e.clientX,
      guideMs: null,
    });
  };

  const handleClipPointerMove = (
    e: ReactPointerEvent<HTMLDivElement>,
    track: Track,
    clipId: string,
  ) => {
    if (
      !interaction ||
      interaction.mode !== "move" ||
      interaction.clipId !== clipId
    ) {
      return;
    }

    const deltaPx = e.clientX - interaction.pointerStartX;
    const rawStartMs = Math.max(
      0,
      interaction.initialStartTime + pxToMs(deltaPx, pxPerMs),
    );

    const snapTargets = collectSnapTargets(project, currentTime, interaction.clipId);
    const { snappedStartMs, guideMs } = findSnapPosition(
      rawStartMs,
      interaction.duration,
      snapTargets,
      pxPerMs,
      DEFAULT_SNAP_THRESHOLD_PX,
    );

    const resolvedStartMs = resolveNonOverlappingStartTime(
      track.clips,
      interaction.clipId,
      snappedStartMs,
      interaction.duration,
      interaction.currentStartTime,
    );

    const activeGuideMs = resolvedStartMs === snappedStartMs ? guideMs : null;

    if (
      resolvedStartMs !== interaction.currentStartTime ||
      activeGuideMs !== interaction.guideMs
    ) {
      setInteraction((prev) =>
        prev && prev.mode === "move"
          ? {
              ...prev,
              currentStartTime: resolvedStartMs,
              guideMs: activeGuideMs,
            }
          : prev,
      );
    }
  };

  const finishClipMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction || interaction.mode !== "move") return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const { clipId, trackId, initialStartTime, currentStartTime } = interaction;
    setInteraction(null);

    if (currentStartTime !== initialStartTime) {
      moveClip(clipId, trackId, currentStartTime);
    }
  };

  // Kéo tay nắm Trim trái / phải (chỉnh trimStart / trimEnd / duration, snap < 8px, 1 bước undo khi thả)
  const handleTrimPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    track: Track,
    clip: Clip,
    edge: "left" | "right",
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    selectClip(clip.id);
    if (track.locked) return;

    const asset = clip.assetId
      ? project.assets.find((a) => a.id === clip.assetId)
      : undefined;
    const isSourceBounded =
      track.type === "audio" ||
      (track.type === "video" && asset?.type !== "image");

    e.currentTarget.setPointerCapture(e.pointerId);
    setInteraction({
      mode: "trim",
      edge,
      clipId: clip.id,
      trackId: track.id,
      initialClip: clip,
      startTime: clip.startTime,
      duration: clip.duration,
      trimStart: clip.trimStart,
      trimEnd: clip.trimEnd,
      isSourceBounded,
      assetDurationMs: asset?.duration,
      pointerStartX: e.clientX,
      guideMs: null,
    });
  };

  const handleTrimPointerMove = (
    e: ReactPointerEvent<HTMLDivElement>,
    track: Track,
    clipId: string,
  ) => {
    if (
      !interaction ||
      interaction.mode !== "trim" ||
      interaction.clipId !== clipId
    ) {
      return;
    }

    const deltaPx = e.clientX - interaction.pointerStartX;
    const deltaMs = pxToMs(deltaPx, pxPerMs);
    const { initialClip, edge, isSourceBounded, assetDurationMs } = interaction;

    const desiredEdgeMs =
      edge === "left"
        ? initialClip.startTime + deltaMs
        : initialClip.startTime + initialClip.duration + deltaMs;

    const snapTargets = collectSnapTargets(project, currentTime, clipId);
    const resolved = resolveTrimHandleBounds({
      edge,
      clip: initialClip,
      trackClips: track.clips,
      isSourceBounded,
      assetDurationMs,
      desiredEdgeMs,
      snapTargetsMs: snapTargets,
      pxPerMs,
      thresholdPx: DEFAULT_SNAP_THRESHOLD_PX,
    });

    if (
      resolved.startTime !== interaction.startTime ||
      resolved.duration !== interaction.duration ||
      resolved.guideMs !== interaction.guideMs
    ) {
      setInteraction((prev) =>
        prev && prev.mode === "trim"
          ? {
              ...prev,
              startTime: resolved.startTime,
              duration: resolved.duration,
              trimStart: resolved.trimStart,
              trimEnd: resolved.trimEnd,
              guideMs: resolved.guideMs,
            }
          : prev,
      );
    }
  };

  const finishClipTrim = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction || interaction.mode !== "trim") return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const { clipId, initialClip, startTime, duration, trimStart, trimEnd } =
      interaction;
    setInteraction(null);

    if (
      startTime !== initialClip.startTime ||
      duration !== initialClip.duration ||
      trimStart !== initialClip.trimStart ||
      trimEnd !== initialClip.trimEnd
    ) {
      trimClip(clipId, { startTime, duration, trimStart, trimEnd });
    }
  };

  const handleTimelineWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      if (e.deltaY < 0) {
        zoomIn();
      } else {
        zoomOut();
      }
    }
  };

  const handleTrackDragOver = (
    e: ReactDragEvent<HTMLDivElement>,
    track: Track,
  ) => {
    if (track.locked || track.type === "text") return;
    if (!e.dataTransfer.types.includes(ASSET_DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (dropHoverTrackId !== track.id) {
      setDropHoverTrackId(track.id);
    }
  };

  const handleTrackDrop = (
    e: ReactDragEvent<HTMLDivElement>,
    track: Track,
  ) => {
    setDropHoverTrackId(null);
    if (track.locked || track.type === "text") return;
    const raw = e.dataTransfer.getData(ASSET_DRAG_MIME);
    if (!raw) return;

    e.preventDefault();
    try {
      const parsed = JSON.parse(raw) as { assetId?: string };
      const asset = project.assets.find((a) => a.id === parsed.assetId);
      if (!asset) return;

      const lanesEl = lanesRef.current;
      const dropMs = lanesEl
        ? Math.max(
            0,
            pxToMs(e.clientX - lanesEl.getBoundingClientRect().left, pxPerMs),
          )
        : currentTime;

      addClipFromAsset(asset, dropMs, track.id);
    } catch {
      // Bỏ qua payload kéo thả không hợp lệ
    }
  };

  const playheadX = msToPx(currentTime, pxPerMs);
  const snapGuideX =
    interaction?.guideMs !== null && interaction?.guideMs !== undefined
      ? msToPx(interaction.guideMs, pxPerMs)
      : null;

  return (
    <section
      aria-label="Khu vực Timeline"
      onWheel={handleTimelineWheel}
      className="overflow-hidden rounded-xl border border-zinc-800 bg-[#151518] px-3 py-2.5 select-none"
    >
      <div className="flex">
        {/* Cột nhãn track cố định bên trái */}
        <div className="w-[76px] shrink-0 pr-2">
          <div className="h-6" aria-hidden="true" />

          <div className="flex flex-col gap-1.5">
            {project.tracks.map((track) => (
              <div
                key={track.id}
                className="group flex h-10 items-center justify-between gap-1"
              >
                <span className="truncate text-xs font-medium text-zinc-400">
                  {track.name}
                </span>

                <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    onClick={() => setTrackMuted(track.id, !track.muted)}
                    aria-label={
                      track.muted
                        ? `Bật track ${track.name}`
                        : `Tắt tiếng / ẩn track ${track.name}`
                    }
                    title={track.muted ? "Bỏ tắt" : "Tắt track"}
                    className={`rounded p-0.5 transition-colors hover:bg-zinc-800 ${
                      track.muted
                        ? "text-amber-400 opacity-100"
                        : "text-zinc-500 hover:text-zinc-200"
                    }`}
                  >
                    {track.muted ? (
                      <VolumeX className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrackLocked(track.id, !track.locked)}
                    aria-label={
                      track.locked
                        ? `Mở khóa track ${track.name}`
                        : `Khóa track ${track.name}`
                    }
                    title={track.locked ? "Mở khóa track" : "Khóa track"}
                    className={`rounded p-0.5 transition-colors hover:bg-zinc-800 ${
                      track.locked
                        ? "text-rose-400 opacity-100"
                        : "text-zinc-500 hover:text-zinc-200"
                    }`}
                  >
                    {track.locked ? (
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Unlock className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Vùng timeline cuộn ngang */}
        <div
          className="timeline-scroll relative flex-1 overflow-x-auto pb-1"
          onClick={() => selectClip(null)}
        >
          <div
            ref={lanesRef}
            className="relative"
            style={{ width: `${timelineWidthPx}px`, minWidth: "100%" }}
          >
            {/* Thước đo thời gian */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Thước đo thời gian timeline"
              aria-valuemin={0}
              aria-valuemax={timelineEndMs}
              aria-valuenow={currentTime}
              aria-valuetext={formatTimecode(currentTime)}
              onPointerDown={handleScrubPointerDown}
              onPointerMove={handleScrubPointerMove}
              onPointerUp={handleScrubPointerUp}
              onPointerCancel={handleScrubPointerUp}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setCurrentTime(Math.max(0, currentTime - 1000));
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setCurrentTime(Math.min(timelineEndMs, currentTime + 1000));
                }
              }}
              className="relative h-6 cursor-ew-resize touch-none"
            >
              {rulerTicks.map((ms, index) => {
                const leftPx = msToPx(ms, pxPerMs);
                const isFirst = index === 0;
                const isLast = index === rulerTicks.length - 1;
                return (
                  <span
                    key={ms}
                    style={{ left: `${leftPx}px` }}
                    className={`pointer-events-none absolute top-0.5 font-mono text-[11px] text-zinc-500 tabular-nums ${
                      isFirst
                        ? "translate-x-0"
                        : isLast
                          ? "-translate-x-full"
                          : "-translate-x-1/2"
                    }`}
                  >
                    {formatRulerLabel(ms)}
                  </span>
                );
              })}
            </div>

            {/* Các đường track */}
            <div className="relative flex flex-col gap-1.5">
              {project.tracks.map((track) => {
                const theme = CLIP_THEME[track.type];
                return (
                  <div
                    key={track.id}
                    aria-label={`Track ${track.name}`}
                    onDragOver={(e) => handleTrackDragOver(e, track)}
                    onDragLeave={() => {
                      if (dropHoverTrackId === track.id) {
                        setDropHoverTrackId(null);
                      }
                    }}
                    onDrop={(e) => handleTrackDrop(e, track)}
                    className={`relative h-10 rounded-md transition-colors ${
                      dropHoverTrackId === track.id
                        ? "bg-indigo-500/15 ring-1 ring-indigo-400/60"
                        : "bg-zinc-900/40"
                    } ${track.muted ? "opacity-45" : ""}`}
                  >
                    {track.clips.map((clip) => {
                      const isInteractingThis = interaction?.clipId === clip.id;
                      const effectiveStart =
                        isInteractingThis && interaction.mode === "move"
                          ? interaction.currentStartTime
                          : isInteractingThis && interaction.mode === "trim"
                            ? interaction.startTime
                            : clip.startTime;
                      const effectiveDuration =
                        isInteractingThis && interaction.mode === "trim"
                          ? interaction.duration
                          : clip.duration;

                      const isSelected = selectedClipId === clip.id;
                      const leftPx = msToPx(effectiveStart, pxPerMs);
                      const widthPx = Math.max(
                        24,
                        msToPx(effectiveDuration, pxPerMs),
                      );
                      const displayLabel =
                        clip.name ??
                        (track.type === "text" ? clip.textContent : clip.id);

                      const hasTrIn =
                        clip.transitionIn && clip.transitionIn.type !== "none";
                      const hasTrOut =
                        clip.transitionOut && clip.transitionOut.type !== "none";
                      const hasChroma =
                        track.type === "video" && getClipChromaKey(clip).enabled;

                      return (
                        <div
                          key={clip.id}
                          role="button"
                          tabIndex={0}
                          aria-label={`${track.name}: ${displayLabel}, từ ${formatTimecode(effectiveStart)} đến ${formatTimecode(effectiveStart + effectiveDuration)}`}
                          aria-pressed={isSelected}
                          onPointerDown={(e) =>
                            handleClipPointerDown(e, track, clip)
                          }
                          onPointerMove={(e) =>
                            handleClipPointerMove(e, track, clip.id)
                          }
                          onPointerUp={finishClipMove}
                          onPointerCancel={finishClipMove}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              selectClip(clip.id);
                            }
                          }}
                          style={{
                            left: `${leftPx}px`,
                            width: `${widthPx}px`,
                          }}
                          className={`group/clip absolute top-0 bottom-0 flex items-center overflow-hidden rounded-md border px-2.5 text-xs font-medium transition-shadow touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                            track.locked
                              ? "cursor-not-allowed opacity-75"
                              : isInteractingThis
                                ? "z-20 cursor-grabbing shadow-lg shadow-black/50"
                                : "cursor-grab"
                          } ${isSelected ? theme.selected : theme.idle}`}
                        >
                          {/* Tay nắm Trim mép trái */}
                          {!track.locked && (
                            <div
                              role="slider"
                              aria-label={`Cắt đầu clip ${displayLabel}`}
                              aria-valuemin={0}
                              aria-valuemax={effectiveStart + effectiveDuration}
                              aria-valuenow={effectiveStart}
                              title="Kéo để cắt / giãn đầu clip (Trim Start)"
                              onPointerDown={(e) =>
                                handleTrimPointerDown(e, track, clip, "left")
                              }
                              onPointerMove={(e) =>
                                handleTrimPointerMove(e, track, clip.id)
                              }
                              onPointerUp={finishClipTrim}
                              onPointerCancel={finishClipTrim}
                              onClick={(e) => e.stopPropagation()}
                              className={`absolute top-0 bottom-0 left-0 z-10 flex w-2.5 cursor-ew-resize items-center justify-center touch-none transition-colors ${
                                isSelected
                                  ? "bg-white/20 hover:bg-white/40"
                                  : "bg-transparent group-hover/clip:bg-white/15 hover:bg-white/35"
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className="h-4 w-[2px] rounded-full bg-white/70 opacity-0 transition-opacity group-hover/clip:opacity-100"
                              />
                            </div>
                          )}

                          {/* Nội dung nhãn clip + chỉ báo hiệu ứng */}
                          <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5 px-0.5">
                            <span className="truncate">{displayLabel}</span>
                            <div className="flex shrink-0 items-center gap-1">
                              {hasChroma && (
                                <span
                                  title="Đang bật Xóa phông xanh (Chroma Key)"
                                  className="rounded bg-emerald-500/25 px-1 py-0.5 text-[9px] font-semibold text-emerald-300"
                                >
                                  CK
                                </span>
                              )}
                              {(hasTrIn || hasTrOut) && (
                                <span
                                  title="Có hiệu ứng chuyển cảnh"
                                  className="rounded bg-indigo-400/25 px-1 py-0.5 text-[9px] font-semibold text-indigo-200"
                                >
                                  FX
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Tay nắm Trim mép phải */}
                          {!track.locked && (
                            <div
                              role="slider"
                              aria-label={`Cắt cuối clip ${displayLabel}`}
                              aria-valuemin={effectiveStart}
                              aria-valuemax={timelineEndMs}
                              aria-valuenow={effectiveStart + effectiveDuration}
                              title="Kéo để cắt / giãn cuối clip (Trim End)"
                              onPointerDown={(e) =>
                                handleTrimPointerDown(e, track, clip, "right")
                              }
                              onPointerMove={(e) =>
                                handleTrimPointerMove(e, track, clip.id)
                              }
                              onPointerUp={finishClipTrim}
                              onPointerCancel={finishClipTrim}
                              onClick={(e) => e.stopPropagation()}
                              className={`absolute top-0 right-0 bottom-0 z-10 flex w-2.5 cursor-ew-resize items-center justify-center touch-none transition-colors ${
                                isSelected
                                  ? "bg-white/20 hover:bg-white/40"
                                  : "bg-transparent group-hover/clip:bg-white/15 hover:bg-white/35"
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className="h-4 w-[2px] rounded-full bg-white/70 opacity-0 transition-opacity group-hover/clip:opacity-100"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Đường gióng khi snap (< 8px) */}
              {snapGuideX !== null && (
                <div
                  aria-hidden="true"
                  style={{ left: `${snapGuideX}px` }}
                  className="pointer-events-none absolute -top-1 bottom-0 z-20 w-px bg-sky-400/80"
                />
              )}
            </div>

            {/* Thanh Playhead màu đỏ */}
            <div
              role="presentation"
              onPointerDown={handleScrubPointerDown}
              onPointerMove={handleScrubPointerMove}
              onPointerUp={handleScrubPointerUp}
              onPointerCancel={handleScrubPointerUp}
              onClick={(e) => e.stopPropagation()}
              style={{ left: `${playheadX}px` }}
              title={`Playhead: ${formatTimecode(currentTime)} (kéo để tua)`}
              className="group absolute top-3 -bottom-1 z-30 -ml-2 flex w-4 cursor-ew-resize justify-center touch-none"
            >
              <span
                aria-hidden="true"
                className={`absolute top-0 h-2.5 w-2.5 rounded-full bg-red-500 shadow-xs transition-opacity ${
                  isScrubbing
                    ? "scale-110 opacity-100"
                    : "opacity-0 group-hover:opacity-100"
                }`}
              />
              <span
                aria-hidden="true"
                className="h-full w-[1.5px] bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.5)]"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
