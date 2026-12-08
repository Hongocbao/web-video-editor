---
name: project-json-schema
description: >-
  Mô hình dữ liệu Project JSON (settings, assets, tracks, clips, effects), quy tắc thời gian mili giây và script kiểm tra tính hợp lệ trong `packages/schema`.
  Dùng khi: tạo, sửa, lưu, tải, migrate hoặc validate dữ liệu project JSON, định nghĩa TypeScript types/validators trong `packages/schema`, thêm loại track/clip/effect mới, hoặc xử lý lỗi clip chồng nhau, sai thời gian, tham chiếu `assetId` không hợp lệ.
  Không dùng khi: quyết định cấu trúc thư mục tổng thể (dùng `video-editor-architecture`), vẽ giao diện kéo thả trên timeline (dùng `timeline-ui`), render khung hình lên Canvas (dùng `browser-media-engine`), hoặc xuất file MP4 bằng FFmpeg.wasm (dùng `export-pipeline`).
---

# Project JSON Schema

## Goal
Một định dạng project JSON duy nhất, nhất quán và có thể validate tự động — đủ để dựng timeline, preview trên trình duyệt và truyền vào pipeline export.

## Instructions
1. Đọc `references/project-schema.md` để nắm cấu trúc đầy đủ và các quy tắc bất biến.
2. Tham khảo mẫu hoàn chỉnh tại `assets/example-project.json`.
3. Mọi định nghĩa kiểu TypeScript và hàm kiểm tra runtime phải đặt trong `packages/schema`.
4. Sau mỗi thay đổi liên quan đến cấu trúc project JSON, chạy kiểm tra:
   `python .agents/skills/project-json-schema/scripts/validate_project.py <đường-dẫn-project.json>`
   Script trả về mã `0` nếu hợp lệ, `1` kèm danh sách lỗi nếu không.
5. Khi thay đổi breaking ở cấu trúc dữ liệu, tăng trường `version` và viết hàm migrate từ phiên bản cũ.

## Quy tắc cốt lõi
- Mọi mốc thời gian và thời lượng đều là **số nguyên mili giây (`ms`)**, tránh sai số dấu phẩy động.
- Thứ tự phần tử trong mảng `tracks` là thứ tự lớp vẽ (z-order): track đứng sau vẽ đè lên track đứng trước.
- Hai clip trên cùng một track **không được chồng lấn thời gian** (`startMs` đến `startMs + durationMs`).
- Clip luôn tham chiếu media qua `assetId`, không nhúng trực tiếp Blob URL hay đường dẫn tạm.

## Constraints
- Không thêm trường mới vào project JSON mà không cập nhật `references/project-schema.md`, TypeScript types trong `packages/schema` và `scripts/validate_project.py`.
- Không lưu trạng thái giao diện tạm thời (zoom, scroll, selection, playhead đang kéo) vào project JSON.
