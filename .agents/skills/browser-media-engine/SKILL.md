---
name: browser-media-engine
description: >-
  Engine xử lý media và preview thời gian thực trên trình duyệt trong `packages/engine/src/media/`: nhập file cục bộ, trích metadata/thumbnail, giải mã video (WebCodecs / HTMLMediaElement), vẽ khung hình lên Canvas 2D/WebGL, đồng bộ âm thanh qua Web Audio API và tối ưu seek.
  Dùng khi: làm tính năng import video/audio/image vào trình duyệt, tạo thumbnail hoặc proxy preview, xây dựng Canvas preview player, đồng bộ hình và tiếng, xử lý seek/scrubbing, vẽ text/filter/overlay lên Canvas, hoặc sửa lỗi giật lag, lệch tiếng, rò rỉ bộ nhớ `VideoFrame`.
  Không dùng khi: làm giao diện kéo thả timeline hoặc phím tắt (dùng `timeline-ui`), đóng gói/encode/xuất file MP4 cuối cùng bằng FFmpeg.wasm (dùng `export-pipeline`), định nghĩa JSON schema (dùng `project-json-schema`), hoặc chia cấu trúc thư mục dự án (dùng `video-editor-architecture`).
---

# Browser Media Engine

## Goal
Phát preview mượt (tối thiểu 30fps), đồng bộ chính xác hình và tiếng ngay trên trình duyệt, không rò rỉ bộ nhớ, và dùng chung hàm vẽ khung hình với pipeline export.

## Instructions
1. **Hàm vẽ dùng chung**: thiết kế hàm thuần `renderFrame(project, timeMs, ctx, mediaCache)` vẽ đúng một khung hình tại `timeMs` theo thứ tự z của `tracks` (nền -> video/ảnh -> chữ/overlay). Cả preview lẫn export phải dùng chung logic compositing này.
2. **Master clock cho playback**: dùng `AudioContext.currentTime` (hoặc đồng hồ neo theo Web Audio) làm nguồn thời gian chuẩn khi phát; vòng `requestAnimationFrame` chỉ đọc thời gian hiện tại và vẽ, không tự cộng dồn `dt` gây trôi nhịp.
3. **Tính thời điểm nguồn**: với mỗi clip đang hoạt động tại `timeMs`, tính `sourceMs = inMs + (timeMs - startMs) * speed`.
4. **Import & Metadata cục bộ**:
   - Đọc file qua `File` API, quản lý object URL tập trung và nhớ `URL.revokeObjectURL` khi xóa asset.
   - Trích metadata (`width`, `height`, `durationMs`, `fps`, `hasAudio`) và sinh thumbnail nhẹ cho thư viện media và timeline.
5. **Giải mã linh hoạt**:
   - Nếu dùng WebCodecs, luôn kiểm tra `await VideoDecoder.isConfigSupported(config)` trước khi decode; có phương án fallback an toàn bằng `HTMLVideoElement` khi trình duyệt/codec không hỗ trợ.
6. **Seek mượt khi kéo playhead**: áp dụng coalescing (tối đa 1 yêu cầu seek đang chạy, hủy/bỏ qua các yêu cầu trung gian cũ).
7. **Hiệu ứng & Màu sắc**: hiệu ứng nhẹ dùng `ctx.filter` hoặc thao tác Canvas 2D; hiệu ứng nặng ưu tiên WebGL shader.

## Constraints
- Toàn bộ code nằm trong `packages/engine/src/media/`, **không import React hay Zustand**.
- Luôn gọi `videoFrame.close()` và `audioData.close()` ngay sau khi dùng xong để tránh tràn VRAM/RAM.
- Không dùng `setInterval` cho vòng lặp phát video.
- Tránh cấp phát object/canvas mới liên tục bên trong vòng lặp `requestAnimationFrame`.
