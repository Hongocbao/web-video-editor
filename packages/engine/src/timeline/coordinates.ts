import type { Clip, ProjectJSON } from "@video-editor/schema";
import { hasClipOverlap } from "./operations";

export const DEFAULT_SNAP_THRESHOLD_PX = 8;

/**
 * Đổi thời gian (ms) sang tọa độ pixel trên timeline dựa trên pxPerMs.
 * Nguồn sự thật duy nhất theo skill timeline-ui.
 */
export function msToPx(ms: number, pxPerMs: number): number {
  return ms * pxPerMs;
}

/**
 * Đổi tọa độ pixel trên timeline sang thời gian nguyên mili giây (ms).
 * Nguồn sự thật duy nhất theo skill timeline-ui.
 */
export function pxToMs(px: number, pxPerMs: number): number {
  if (pxPerMs <= 0) {
    return 0;
  }
  return Math.round(px / pxPerMs);
}

/** Định dạng số nguyên ms sang chuỗi MM:SS (vd: 12000 -> "00:12", 90000 -> "01:30"). */
export function formatTimecode(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** Định dạng nhãn ngắn cho thước đo thời gian (vd: 0s, 30s, 60s, 90s hoặc 1m30s). */
export function formatRulerLabel(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${seconds}s`;
}

/** Chọn khoảng bước tick hợp lý trên thước thời gian sao cho mỗi mốc cách nhau dễ đọc (~80-160px). */
export function getRulerStepMs(pxPerMs: number, minSpacingPx = 110): number {
  const candidatesMs = [
    1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000,
  ];
  for (const step of candidatesMs) {
    if (msToPx(step, pxPerMs) >= minSpacingPx) {
      return step;
    }
  }
  return candidatesMs[candidatesMs.length - 1];
}

/**
 * Thu thập các mốc thời gian có thể hút (snap) tới:
 * mốc 0, vị trí playhead hiện tại, và mép đầu/cuối mọi clip khác trong project.
 */
export function collectSnapTargets(
  project: ProjectJSON,
  playheadMs: number,
  excludeClipId?: string,
): number[] {
  const targets = new Set<number>([0, Math.max(0, Math.round(playheadMs))]);
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (excludeClipId !== undefined && clip.id === excludeClipId) {
        continue;
      }
      targets.add(clip.startTime);
      targets.add(clip.startTime + clip.duration);
    }
  }
  return Array.from(targets);
}

export interface SnapResult {
  snappedStartMs: number;
  guideMs: number | null;
}

/**
 * Hút mép đầu hoặc mép cuối clip vào mốc gần nhất nếu khoảng cách < thresholdPx (mặc định 8px).
 */
export function findSnapPosition(
  candidateStartMs: number,
  clipDurationMs: number,
  snapTargetsMs: readonly number[],
  pxPerMs: number,
  thresholdPx = DEFAULT_SNAP_THRESHOLD_PX,
): SnapResult {
  const clampedStart = Math.max(0, Math.round(candidateStartMs));
  const candidateEnd = clampedStart + clipDurationMs;

  let bestDistancePx = thresholdPx;
  let bestStartMs = clampedStart;
  let bestGuideMs: number | null = null;

  for (const targetMs of snapTargetsMs) {
    // Kiểm tra hút mép đầu clip
    const startDeltaPx = Math.abs(msToPx(clampedStart - targetMs, pxPerMs));
    if (startDeltaPx < bestDistancePx) {
      bestDistancePx = startDeltaPx;
      bestStartMs = Math.max(0, targetMs);
      bestGuideMs = targetMs;
    }

    // Kiểm tra hút mép cuối clip
    const endDeltaPx = Math.abs(msToPx(candidateEnd - targetMs, pxPerMs));
    const alignedStart = targetMs - clipDurationMs;
    if (alignedStart >= 0 && endDeltaPx < bestDistancePx) {
      bestDistancePx = endDeltaPx;
      bestStartMs = alignedStart;
      bestGuideMs = targetMs;
    }
  }

  return {
    snappedStartMs: bestStartMs,
    guideMs: bestGuideMs,
  };
}

/**
 * Đảm bảo vị trí kéo thả mới không chồng lấn clip khác trên cùng track.
 * Nếu chạm clip lân cận, ép sát mép hợp lệ gần nhất; nếu không có chỗ trống thì giữ fallbackStartMs.
 */
export function resolveNonOverlappingStartTime(
  clips: readonly Clip[],
  clipId: string,
  desiredStartMs: number,
  clipDurationMs: number,
  fallbackStartMs: number,
): number {
  const candidate = Math.max(0, Math.round(desiredStartMs));
  if (
    !hasClipOverlap(
      clips,
      { startTime: candidate, duration: clipDurationMs },
      clipId,
    )
  ) {
    return candidate;
  }

  const candidateEnd = candidate + clipDurationMs;
  const overlapping = clips.filter((other) => {
    if (other.id === clipId) return false;
    const otherEnd = other.startTime + other.duration;
    return candidate < otherEnd && candidateEnd > other.startTime;
  });

  const validFlushPositions: number[] = [];
  for (const neighbor of overlapping) {
    const flushLeft = neighbor.startTime - clipDurationMs;
    if (
      flushLeft >= 0 &&
      !hasClipOverlap(
        clips,
        { startTime: flushLeft, duration: clipDurationMs },
        clipId,
      )
    ) {
      validFlushPositions.push(flushLeft);
    }

    const flushRight = neighbor.startTime + neighbor.duration;
    if (
      !hasClipOverlap(
        clips,
        { startTime: flushRight, duration: clipDurationMs },
        clipId,
      )
    ) {
      validFlushPositions.push(flushRight);
    }
  }

  if (validFlushPositions.length === 0) {
    return fallbackStartMs;
  }

  let closest = validFlushPositions[0];
  let minDistance = Math.abs(closest - candidate);
  for (let i = 1; i < validFlushPositions.length; i += 1) {
    const pos = validFlushPositions[i];
    const dist = Math.abs(pos - candidate);
    if (dist < minDistance) {
      minDistance = dist;
      closest = pos;
    }
  }
  return closest;
}
