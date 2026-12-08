import { z } from "zod";

export const PROJECT_SCHEMA_VERSION = 1 as const;

export const AspectRatioSchema = z.enum(["16:9", "9:16", "1:1"]);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const ASPECT_RATIO_DIMENSIONS: Record<
  AspectRatio,
  { width: number; height: number }
> = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
};

export const TrackTypeSchema = z.enum(["video", "audio", "text"]);
export type TrackType = z.infer<typeof TrackTypeSchema>;

export const AssetTypeSchema = z.enum(["video", "audio", "image"]);
export type AssetType = z.infer<typeof AssetTypeSchema>;

export const EffectTypeSchema = z.enum([
  "brightness",
  "contrast",
  "saturation",
  "blur",
  "fadeIn",
  "fadeOut",
  "chromaKey",
]);
export type EffectType = z.infer<typeof EffectTypeSchema>;

export const TransitionTypeSchema = z.enum([
  "none",
  "fade",
  "slideLeft",
  "zoomIn",
]);
export type TransitionType = z.infer<typeof TransitionTypeSchema>;

export const ClipTransitionSchema = z.object({
  type: TransitionTypeSchema.default("none"),
  /** Thời lượng chuyển cảnh tính bằng số nguyên mili giây (ms) */
  durationMs: z.number().int().min(0).max(5000).default(500),
});
export type ClipTransition = z.infer<typeof ClipTransitionSchema>;

export const ChromaKeyConfigSchema = z.object({
  enabled: z.boolean().default(false),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Màu chromaKey phải là mã hex #RRGGBB")
    .default("#00ff00"),
  similarity: z.number().min(0.01).max(1).default(0.28),
  smoothness: z.number().min(0).max(1).default(0.12),
});
export type ChromaKeyConfig = z.infer<typeof ChromaKeyConfigSchema>;

export const TextAlignSchema = z.enum(["left", "center", "right"]);
export type TextAlign = z.infer<typeof TextAlignSchema>;

export const ProjectSettingsSchema = z.object({
  width: z.number().int().positive().default(1920),
  height: z.number().int().positive().default(1080),
  fps: z.number().int().positive().default(30),
  sampleRate: z.number().int().positive().default(48000),
});
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

export const AssetSchema = z.object({
  id: z.string().min(1, "asset.id không được để trống"),
  type: AssetTypeSchema,
  name: z.string().min(1, "asset.name không được để trống"),
  src: z.string().min(1, "asset.src không được để trống"),
  proxySrc: z.string().min(1).optional(),
  /** Tổng thời lượng của file nguồn tính bằng số nguyên mili giây (ms). Bắt buộc cho video và audio. */
  duration: z.number().int().positive().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});
export type Asset = z.infer<typeof AssetSchema>;

export const ClipTransformSchema = z.object({
  x: z.number().default(0),
  y: z.number().default(0),
  scale: z.number().positive().default(1),
  rotation: z.number().default(0),
  opacity: z.number().min(0).max(1).default(1),
});
export type ClipTransform = z.infer<typeof ClipTransformSchema>;

export const ClipEffectSchema = z.object({
  type: EffectTypeSchema,
  params: z.record(z.string(), z.unknown()).default({}),
});
export type ClipEffect = z.infer<typeof ClipEffectSchema>;

export const TextStyleSchema = z.object({
  font: z.string().min(1).default("Inter"),
  sizePx: z.number().int().positive().default(48),
  color: z.string().min(1).default("#ffffff"),
  align: TextAlignSchema.default("center"),
  backgroundColor: z.string().min(1).optional(),
});
export type TextStyle = z.infer<typeof TextStyleSchema>;

/**
 * Mọi trường thời gian (startTime, duration, trimStart, trimEnd)
 * đều là số nguyên mili giây (ms) để tránh sai số dấu phẩy động.
 * - startTime: vị trí bắt đầu trên timeline (ms, >= 0)
 * - duration: thời lượng hiển thị trên timeline (ms, > 0)
 * - trimStart: điểm bắt đầu cắt trong file nguồn (in-point, ms, >= 0)
 * - trimEnd: điểm kết thúc cắt trong file nguồn (out-point, ms, >= trimStart)
 */
export const ClipSchema = z.object({
  id: z.string().min(1, "clip.id không được để trống"),
  name: z.string().min(1).optional(),
  assetId: z.string().min(1).optional(),
  src: z.string().optional(),
  startTime: z.number().int().min(0, "startTime phải là số nguyên >= 0 (ms)"),
  duration: z.number().int().positive("duration phải là số nguyên > 0 (ms)"),
  trimStart: z.number().int().min(0, "trimStart phải là số nguyên >= 0 (ms)"),
  trimEnd: z.number().int().min(0, "trimEnd phải là số nguyên >= 0 (ms)"),
  speed: z.number().positive("speed phải > 0").max(16, "speed tối đa là 16x").default(1),
  volume: z.number().min(0, "volume phải >= 0").max(1, "volume tối đa là 1").default(1),
  textContent: z.string().optional(),
  textStyle: TextStyleSchema.optional(),
  transform: ClipTransformSchema.optional(),
  transitionIn: ClipTransitionSchema.optional(),
  transitionOut: ClipTransitionSchema.optional(),
  effects: z.array(ClipEffectSchema).default([]),
});
export type Clip = z.infer<typeof ClipSchema>;
export type ClipInput = z.input<typeof ClipSchema>;

export const TrackSchema = z.object({
  id: z.string().min(1, "track.id không được để trống"),
  type: TrackTypeSchema,
  name: z.string().min(1, "track.name không được để trống"),
  muted: z.boolean().default(false),
  locked: z.boolean().default(false),
  clips: z.array(ClipSchema),
});
export type Track = z.infer<typeof TrackSchema>;
export type TrackInput = z.input<typeof TrackSchema>;

export const ProjectJSONSchema = z
  .object({
    version: z.literal(PROJECT_SCHEMA_VERSION),
    id: z.string().min(1, "project.id không được để trống"),
    name: z.string().min(1, "project.name không được để trống"),
    aspectRatio: AspectRatioSchema.default("16:9"),
    settings: ProjectSettingsSchema,
    assets: z.array(AssetSchema).default([]),
    tracks: z.array(TrackSchema),
  })
  .superRefine((project, ctx) => {
    const assetMap = new Map<string, Asset>();
    project.assets.forEach((asset, assetIndex) => {
      if (assetMap.has(asset.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["assets", assetIndex, "id"],
          message: `Asset bị trùng id: "${asset.id}"`,
        });
      } else {
        assetMap.set(asset.id, asset);
      }

      if (
        (asset.type === "video" || asset.type === "audio") &&
        asset.duration === undefined
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["assets", assetIndex, "duration"],
          message: `Asset "${asset.id}" (${asset.type}) bắt buộc phải có duration (ms)`,
        });
      }
    });

    const seenTrackIds = new Set<string>();
    const seenClipIds = new Set<string>();

    project.tracks.forEach((track, trackIndex) => {
      if (seenTrackIds.has(track.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["tracks", trackIndex, "id"],
          message: `Track bị trùng id: "${track.id}"`,
        });
      }
      seenTrackIds.add(track.id);

      track.clips.forEach((clip, clipIndex) => {
        const clipPath = ["tracks", trackIndex, "clips", clipIndex];

        if (seenClipIds.has(clip.id)) {
          ctx.addIssue({
            code: "custom",
            path: [...clipPath, "id"],
            message: `Clip bị trùng id trong project: "${clip.id}"`,
          });
        }
        seenClipIds.add(clip.id);

        if (clip.trimEnd < clip.trimStart) {
          ctx.addIssue({
            code: "custom",
            path: [...clipPath, "trimEnd"],
            message: `Clip "${clip.id}": trimEnd (${clip.trimEnd}) phải >= trimStart (${clip.trimStart})`,
          });
        }

        if (track.type === "text") {
          if (!clip.textContent || clip.textContent.trim().length === 0) {
            ctx.addIssue({
              code: "custom",
              path: [...clipPath, "textContent"],
              message: `Clip chữ "${clip.id}" bắt buộc phải có textContent không rỗng`,
            });
          }
        } else {
          if (!clip.src || clip.src.trim().length === 0) {
            ctx.addIssue({
              code: "custom",
              path: [...clipPath, "src"],
              message: `Clip media "${clip.id}" bắt buộc phải có src`,
            });
          }

          if (clip.trimEnd <= clip.trimStart) {
            ctx.addIssue({
              code: "custom",
              path: [...clipPath, "trimEnd"],
              message: `Clip media "${clip.id}": trimEnd (${clip.trimEnd}) phải > trimStart (${clip.trimStart})`,
            });
          }

          const requiredSourceSpan = Math.floor(clip.duration * clip.speed);
          if (clip.trimStart + requiredSourceSpan > clip.trimEnd) {
            ctx.addIssue({
              code: "custom",
              path: [...clipPath, "duration"],
              message: `Clip "${clip.id}": duration * speed vượt quá đoạn đã trim [trimStart=${clip.trimStart}, trimEnd=${clip.trimEnd}]`,
            });
          }

          if (clip.assetId !== undefined) {
            const asset = assetMap.get(clip.assetId);
            if (!asset) {
              ctx.addIssue({
                code: "custom",
                path: [...clipPath, "assetId"],
                message: `Clip "${clip.id}": assetId "${clip.assetId}" không tồn tại trong assets[]`,
              });
            } else {
              const isCompatible =
                (track.type === "video" &&
                  (asset.type === "video" || asset.type === "image")) ||
                (track.type === "audio" && asset.type === "audio");

              if (!isCompatible) {
                ctx.addIssue({
                  code: "custom",
                  path: [...clipPath, "assetId"],
                  message: `Clip "${clip.id}": asset kiểu "${asset.type}" không hợp lệ cho track kiểu "${track.type}"`,
                });
              }

              if (asset.duration !== undefined && clip.trimEnd > asset.duration) {
                ctx.addIssue({
                  code: "custom",
                  path: [...clipPath, "trimEnd"],
                  message: `Clip "${clip.id}": trimEnd (${clip.trimEnd}) vượt quá độ dài file nguồn (${asset.duration}ms)`,
                });
              }
            }
          }
        }
      });

      // Kiểm tra không chồng lấn clip trên cùng một track
      const orderedClips = track.clips
        .map((clip, clipIndex) => ({ clip, clipIndex }))
        .sort((a, b) => a.clip.startTime - b.clip.startTime);

      for (let i = 1; i < orderedClips.length; i += 1) {
        const prev = orderedClips[i - 1];
        const curr = orderedClips[i];
        const prevEnd = prev.clip.startTime + prev.clip.duration;
        if (prevEnd > curr.clip.startTime) {
          ctx.addIssue({
            code: "custom",
            path: ["tracks", trackIndex, "clips", curr.clipIndex, "startTime"],
            message: `Track "${track.id}": clip "${prev.clip.id}" (kết thúc tại ${prevEnd}ms) chồng lên clip "${curr.clip.id}" (bắt đầu tại ${curr.clip.startTime}ms)`,
          });
        }
      }
    });
  });

export type ProjectJSON = z.infer<typeof ProjectJSONSchema>;
export type ProjectJSONInput = z.input<typeof ProjectJSONSchema>;

export function parseProjectJSON(input: unknown): ProjectJSON {
  return ProjectJSONSchema.parse(input);
}

export function validateProjectJSON(input: unknown) {
  return ProjectJSONSchema.safeParse(input);
}
