---
name: export-pipeline
description: >-
  Pipeline xuất (render & mux) video ngay trên trình duyệt bằng FFmpeg.wasm và/hoặc WebCodecs trong Web Worker, cấu hình cross-origin isolation (`COOP`/`COEP`) cho `SharedArrayBuffer`, theo dõi tiến độ, hủy export và kiểm soát giới hạn bộ nhớ.
  Dùng khi: xây dựng tính năng Export MP4/WebM ở client, tích hợp FFmpeg.wasm trong Web Worker, cấu hình hoặc debug headers `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` và `SharedArrayBuffer`, tối ưu chất lượng/bitrate xuất, hoặc xử lý lỗi treo trình duyệt / hết bộ nhớ WASM khi render.
  Không dùng khi: phát preview thời gian thực trên Canvas hoặc đồng bộ playback (dùng `browser-media-engine`), làm thao tác chỉnh sửa timeline (dùng `timeline-ui`), sửa định dạng Project JSON (dùng `project-json-schema`), hoặc tổ chức kiến trúc thư mục (dùng `video-editor-architecture`).
---

# Export Pipeline

## Goal
Xuất video hoàn chỉnh (MP4 H.264 + AAC hoặc định dạng được chọn) ngay trên trình duyệt trong Web Worker mà không làm đơ UI, có thanh tiến độ chính xác và hỗ trợ hủy an toàn.

## Instructions
1. **Cross-Origin Isolation (`SharedArrayBuffer`)**:
   - FFmpeg.wasm đa luồng yêu cầu trình duyệt bật `crossOriginIsolated === true` với 2 header trong `apps/web/next.config.ts`:
     - `Cross-Origin-Opener-Policy: same-origin`
     - `Cross-Origin-Embedder-Policy: require-corp`
   - Kiểm tra nhanh bằng script:
     `python .agents/skills/export-pipeline/scripts/check_isolation.py http://localhost:3000`
   - Đảm bảo mọi tài nguyên ngoài (nếu có) gửi kèm header `Cross-Origin-Resource-Policy: cross-origin` hoặc CORS phù hợp.
2. **Chạy hoàn toàn trong Web Worker**:
   - Đặt logic điều phối export trong `packages/engine/src/export/` và thực thi FFmpeg.wasm / encoding trong Web Worker.
   - Giao tiếp với UI qua message protocol rõ ràng: `START_EXPORT`, `PROGRESS` (`percent`, `stage`, `etaMs`), `COMPLETE` (`Blob`), `ERROR`, `CANCEL`.
3. **Quy trình export chuẩn**:
   - Đọc `project` JSON hợp lệ (đã validate theo `packages/schema`).
   - Dựng từng khung hình bằng `OffscreenCanvas` (dùng chung logic `renderFrame` của `browser-media-engine`) hoặc dịch timeline thành filter graph / tập lệnh FFmpeg.wasm.
   - Encode video + trộn audio theo từng clip/track (tôn trọng `inMs`, `outMs`, `volume`, `muted`).
   - Mux thành file đầu ra, trả `Blob` về main thread để tải xuống, rồi dọn sạch hệ thống file ảo (`FS.unlink`) trong FFmpeg.wasm.
4. **Kiểm soát giới hạn Phase 1 (Browser-Only)**:
   - Giới hạn bộ nhớ WASM trên trình duyệt thường khoảng ~2 GB. Cảnh báo người dùng trước khi export nếu video > 3 phút, độ phân giải > 1080p, hoặc tổng dung lượng nguồn quá lớn.

## Constraints
- Không chạy FFmpeg.wasm hoặc vòng lặp encode nặng trên main thread.
- Luôn cung cấp nút **Hủy export** (`AbortController` / terminate worker) và giải phóng bộ nhớ (`frame.close()`, `FS.unlink`, `URL.revokeObjectURL`) cả khi thành công, thất bại hay bị hủy.
- Không thêm server render queue hay cloud worker trong Phase 1; chỉ giữ giao diện trừu tượng đủ sạch để mở rộng ở Phase sau.
