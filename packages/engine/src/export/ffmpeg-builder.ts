import type { AspectRatio, AssetType, Clip, ProjectJSON } from "@video-editor/schema";
import {
  getClipChromaKey,
  getClipFilterValues,
  getProjectDuration,
} from "../timeline/operations";

export type ExportResolution = "720p" | "1080p" | "4k";

export const MAX_BROWSER_EXPORT_DURATION_MS = 180_000; // 3 phút

export interface ExportOptions {
  resolution: ExportResolution;
  fps?: number;
  crf?: number;
  outputFileName?: string;
}

export interface ExportDimensions {
  width: number;
  height: number;
}

export type ExportWarningCode =
  | "DURATION_OVER_3_MIN"
  | "MOCK_CLIPS_DETECTED"
  | "NO_CROSS_ORIGIN_ISOLATION";

export interface ExportWarning {
  code: ExportWarningCode;
  message: string;
}

export interface ExportAnalysis {
  totalDurationMs: number;
  overThreeMinutes: boolean;
  mockClipCount: number;
  realClipCount: number;
  textClipCount: number;
  warnings: ExportWarning[];
}

export interface FFmpegMediaFileSpec {
  virtualName: string;
  src: string;
  kind: AssetType;
}

export interface FFmpegTextOverlaySpec {
  virtualName: string;
  clip: Clip;
}

export interface FFmpegExportPlan {
  args: string[];
  mediaFiles: FFmpegMediaFileSpec[];
  textOverlayFiles: FFmpegTextOverlaySpec[];
  outputFileName: string;
  totalDurationMs: number;
  width: number;
  height: number;
  fps: number;
  usedSyntheticFallback: boolean;
}

export interface MediaSourceCapabilities {
  /** Trả về true nếu src có dữ liệu thật có thể nạp vào FFmpeg FS */
  hasRealSource: (src: string) => boolean;
  /** Trả về true nếu file video có stream âm thanh (mặc định true với audio, false nếu đã probe không có audio) */
  hasAudioStream?: (src: string) => boolean;
}

export function getExportDimensions(
  aspectRatio: AspectRatio,
  resolution: ExportResolution,
): ExportDimensions {
  if (resolution === "720p") {
    if (aspectRatio === "9:16") return { width: 720, height: 1280 };
    if (aspectRatio === "1:1") return { width: 720, height: 720 };
    return { width: 1280, height: 720 };
  }

  if (resolution === "4k") {
    if (aspectRatio === "9:16") return { width: 2160, height: 3840 };
    if (aspectRatio === "1:1") return { width: 2160, height: 2160 };
    return { width: 3840, height: 2160 };
  }

  if (aspectRatio === "9:16") return { width: 1080, height: 1920 };
  if (aspectRatio === "1:1") return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}

/**
 * Xây chuỗi filter `atempo` hợp lệ cho FFmpeg (mỗi bộ lọc `atempo` nằm trong [0.5, 2.0]).
 */
export function buildAtempoFilters(speed: number): string[] {
  if (!Number.isFinite(speed) || speed <= 0 || Math.abs(speed - 1) < 0.005) {
    return [];
  }

  const filters: string[] = [];
  let remaining = speed;

  while (remaining > 2.0) {
    filters.push("atempo=2.0000");
    remaining /= 2.0;
  }

  while (remaining < 0.5) {
    filters.push("atempo=0.5000");
    remaining /= 0.5;
  }

  if (Math.abs(remaining - 1) >= 0.005) {
    filters.push(`atempo=${remaining.toFixed(4)}`);
  }

  return filters;
}

export function analyzeProjectForExport(
  project: ProjectJSON,
  hasRealSource: (src: string) => boolean,
  isCrossOriginIsolated = true,
): ExportAnalysis {
  const totalDurationMs = getProjectDuration(project);
  const overThreeMinutes = totalDurationMs > MAX_BROWSER_EXPORT_DURATION_MS;

  let mockClipCount = 0;
  let realClipCount = 0;
  let textClipCount = 0;

  for (const track of project.tracks) {
    if (track.muted) continue;
    for (const clip of track.clips) {
      if (track.type === "text") {
        if (clip.textContent?.trim()) {
          textClipCount += 1;
        }
      } else if (clip.src && hasRealSource(clip.src)) {
        realClipCount += 1;
      } else {
        mockClipCount += 1;
      }
    }
  }

  const warnings: ExportWarning[] = [];

  if (overThreeMinutes) {
    warnings.push({
      code: "DURATION_OVER_3_MIN",
      message:
        "Video dài hơn 3 phút có thể mất nhiều thời gian hoặc vượt giới hạn RAM của FFmpeg.wasm trên trình duyệt (Phase 2 sẽ chuyển sang hàng đợi render trên server).",
    });
  }

  if (mockClipCount > 0) {
    warnings.push({
      code: "MOCK_CLIPS_DETECTED",
      message: `Có ${mockClipCount} clip mẫu chưa gắn file nguồn cục bộ — hệ thống sẽ dựng khung nền màu mẫu khi xuất. Hãy import file thật trong Thư viện / Âm thanh để xuất video hoàn chỉnh.`,
    });
  }

  if (!isCrossOriginIsolated) {
    warnings.push({
      code: "NO_CROSS_ORIGIN_ISOLATION",
      message:
        "Trình duyệt chưa bật Cross-Origin Isolation (SharedArrayBuffer). FFmpeg.wasm sẽ chạy ở chế độ đơn luồng (chậm hơn đa luồng).",
    });
  }

  return {
    totalDurationMs,
    overThreeMinutes,
    mockClipCount,
    realClipCount,
    textClipCount,
    warnings,
  };
}

function formatSec(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(3);
}

function sanitizeExtension(src: string, fallbackKind: AssetType): string {
  const clean = src.split("?")[0].split("#")[0];
  const match = clean.match(/\.([a-zA-Z0-9]{2,5})$/);
  if (match) {
    return `.${match[1].toLowerCase()}`;
  }
  if (fallbackKind === "audio") return ".mp3";
  if (fallbackKind === "image") return ".png";
  return ".mp4";
}

function resolveClipAssetKind(
  project: ProjectJSON,
  clip: Clip,
  trackType: "video" | "audio",
): AssetType {
  if (trackType === "audio") return "audio";
  if (clip.assetId) {
    const asset = project.assets.find((a) => a.id === clip.assetId);
    if (asset?.type === "image") return "image";
  }
  return "video";
}

function buildEqFilterSegment(clip: Clip): string {
  const { brightness, contrast, saturation } = getClipFilterValues(clip);
  const changed =
    Math.abs(brightness - 1) > 0.005 ||
    Math.abs(contrast - 1) > 0.005 ||
    Math.abs(saturation - 1) > 0.005;

  if (!changed) return "";

  const b = Math.max(-1, Math.min(1, brightness - 1)).toFixed(3);
  const c = Math.max(0, Math.min(2, contrast)).toFixed(3);
  const s = Math.max(0, Math.min(3, saturation)).toFixed(3);
  return `,eq=brightness=${b}:contrast=${c}:saturation=${s}`;
}

function buildOpacityFilterSegment(clip: Clip): string {
  const opacity = clip.transform?.opacity ?? 1;
  if (opacity >= 0.995) return "";
  return `,format=rgba,colorchannelmixer=aa=${Math.max(0, opacity).toFixed(3)}`;
}

function buildChromaKeyFilterSegment(clip: Clip): string {
  const chroma = getClipChromaKey(clip);
  if (!chroma.enabled) return "";
  const hex = chroma.color.replace("#", "").toLowerCase();
  return `,format=rgba,chromakey=color=0x${hex}:similarity=${chroma.similarity.toFixed(3)}:blend=${chroma.smoothness.toFixed(3)}`;
}

function buildTransitionFilters(clip: Clip): {
  fadeSegment: string;
  overlayXExpr: string;
} {
  const startSec = clip.startTime / 1000;
  const durSec = clip.duration / 1000;
  const endSec = startSec + durSec;

  const fadeParts: string[] = [];
  let needsRgba = false;

  const trIn = clip.transitionIn;
  const inDurSec =
    trIn && trIn.type !== "none" && trIn.durationMs > 0
      ? Math.min(durSec / 2, trIn.durationMs / 1000)
      : 0;

  const trOut = clip.transitionOut;
  const outDurSec =
    trOut && trOut.type !== "none" && trOut.durationMs > 0
      ? Math.min(durSec / 2, trOut.durationMs / 1000)
      : 0;

  if (trIn && (trIn.type === "fade" || trIn.type === "zoomIn") && inDurSec > 0) {
    needsRgba = true;
    fadeParts.push(`fade=t=in:st=0:d=${inDurSec.toFixed(3)}:alpha=1`);
  }

  if (trOut && (trOut.type === "fade" || trOut.type === "zoomIn") && outDurSec > 0) {
    needsRgba = true;
    const outStart = Math.max(0, durSec - outDurSec);
    fadeParts.push(
      `fade=t=out:st=${outStart.toFixed(3)}:d=${outDurSec.toFixed(3)}:alpha=1`,
    );
  }

  // Biểu thức dịch chuyển X mượt cho hiệu ứng slideLeft
  const hasSlideIn = trIn?.type === "slideLeft" && inDurSec > 0;
  const hasSlideOut = trOut?.type === "slideLeft" && outDurSec > 0;
  let overlayXExpr = "0";
  if (hasSlideIn && hasSlideOut) {
    const inEnd = (startSec + inDurSec).toFixed(3);
    const outStart = (endSec - outDurSec).toFixed(3);
    overlayXExpr = `'if(lt(t,${inEnd}),W*(1-(t-${startSec.toFixed(3)})/${inDurSec.toFixed(3)}),if(gt(t,${outStart}),-W*((t-${outStart})/${outDurSec.toFixed(3)}),0))'`;
  } else if (hasSlideIn) {
    const inEnd = (startSec + inDurSec).toFixed(3);
    overlayXExpr = `'if(lt(t,${inEnd}),W*(1-(t-${startSec.toFixed(3)})/${inDurSec.toFixed(3)}),0)'`;
  } else if (hasSlideOut) {
    const outStart = (endSec - outDurSec).toFixed(3);
    overlayXExpr = `'if(gt(t,${outStart}),-W*((t-${outStart})/${outDurSec.toFixed(3)}),0)'`;
  }

  const fadeSegment =
    fadeParts.length > 0
      ? `${needsRgba ? ",format=rgba" : ""},${fadeParts.join(",")}`
      : "";

  return { fadeSegment, overlayXExpr };
}

/**
 * Chuyển đổi ProjectJSON thành kế hoạch & mảng tham số CLI cho FFmpeg.wasm:
 * - Cắt ghép theo trimStart / trimEnd
 * - Chỉnh tốc độ (setpts + atempo)
 * - Scale / pad khớp đúng aspectRatio & độ phân giải (720p / 1080p)
 * - Áp dụng bộ lọc eq (brightness / contrast / saturation) & opacity
 * - Trộn âm thanh (volume + adelay + amix) từ cả video clip và track Nhạc nền
 * - Ghép lớp chữ / phụ đề PNG overlay theo khoảng thời gian [startTime, startTime + duration]
 */
export function buildFFmpegExportPlan(
  project: ProjectJSON,
  options: ExportOptions,
  capabilities: MediaSourceCapabilities,
): FFmpegExportPlan {
  const totalDurationMs = getProjectDuration(project);
  if (totalDurationMs <= 0) {
    throw new Error("Timeline chưa có clip nào để xuất video.");
  }

  const { width, height } = getExportDimensions(
    project.aspectRatio,
    options.resolution,
  );
  const fps = options.fps ?? project.settings.fps ?? 30;
  const sampleRate = project.settings.sampleRate ?? 48000;
  const crf = options.crf ?? 23;
  const outputFileName = options.outputFileName ?? "output.mp4";
  const totalSec = formatSec(totalDurationMs);

  const inputArgs: string[] = [];
  const mediaFiles: FFmpegMediaFileSpec[] = [];
  const srcToVirtualName = new Map<string, string>();
  const srcToVideoOrAudioInputIndex = new Map<string, number>();
  const textOverlayFiles: FFmpegTextOverlaySpec[] = [];

  let nextInputIndex = 0;
  let usedSyntheticFallback = false;

  const ensureVirtualFile = (src: string, kind: AssetType): string => {
    const existing = srcToVirtualName.get(src);
    if (existing) return existing;
    const ext = sanitizeExtension(src, kind);
    const virtualName = `in_${mediaFiles.length}${ext}`;
    srcToVirtualName.set(src, virtualName);
    mediaFiles.push({ virtualName, src, kind });
    return virtualName;
  };

  const ensureStreamInputIndex = (src: string, kind: "video" | "audio"): number => {
    const existing = srcToVideoOrAudioInputIndex.get(src);
    if (existing !== undefined) return existing;
    const virtualName = ensureVirtualFile(src, kind);
    const idx = nextInputIndex++;
    inputArgs.push("-i", virtualName);
    srcToVideoOrAudioInputIndex.set(src, idx);
    return idx;
  };

  const filterChains: string[] = [];
  const audioLabels: string[] = [];

  // Nền video đen có thời lượng chính xác bằng tổng timeline
  filterChains.push(
    `color=c=black:s=${width}x${height}:r=${fps}:d=${totalSec}[base_v]`,
  );
  let currentVideoLabel = "base_v";
  let videoStepCount = 0;
  let audioStepCount = 0;

  // Duyệt các track theo đúng thứ tự z-order của ProjectJSON
  for (const track of project.tracks) {
    if (track.muted) continue;

    if (track.type === "video") {
      for (const clip of track.clips) {
        const startSec = formatSec(clip.startTime);
        const endSec = formatSec(clip.startTime + clip.duration);
        const clipDurSec = formatSec(clip.duration);
        const trimStartSec = formatSec(clip.trimStart);
        const trimEndSec = formatSec(clip.trimEnd);
        const kind = resolveClipAssetKind(project, clip, "video");
        const eqFilter = buildEqFilterSegment(clip);
        const alphaFilter = buildOpacityFilterSegment(clip);
        const chromaFilter = buildChromaKeyFilterSegment(clip);
        const { fadeSegment, overlayXExpr } = buildTransitionFilters(clip);
        const clipLabel = `vc_${videoStepCount}`;
        const nextVideoLabel = `v_${videoStepCount}`;
        videoStepCount += 1;

        const hasReal = Boolean(clip.src && capabilities.hasRealSource(clip.src));

        if (hasReal && clip.src) {
          if (kind === "image") {
            const virtualName = ensureVirtualFile(clip.src, "image");
            const imgIdx = nextInputIndex++;
            inputArgs.push("-loop", "1", "-t", clipDurSec, "-i", virtualName);
            filterChains.push(
              `[${imgIdx}:v]fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1${eqFilter}${chromaFilter}${alphaFilter}${fadeSegment},setpts=PTS-STARTPTS+${startSec}/TB[${clipLabel}]`,
            );
          } else {
            const vidIdx = ensureStreamInputIndex(clip.src, "video");
            const speedExpr =
              Math.abs(clip.speed - 1) < 0.005
                ? "PTS-STARTPTS"
                : `(PTS-STARTPTS)/${clip.speed.toFixed(4)}`;
            filterChains.push(
              `[${vidIdx}:v]trim=start=${trimStartSec}:end=${trimEndSec},setpts=${speedExpr},fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1${eqFilter}${chromaFilter}${alphaFilter}${fadeSegment},setpts=PTS+${startSec}/TB[${clipLabel}]`,
            );

            // Trộn âm thanh gốc của video clip nếu clip có stream audio và volume > 0
            const videoHasAudio =
              capabilities.hasAudioStream?.(clip.src) ?? true;
            if (videoHasAudio && clip.volume > 0.001) {
              const atempoFilters = buildAtempoFilters(clip.speed);
              const atempoSuffix =
                atempoFilters.length > 0 ? `,${atempoFilters.join(",")}` : "";
              const aLabel = `ac_${audioStepCount++}`;
              filterChains.push(
                `[${vidIdx}:a]atrim=start=${trimStartSec}:end=${trimEndSec},asetpts=PTS-STARTPTS${atempoSuffix},volume=${clip.volume.toFixed(3)},aformat=sample_rates=${sampleRate}:channel_layouts=stereo,adelay=${clip.startTime}|${clip.startTime}[${aLabel}]`,
              );
              audioLabels.push(aLabel);
            }
          }
        } else {
          usedSyntheticFallback = true;
          filterChains.push(
            `color=c=#252238:s=${width}x${height}:r=${fps}:d=${clipDurSec}${eqFilter}${chromaFilter}${alphaFilter}${fadeSegment},setpts=PTS+${startSec}/TB[${clipLabel}]`,
          );
        }

        filterChains.push(
          `[${currentVideoLabel}][${clipLabel}]overlay=x=${overlayXExpr}:y=0:enable='between(t,${startSec},${endSec})':eof_action=pass[${nextVideoLabel}]`,
        );
        currentVideoLabel = nextVideoLabel;
      }
      continue;
    }

    if (track.type === "audio") {
      for (const clip of track.clips) {
        if (clip.volume <= 0.001) continue;
        const hasReal = Boolean(clip.src && capabilities.hasRealSource(clip.src));
        if (!hasReal || !clip.src) {
          usedSyntheticFallback = true;
          continue;
        }

        const audioIdx = ensureStreamInputIndex(clip.src, "audio");
        const trimStartSec = formatSec(clip.trimStart);
        const trimEndSec = formatSec(clip.trimEnd);
        const atempoFilters = buildAtempoFilters(clip.speed);
        const atempoSuffix =
          atempoFilters.length > 0 ? `,${atempoFilters.join(",")}` : "";
        const aLabel = `ac_${audioStepCount++}`;

        filterChains.push(
          `[${audioIdx}:a]atrim=start=${trimStartSec}:end=${trimEndSec},asetpts=PTS-STARTPTS${atempoSuffix},volume=${clip.volume.toFixed(3)},aformat=sample_rates=${sampleRate}:channel_layouts=stereo,adelay=${clip.startTime}|${clip.startTime}[${aLabel}]`,
        );
        audioLabels.push(aLabel);
      }
      continue;
    }

    if (track.type === "text") {
      for (const clip of track.clips) {
        if (!clip.textContent?.trim()) continue;
        const textVirtualName = `text_${textOverlayFiles.length}.png`;
        textOverlayFiles.push({ virtualName: textVirtualName, clip });

        const textIdx = nextInputIndex++;
        inputArgs.push("-i", textVirtualName);

        const startSec = formatSec(clip.startTime);
        const endSec = formatSec(clip.startTime + clip.duration);
        const nextVideoLabel = `vt_${textOverlayFiles.length - 1}`;

        filterChains.push(
          `[${currentVideoLabel}][${textIdx}:v]overlay=0:0:enable='between(t,${startSec},${endSec})'[${nextVideoLabel}]`,
        );
        currentVideoLabel = nextVideoLabel;
      }
    }
  }

  // Chuẩn hóa pixel format yuv420p cho đầu ra MP4 H.264
  filterChains.push(`[${currentVideoLabel}]format=yuv420p[out_v]`);

  // Trộn toàn bộ track âm thanh vào nền im lặng dài đúng totalSec
  if (audioLabels.length === 0) {
    filterChains.push(
      `anullsrc=r=${sampleRate}:cl=stereo,atrim=0:${totalSec}[out_a]`,
    );
  } else {
    filterChains.push(
      `anullsrc=r=${sampleRate}:cl=stereo,atrim=0:${totalSec}[base_a]`,
    );
    const mixInputs = ["base_a", ...audioLabels].map((l) => `[${l}]`).join("");
    filterChains.push(
      `${mixInputs}amix=inputs=${audioLabels.length + 1}:duration=first:dropout_transition=0:normalize=0[out_a]`,
    );
  }

  const args: string[] = [
    ...inputArgs,
    "-filter_complex",
    filterChains.join(";"),
    "-map",
    "[out_v]",
    "-map",
    "[out_a]",
    "-t",
    totalSec,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    String(crf),
    "-r",
    String(fps),
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    outputFileName,
  ];

  return {
    args,
    mediaFiles,
    textOverlayFiles,
    outputFileName,
    totalDurationMs,
    width,
    height,
    fps,
    usedSyntheticFallback,
  };
}
