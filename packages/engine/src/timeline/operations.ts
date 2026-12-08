import {
  ASPECT_RATIO_DIMENSIONS,
  ChromaKeyConfigSchema,
  ProjectJSONSchema,
  type AspectRatio,
  type Asset,
  type ChromaKeyConfig,
  type Clip,
  type ClipTransition,
  type ProjectJSON,
  type TextStyle,
  type Track,
  type TrackType,
} from "@video-editor/schema";

export type BasicFilterType = "brightness" | "contrast" | "saturation";

export interface ClipFilterValues {
  brightness: number;
  contrast: number;
  saturation: number;
}

export interface ClipLocation {
  track: Track;
  trackIndex: number;
  clip: Clip;
  clipIndex: number;
}

export interface TrimClipParams {
  startTime?: number;
  duration?: number;
  trimStart?: number;
  trimEnd?: number;
}

export function hasClipOverlap(
  clips: readonly Clip[],
  candidate: Pick<Clip, "startTime" | "duration">,
  ignoreClipId?: string,
): boolean {
  const candidateStart = candidate.startTime;
  const candidateEnd = candidate.startTime + candidate.duration;

  return clips.some((existing) => {
    if (ignoreClipId !== undefined && existing.id === ignoreClipId) {
      return false;
    }
    const existingStart = existing.startTime;
    const existingEnd = existing.startTime + existing.duration;
    return candidateStart < existingEnd && candidateEnd > existingStart;
  });
}

export function getProjectDuration(project: ProjectJSON): number {
  let maxEnd = 0;
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      const end = clip.startTime + clip.duration;
      if (end > maxEnd) {
        maxEnd = end;
      }
    }
  }
  return maxEnd;
}

export function findClipLocation(
  project: ProjectJSON,
  clipId: string,
): ClipLocation | null {
  for (let trackIndex = 0; trackIndex < project.tracks.length; trackIndex += 1) {
    const track = project.tracks[trackIndex];
    const clipIndex = track.clips.findIndex((c) => c.id === clipId);
    if (clipIndex !== -1) {
      return {
        track,
        trackIndex,
        clip: track.clips[clipIndex],
        clipIndex,
      };
    }
  }
  return null;
}

function collectClipIds(project: ProjectJSON): Set<string> {
  const ids = new Set<string>();
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      ids.add(clip.id);
    }
  }
  return ids;
}

function sortClipsByStartTime(clips: readonly Clip[]): Clip[] {
  return [...clips].sort((a, b) => a.startTime - b.startTime);
}

export function setProjectName(project: ProjectJSON, name: string): ProjectJSON {
  const trimmed = name.trim();
  if (!trimmed || trimmed === project.name) {
    return project;
  }
  return {
    ...project,
    name: trimmed,
  };
}

export function setProjectAspectRatio(
  project: ProjectJSON,
  aspectRatio: AspectRatio,
): ProjectJSON {
  const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  if (
    project.aspectRatio === aspectRatio &&
    project.settings.width === dims.width &&
    project.settings.height === dims.height
  ) {
    return project;
  }
  return {
    ...project,
    aspectRatio,
    settings: {
      ...project.settings,
      width: dims.width,
      height: dims.height,
    },
  };
}

export function findActiveClipsAtTime(
  project: ProjectJSON,
  timeMs: number,
  trackType?: TrackType,
): Array<{ track: Track; clip: Clip }> {
  const t = Math.max(0, Math.round(timeMs));
  const active: Array<{ track: Track; clip: Clip }> = [];
  for (const track of project.tracks) {
    if (trackType !== undefined && track.type !== trackType) {
      continue;
    }
    if (track.muted) {
      continue;
    }
    const clip = track.clips.find(
      (c) => t >= c.startTime && t < c.startTime + c.duration,
    );
    if (clip) {
      active.push({ track, clip });
    }
  }
  return active;
}

/**
 * Xác định clip hợp lệ có thể cắt tại vị trí splitTimeMs:
 * - Nếu người dùng đang chọn một clip: chỉ cắt clip đó (khi track không bị khóa và playhead nằm giữa clip).
 * - Nếu chưa chọn clip nào: tự chọn clip đầu tiên (ưu tiên video -> text -> audio) không bị khóa nằm dưới playhead.
 */
export function findSplittableClipId(
  project: ProjectJSON,
  selectedClipId: string | null,
  splitTimeMs: number,
): string | null {
  const splitAt = Math.round(splitTimeMs);
  const canSplitClip = (clip: Clip, locked: boolean) =>
    !locked && splitAt > clip.startTime && splitAt < clip.startTime + clip.duration;

  if (selectedClipId !== null) {
    const loc = findClipLocation(project, selectedClipId);
    if (loc && canSplitClip(loc.clip, loc.track.locked)) {
      return loc.clip.id;
    }
    return null;
  }

  const priorityOrder: TrackType[] = ["video", "text", "audio"];
  for (const type of priorityOrder) {
    for (const track of project.tracks) {
      if (track.type !== type || track.locked) continue;
      const hit = track.clips.find((clip) => canSplitClip(clip, track.locked));
      if (hit) {
        return hit.id;
      }
    }
  }
  return null;
}

export function addClip(
  project: ProjectJSON,
  trackId: string,
  clip: Clip,
): ProjectJSON {
  const trackIndex = project.tracks.findIndex((t) => t.id === trackId);
  if (trackIndex === -1) {
    throw new Error(`Không tìm thấy track "${trackId}"`);
  }

  const targetTrack = project.tracks[trackIndex];
  if (targetTrack.locked) {
    return project;
  }

  if (collectClipIds(project).has(clip.id)) {
    throw new Error(`Clip id "${clip.id}" đã tồn tại trong project`);
  }

  if (hasClipOverlap(targetTrack.clips, clip)) {
    throw new Error(
      `Clip "${clip.id}" bị chồng lấn với clip khác trên track "${trackId}"`,
    );
  }

  const nextTracks = project.tracks.map((track, idx) =>
    idx === trackIndex
      ? {
          ...track,
          clips: sortClipsByStartTime([...track.clips, clip]),
        }
      : track,
  );

  return ProjectJSONSchema.parse({
    ...project,
    tracks: nextTracks,
  });
}

export function updateClip(
  project: ProjectJSON,
  clipId: string,
  patch: Partial<Omit<Clip, "id">>,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked) {
    return project;
  }

  const updatedClip: Clip = {
    ...location.clip,
    ...patch,
    startTime:
      patch.startTime !== undefined
        ? Math.max(0, Math.round(patch.startTime))
        : location.clip.startTime,
    duration:
      patch.duration !== undefined
        ? Math.max(1, Math.round(patch.duration))
        : location.clip.duration,
    trimStart:
      patch.trimStart !== undefined
        ? Math.max(0, Math.round(patch.trimStart))
        : location.clip.trimStart,
    trimEnd:
      patch.trimEnd !== undefined
        ? Math.max(0, Math.round(patch.trimEnd))
        : location.clip.trimEnd,
  };

  if (hasClipOverlap(location.track.clips, updatedClip, clipId)) {
    throw new Error(
      `Không thể cập nhật clip "${clipId}" vì sẽ chồng lấn với clip khác trên cùng track`,
    );
  }

  const nextTracks = project.tracks.map((track, idx) => {
    if (idx !== location.trackIndex) {
      return track;
    }
    const nextClips = track.clips.map((c) => (c.id === clipId ? updatedClip : c));
    return {
      ...track,
      clips: sortClipsByStartTime(nextClips),
    };
  });

  return ProjectJSONSchema.parse({
    ...project,
    tracks: nextTracks,
  });
}

export function moveClip(
  project: ProjectJSON,
  clipId: string,
  targetTrackId: string,
  newStartTime: number,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked) {
    return project;
  }

  const targetTrackIndex = project.tracks.findIndex((t) => t.id === targetTrackId);
  if (targetTrackIndex === -1) {
    throw new Error(`Không tìm thấy track đích "${targetTrackId}"`);
  }

  const targetTrack = project.tracks[targetTrackIndex];
  if (targetTrack.locked) {
    return project;
  }

  if (targetTrack.type !== location.track.type) {
    throw new Error(
      `Không thể chuyển clip từ track "${location.track.type}" sang track "${targetTrack.type}"`,
    );
  }

  const clampedStart = Math.max(0, Math.round(newStartTime));
  if (
    targetTrackIndex === location.trackIndex &&
    clampedStart === location.clip.startTime
  ) {
    return project;
  }

  const movedClip: Clip = {
    ...location.clip,
    startTime: clampedStart,
  };

  if (hasClipOverlap(targetTrack.clips, movedClip, clipId)) {
    throw new Error(
      `Không thể di chuyển clip "${clipId}" tới ${clampedStart}ms vì bị chồng lấn`,
    );
  }

  const nextTracks = project.tracks.map((track, idx) => {
    if (idx === location.trackIndex && idx === targetTrackIndex) {
      return {
        ...track,
        clips: sortClipsByStartTime(
          track.clips.map((c) => (c.id === clipId ? movedClip : c)),
        ),
      };
    }
    if (idx === location.trackIndex) {
      return {
        ...track,
        clips: track.clips.filter((c) => c.id !== clipId),
      };
    }
    if (idx === targetTrackIndex) {
      return {
        ...track,
        clips: sortClipsByStartTime([...track.clips, movedClip]),
      };
    }
    return track;
  });

  return ProjectJSONSchema.parse({
    ...project,
    tracks: nextTracks,
  });
}

export function trimClip(
  project: ProjectJSON,
  clipId: string,
  params: TrimClipParams,
): ProjectJSON {
  return updateClip(project, clipId, params);
}

export function splitClip(
  project: ProjectJSON,
  clipId: string,
  splitTimeMs: number,
  newClipId?: string,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked) {
    return project;
  }

  const splitAt = Math.round(splitTimeMs);
  const { clip, track } = location;
  const clipEnd = clip.startTime + clip.duration;

  if (splitAt <= clip.startTime || splitAt >= clipEnd) {
    return project;
  }

  const leftDuration = splitAt - clip.startTime;
  const rightDuration = clipEnd - splitAt;
  const sourceSplitOffset = Math.round(leftDuration * clip.speed);
  const splitSourcePoint = Math.min(
    clip.trimEnd,
    clip.trimStart + sourceSplitOffset,
  );

  const existingIds = collectClipIds(project);
  let generatedId = newClipId ?? `${clip.id}_split_${splitAt}`;
  let suffix = 1;
  while (existingIds.has(generatedId)) {
    generatedId = `${clip.id}_split_${splitAt}_${suffix}`;
    suffix += 1;
  }

  const leftClip: Clip = {
    ...clip,
    duration: leftDuration,
    trimEnd:
      track.type === "text"
        ? clip.trimStart + leftDuration
        : Math.max(clip.trimStart + 1, splitSourcePoint),
  };

  const rightClip: Clip = {
    ...clip,
    id: generatedId,
    startTime: splitAt,
    duration: rightDuration,
    trimStart:
      track.type === "text"
        ? clip.trimStart + leftDuration
        : Math.min(clip.trimEnd - 1, splitSourcePoint),
    trimEnd:
      track.type === "text"
        ? clip.trimStart + leftDuration + rightDuration
        : clip.trimEnd,
  };

  const nextTracks = project.tracks.map((t, idx) => {
    if (idx !== location.trackIndex) {
      return t;
    }
    const nextClips = [
      ...t.clips.slice(0, location.clipIndex),
      leftClip,
      rightClip,
      ...t.clips.slice(location.clipIndex + 1),
    ];
    return {
      ...t,
      clips: sortClipsByStartTime(nextClips),
    };
  });

  return ProjectJSONSchema.parse({
    ...project,
    tracks: nextTracks,
  });
}

export function deleteClip(project: ProjectJSON, clipId: string): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked) {
    return project;
  }

  const nextTracks = project.tracks.map((track, idx) =>
    idx === location.trackIndex
      ? {
          ...track,
          clips: track.clips.filter((c) => c.id !== clipId),
        }
      : track,
  );

  return {
    ...project,
    tracks: nextTracks,
  };
}

export function setClipVolume(
  project: ProjectJSON,
  clipId: string,
  volume: number,
): ProjectJSON {
  const clamped = Math.min(1, Math.max(0, volume));
  const location = findClipLocation(project, clipId);
  if (!location || location.clip.volume === clamped) {
    return project;
  }
  return updateClip(project, clipId, { volume: clamped });
}

export function setClipSpeed(
  project: ProjectJSON,
  clipId: string,
  speed: number,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked) {
    return project;
  }
  if (speed <= 0 || speed > 16 || speed === location.clip.speed) {
    return project;
  }

  const sourceSpan = location.clip.trimEnd - location.clip.trimStart;
  const nextDuration = Math.max(1, Math.floor(sourceSpan / speed));

  return updateClip(project, clipId, {
    speed,
    duration: nextDuration,
  });
}

export function setTrackMuted(
  project: ProjectJSON,
  trackId: string,
  muted: boolean,
): ProjectJSON {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track || track.muted === muted) {
    return project;
  }
  return {
    ...project,
    tracks: project.tracks.map((t) =>
      t.id === trackId ? { ...t, muted } : t,
    ),
  };
}

export function setTrackLocked(
  project: ProjectJSON,
  trackId: string,
  locked: boolean,
): ProjectJSON {
  const track = project.tracks.find((t) => t.id === trackId);
  if (!track || track.locked === locked) {
    return project;
  }
  return {
    ...project,
    tracks: project.tracks.map((t) =>
      t.id === trackId ? { ...t, locked } : t,
    ),
  };
}

export function addAsset(project: ProjectJSON, asset: Asset): ProjectJSON {
  if (project.assets.some((a) => a.id === asset.id)) {
    return project;
  }
  return ProjectJSONSchema.parse({
    ...project,
    assets: [...project.assets, asset],
  });
}

/**
 * Tìm vị trí startTime hợp lệ không chồng lấn gần desiredStartMs nhất trên một track.
 * Nếu vị trí mong muốn bị vướng, đặt nối tiếp ngay sau clip cuối cùng trên track.
 */
export function findNextAvailableStartTime(
  track: Track,
  desiredStartMs: number,
  durationMs: number,
): number {
  const candidate = Math.max(0, Math.round(desiredStartMs));
  const duration = Math.max(1, Math.round(durationMs));

  if (!hasClipOverlap(track.clips, { startTime: candidate, duration })) {
    return candidate;
  }

  let trackEnd = 0;
  for (const clip of track.clips) {
    const end = clip.startTime + clip.duration;
    if (end > trackEnd) {
      trackEnd = end;
    }
  }
  return trackEnd;
}

export function getClipFilterValues(clip: Clip): ClipFilterValues {
  const values: ClipFilterValues = {
    brightness: 1,
    contrast: 1,
    saturation: 1,
  };

  for (const effect of clip.effects) {
    if (
      effect.type === "brightness" ||
      effect.type === "contrast" ||
      effect.type === "saturation"
    ) {
      const raw = effect.params?.value;
      if (typeof raw === "number" && Number.isFinite(raw)) {
        values[effect.type] = raw;
      }
    }
  }

  return values;
}

export function setClipFilter(
  project: ProjectJSON,
  clipId: string,
  filterType: BasicFilterType,
  value: number,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked) {
    return project;
  }

  const clamped = Math.round(Math.min(2, Math.max(0, value)) * 100) / 100;
  const remaining = location.clip.effects.filter((e) => e.type !== filterType);
  const nextEffects =
    Math.abs(clamped - 1) < 0.005
      ? remaining
      : [...remaining, { type: filterType, params: { value: clamped } }];

  return updateClip(project, clipId, { effects: nextEffects });
}

export function resetClipFilters(
  project: ProjectJSON,
  clipId: string,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked) {
    return project;
  }

  const nextEffects = location.clip.effects.filter(
    (e) =>
      e.type !== "brightness" &&
      e.type !== "contrast" &&
      e.type !== "saturation",
  );
  if (nextEffects.length === location.clip.effects.length) {
    return project;
  }

  return updateClip(project, clipId, { effects: nextEffects });
}

export function setClipTextStyle(
  project: ProjectJSON,
  clipId: string,
  stylePatch: Partial<TextStyle>,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked || location.track.type !== "text") {
    return project;
  }

  const currentStyle: TextStyle = location.clip.textStyle ?? {
    font: "Inter",
    sizePx: 48,
    color: "#ffffff",
    align: "center",
  };

  return updateClip(project, clipId, {
    textStyle: {
      ...currentStyle,
      ...stylePatch,
    },
  });
}

export const DEFAULT_CHROMA_KEY: ChromaKeyConfig = {
  enabled: false,
  color: "#00ff00",
  similarity: 0.28,
  smoothness: 0.12,
};

export function getClipChromaKey(clip: Clip): ChromaKeyConfig {
  const effect = clip.effects.find((e) => e.type === "chromaKey");
  if (!effect) {
    return { ...DEFAULT_CHROMA_KEY };
  }
  const parsed = ChromaKeyConfigSchema.safeParse(effect.params);
  if (parsed.success) {
    return parsed.data;
  }
  return { ...DEFAULT_CHROMA_KEY };
}

export function setClipChromaKey(
  project: ProjectJSON,
  clipId: string,
  patch: Partial<ChromaKeyConfig>,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked || location.track.type !== "video") {
    return project;
  }

  const current = getClipChromaKey(location.clip);
  const next = ChromaKeyConfigSchema.parse({
    ...current,
    ...patch,
  });

  const remaining = location.clip.effects.filter((e) => e.type !== "chromaKey");
  const nextEffects = [
    ...remaining,
    {
      type: "chromaKey" as const,
      params: { ...next },
    },
  ];

  return updateClip(project, clipId, { effects: nextEffects });
}

export function setClipTransition(
  project: ProjectJSON,
  clipId: string,
  edge: "in" | "out",
  transition: ClipTransition,
): ProjectJSON {
  const location = findClipLocation(project, clipId);
  if (!location || location.track.locked) {
    return project;
  }

  const safeDuration = Math.max(
    0,
    Math.min(
      5000,
      Math.min(Math.round(transition.durationMs), location.clip.duration),
    ),
  );

  const normalized: ClipTransition =
    transition.type === "none"
      ? { type: "none", durationMs: 0 }
      : { type: transition.type, durationMs: Math.max(100, safeDuration) };

  return updateClip(
    project,
    clipId,
    edge === "in"
      ? { transitionIn: normalized }
      : { transitionOut: normalized },
  );
}
