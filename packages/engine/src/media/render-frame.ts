import type { Clip, ProjectJSON } from "@video-editor/schema";
import { getClipFilterValues } from "../timeline/operations";
import { isMockMediaSrc, type MediaCache } from "./media-cache";

function buildCanvasFilterString(clip: Clip): string {
  const { brightness, contrast, saturation } = getClipFilterValues(clip);
  const parts: string[] = [];

  if (Math.abs(brightness - 1) > 0.005) {
    parts.push(`brightness(${brightness.toFixed(2)})`);
  }
  if (Math.abs(contrast - 1) > 0.005) {
    parts.push(`contrast(${contrast.toFixed(2)})`);
  }
  if (Math.abs(saturation - 1) > 0.005) {
    parts.push(`saturate(${saturation.toFixed(2)})`);
  }

  for (const effect of clip.effects) {
    if (effect.type === "blur") {
      const radius = Number(effect.params?.radius ?? effect.params?.value ?? 0);
      if (Number.isFinite(radius) && radius > 0) {
        parts.push(`blur(${radius.toFixed(1)}px)`);
      }
    }
  }

  return parts.length > 0 ? parts.join(" ") : "none";
}

function computeEffectOpacity(clip: Clip, timeMs: number): number {
  let opacity = clip.transform?.opacity ?? 1;
  const elapsed = timeMs - clip.startTime;
  const remaining = clip.startTime + clip.duration - timeMs;

  for (const effect of clip.effects) {
    if (effect.type === "fadeIn") {
      const fadeDur = Number(effect.params?.durationMs ?? 500);
      if (fadeDur > 0 && elapsed < fadeDur) {
        opacity *= Math.max(0, Math.min(1, elapsed / fadeDur));
      }
    } else if (effect.type === "fadeOut") {
      const fadeDur = Number(effect.params?.durationMs ?? 500);
      if (fadeDur > 0 && remaining < fadeDur) {
        opacity *= Math.max(0, Math.min(1, remaining / fadeDur));
      }
    }
  }

  return Math.max(0, Math.min(1, opacity));
}

function drawFittedDrawable(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const srcAspect = sourceWidth / Math.max(1, sourceHeight);
  const dstAspect = canvasWidth / Math.max(1, canvasHeight);

  let drawW = canvasWidth;
  let drawH = canvasHeight;

  if (srcAspect > dstAspect) {
    drawW = canvasWidth;
    drawH = canvasWidth / srcAspect;
  } else {
    drawH = canvasHeight;
    drawW = canvasHeight * srcAspect;
  }

  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
}

function drawMockVideoPlaceholder(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const grad = ctx.createLinearGradient(
    -canvasWidth / 2,
    -canvasHeight / 2,
    canvasWidth / 2,
    canvasHeight / 2,
  );
  grad.addColorStop(0, "#1c192e");
  grad.addColorStop(1, "#11101c");
  ctx.fillStyle = grad;
  ctx.fillRect(-canvasWidth / 2, -canvasHeight / 2, canvasWidth, canvasHeight);

  // Khung viền tinh tế thể hiện cảnh mẫu
  ctx.strokeStyle = "rgba(139, 124, 232, 0.25)";
  ctx.lineWidth = Math.max(1, Math.round(canvasHeight / 360));
  const inset = Math.round(Math.min(canvasWidth, canvasHeight) * 0.05);
  ctx.strokeRect(
    -canvasWidth / 2 + inset,
    -canvasHeight / 2 + inset,
    canvasWidth - inset * 2,
    canvasHeight - inset * 2,
  );

  const label = clip.name ?? clip.id;
  const titleSize = Math.round(Math.min(canvasWidth, canvasHeight) * 0.065);
  ctx.fillStyle = "rgba(220, 214, 255, 0.85)";
  ctx.font = `600 ${titleSize}px Inter, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 0, -titleSize * 0.35);

  const subSize = Math.max(12, Math.round(titleSize * 0.38));
  ctx.fillStyle = "rgba(161, 161, 170, 0.72)";
  ctx.font = `400 ${subSize}px Inter, system-ui, sans-serif`;
  ctx.fillText("Clip mẫu · Import video/ảnh thật trong Thư viện", 0, titleSize * 0.55);
}

/**
 * Hàm vẽ lớp chữ dùng chung cho cả Canvas Preview realtime và Export PNG overlay (FFmpeg.wasm).
 */
export function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  clip: Clip,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const content = clip.textContent?.trim();
  if (!content) return;

  const style = clip.textStyle ?? {
    font: "Inter",
    sizePx: 48,
    color: "#ffffff",
    align: "center" as const,
  };

  // Quy đổi cỡ chữ tỷ lệ theo chiều cao tham chiếu 1080p để Preview và Export khớp nhau
  const scaleFactor = canvasHeight / 1080;
  const scaledFontSize = Math.max(14, Math.round(style.sizePx * scaleFactor));
  const lineHeight = Math.round(scaledFontSize * 1.32);

  ctx.save();
  const transform = clip.transform;
  const offsetX = (transform?.x ?? 0) * scaleFactor;
  const offsetY = (transform?.y ?? 0) * scaleFactor;
  const scale = transform?.scale ?? 1;
  const rotationRad = ((transform?.rotation ?? 0) * Math.PI) / 180;
  const opacity = transform?.opacity ?? 1;

  // Đặt cụm chữ ở vùng 82% chiều cao (vị trí phụ đề/tiêu đề chuẩn) + offset transform
  const anchorX =
    style.align === "left"
      ? canvasWidth * 0.08
      : style.align === "right"
        ? canvasWidth * 0.92
        : canvasWidth * 0.5;
  const anchorY = canvasHeight * 0.84;

  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  ctx.translate(anchorX + offsetX, anchorY + offsetY);
  if (rotationRad !== 0) ctx.rotate(rotationRad);
  if (scale !== 1) ctx.scale(scale, scale);

  ctx.font = `600 ${scaledFontSize}px ${style.font}, Inter, system-ui, sans-serif`;
  ctx.textAlign = style.align;
  ctx.textBaseline = "middle";

  // Ngắt dòng tự động nếu chữ dài hơn 84% chiều rộng khung hình
  const maxTextWidth = canvasWidth * 0.84;
  const rawParagraphs = content.split("\n");
  const lines: string[] = [];

  for (const para of rawParagraphs) {
    const words = para.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxTextWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  let widestLine = 0;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > widestLine) widestLine = w;
  }

  const padX = Math.round(scaledFontSize * 0.48);
  const padY = Math.round(scaledFontSize * 0.28);
  const boxW = widestLine + padX * 2;
  const boxH = lines.length * lineHeight + padY * 2;
  const boxX =
    style.align === "left"
      ? -padX
      : style.align === "right"
        ? -boxW + padX
        : -boxW / 2;
  const boxY = -boxH / 2;
  const radius = Math.round(scaledFontSize * 0.22);

  // Nền tối bán trong suốt giúp phụ đề dễ đọc trên mọi khung hình
  ctx.fillStyle = style.backgroundColor ?? "rgba(0, 0, 0, 0.64)";
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(boxX, boxY, boxW, boxH, radius);
  } else {
    ctx.rect(boxX, boxY, boxW, boxH);
  }
  ctx.fill();

  ctx.fillStyle = style.color || "#ffffff";
  const firstLineY = boxY + padY + lineHeight / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, 0, firstLineY + idx * lineHeight);
  });

  ctx.restore();
}

/**
 * Hàm compositing dùng chung vẽ đúng 1 khung hình tại timeMs lên Canvas 2D
 * theo thứ tự z của project.tracks (video/ảnh -> chữ/overlay).
 */
export function renderFrame(
  project: ProjectJSON,
  timeMs: number,
  ctx: CanvasRenderingContext2D,
  mediaCache: MediaCache,
): void {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  if (width <= 0 || height <= 0) return;

  // Nền đen chuẩn
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.filter = "none";
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  const scaleToCanvas = height / 1080;

  for (const track of project.tracks) {
    if (track.muted || track.type === "audio") continue;

    const activeClip = track.clips.find(
      (clip) =>
        timeMs >= clip.startTime && timeMs < clip.startTime + clip.duration,
    );
    if (!activeClip) continue;

    if (track.type === "text") {
      drawTextOverlay(ctx, activeClip, width, height);
      continue;
    }

    // Video hoặc Image clip
    ctx.save();
    const transform = activeClip.transform;
    const tx = (transform?.x ?? 0) * scaleToCanvas;
    const ty = (transform?.y ?? 0) * scaleToCanvas;
    const scale = transform?.scale ?? 1;
    const rotationRad = ((transform?.rotation ?? 0) * Math.PI) / 180;

    ctx.globalAlpha = computeEffectOpacity(activeClip, timeMs);
    ctx.filter = buildCanvasFilterString(activeClip);
    ctx.translate(width / 2 + tx, height / 2 + ty);
    if (rotationRad !== 0) ctx.rotate(rotationRad);
    if (scale !== 1) ctx.scale(scale, scale);

    if (isMockMediaSrc(activeClip.src)) {
      drawMockVideoPlaceholder(ctx, activeClip, width, height);
      ctx.restore();
      continue;
    }

    const asset = activeClip.assetId
      ? project.assets.find((a) => a.id === activeClip.assetId)
      : undefined;
    const kind = asset?.type === "image" ? "image" : "video";
    const entry = mediaCache.ensureMedia(activeClip.src, kind);
    const el = entry?.element;

    if (
      el instanceof HTMLVideoElement &&
      el.readyState >= 2 &&
      el.videoWidth > 0 &&
      el.videoHeight > 0
    ) {
      drawFittedDrawable(ctx, el, el.videoWidth, el.videoHeight, width, height);
    } else if (
      el instanceof HTMLImageElement &&
      el.complete &&
      el.naturalWidth > 0 &&
      el.naturalHeight > 0
    ) {
      drawFittedDrawable(
        ctx,
        el,
        el.naturalWidth,
        el.naturalHeight,
        width,
        height,
      );
    } else {
      // Đang tải frame đầu tiên
      ctx.fillStyle = "#0f0f14";
      ctx.fillRect(-width / 2, -height / 2, width, height);
    }

    ctx.restore();
  }
}

/**
 * Render một clip chữ thành ảnh PNG trong suốt (đủ dấu tiếng Việt, khớp 100% Canvas Preview)
 * để FFmpeg.wasm overlay lên video khi xuất MP4.
 */
export async function renderTextClipToPngBytes(
  clip: Clip,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Không khởi tạo được Canvas 2D để render lớp chữ");
  }

  ctx.clearRect(0, 0, width, height);
  drawTextOverlay(ctx, clip, width, height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("Không chuyển được lớp chữ sang PNG"));
    }, "image/png");
  });

  const buffer = await blob.arrayBuffer();
  return new Uint8Array(buffer);
}
