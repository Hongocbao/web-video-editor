---
name: video-editor-architecture
description: >-
  Quy tắc kiến trúc tách lớp cho Web Video Editor (UI bằng Next.js/React/Zustand, Engine TypeScript thuần trên trình duyệt, Schema dùng chung, và ranh giới mở rộng sang Backend/Storage ở Phase sau).
  Dùng khi: khởi tạo hoặc tổ chức lại cấu trúc thư mục, tạo module/file mới, quyết định logic nên đặt ở UI (`apps/web`), Engine (`packages/engine`) hay Schema (`packages/schema`), hoặc thiết kế chiều phụ thuộc giữa các lớp.
  Không dùng khi: chỉnh sửa chi tiết schema project JSON (dùng `project-json-schema`), code thao tác timeline UI cụ thể (dùng `timeline-ui`), giải mã/vẽ frame trên Canvas (dùng `browser-media-engine`), hoặc cấu hình quy trình xuất video FFmpeg.wasm (dùng `export-pipeline`).
---

# Video Editor Architecture

## Goal
Giữ codebase tách lớp rõ ràng ngay từ Phase 1 (MVP chạy hoàn toàn trên trình duyệt), để UI, engine xử lý media/timeline và schema dữ liệu độc lập, dễ mở rộng sang backend/cloud render ở các phase sau mà không phải viết lại lõi.

## Cấu trúc thư mục Phase 1 (Browser-Only MVP)
```text
apps/web/                 # UI: Next.js (App Router), TypeScript, Tailwind CSS, Zustand
  src/app/                # Routes, layout, global styles
  src/components/         # UI components: timeline/, preview/, media-library/, inspector/, export/
  src/stores/             # Zustand stores (nối UI với hàm thuần từ packages/engine)
packages/engine/          # Engine TypeScript thuần (KHÔNG import React/Next)
  src/timeline/           # Hàm thuần thao tác project (split, trim, move, delete, undo/redo)
  src/media/              # Giải mã media, Canvas preview renderer, AudioContext sync
  src/export/             # Pipeline export (FFmpeg.wasm / WebCodecs chạy trong Web Worker)
packages/schema/          # Định nghĩa kiểu dữ liệu + validator cho Project JSON
```

*(Phase 2+ dự kiến bổ sung `apps/api/` và `apps/worker/` — chưa tạo hoặc viết code backend, database, auth trong Phase 1.)*

## Chiều phụ thuộc một chiều
`apps/web (UI + Zustand)` -> `packages/engine (TS thuần)` -> `packages/schema (Types + Validation)`

- `packages/schema`: không phụ thuộc React hay API trình duyệt nặng.
- `packages/engine`: chỉ dùng TypeScript thuần và Web APIs (Canvas, WebCodecs, AudioContext, Web Worker, FFmpeg.wasm). **Không bao giờ import React, Next.js hay Zustand.**
- `apps/web`: chỉ render giao diện, quản lý UI state (zoom, scroll, selection, modal) và gọi hàm từ `packages/engine` thông qua Zustand store.

## Instructions
1. Trước khi tạo file mới, xác định đúng tầng (`apps/web`, `packages/engine`, hoặc `packages/schema`).
2. Mọi trạng thái project tuân theo định dạng trong `packages/schema` (đọc thêm `project-json-schema`).
3. Toàn bộ dữ liệu media ở Phase 1 nằm cục bộ trên trình duyệt (`File` / `Blob` / `URL.createObjectURL` / IndexedDB nếu cần); không gọi API server hay auth.
4. Project luôn được biểu diễn dưới dạng JSON mô tả (tracks, clips, effects), không lưu video đã ghép làm trạng thái chỉnh sửa.
5. Cấu hình sẵn COOP/COEP headers trong `apps/web/next.config.ts` để sẵn sàng cho `SharedArrayBuffer` (FFmpeg.wasm đa luồng).

## Constraints
- Không đặt logic chỉnh sửa timeline, decode video hoặc gọi FFmpeg trực tiếp trong React component.
- Không thêm code backend, database, authentication, hoặc SDK cloud storage trong Phase 1.
- Không lưu UI transient state (mức zoom, vị trí cuộn, clip đang hover) vào project JSON.
