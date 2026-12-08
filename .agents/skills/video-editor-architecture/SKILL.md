---
name: video-editor-architecture
description: >-
  Quy tắc kiến trúc 100% Web App (TypeScript Monorepo) cho Web Video Editor: Frontend bằng Next.js (App Router) + TypeScript + Tailwind CSS + Zustand (`apps/web`), Engine xử lý thuần TypeScript (`packages/engine`), Schema dùng chung (`packages/schema`), và tầng mở rộng Backend/Worker (`apps/api`, `apps/worker`).
  Dùng khi: khởi tạo hoặc tổ chức lại cấu trúc thư mục, tạo module/file mới, quyết định logic nên đặt ở UI (`apps/web`), Engine (`packages/engine`), Schema (`packages/schema`) hay Server (`apps/api`, `apps/worker`), hoặc thiết kế chiều phụ thuộc giữa các lớp.
  Không dùng khi: chỉnh sửa chi tiết schema project JSON (dùng `project-json-schema`), code thao tác timeline UI cụ thể (dùng `timeline-ui`), giải mã/vẽ frame trên Canvas (dùng `browser-media-engine`), cấu hình quy trình xuất video FFmpeg.wasm (dùng `export-pipeline`), viết API/BullMQ (dùng `backend-api-queue`), hay Presigned URL storage (dùng `storage-upload`).
---

# Video Editor Architecture (100% Web App — TypeScript Monorepo)

## Goal
Chốt cứng kiến trúc **100% Web App** dựa trên **Next.js (App Router) + TypeScript + Tailwind CSS + Zustand** trong một TypeScript Monorepo tách lớp rõ ràng. UI, engine xử lý timeline/media/export và các dịch vụ backend/worker thay đổi độc lập mà không làm phình hay phá vỡ lõi.

## Cấu trúc thư mục chuẩn
```text
apps/
  web/                    # Web UI: Next.js (App Router), TypeScript, Tailwind CSS, Zustand + zundo
    next.config.ts        # Bắt buộc cấu hình COOP/COEP cho SharedArrayBuffer (FFmpeg.wasm)
    src/app/              # App Router (layout, page, global dark theme)
    src/components/       # UI theo module: timeline/, preview/, export/, cloud/
    src/lib/              # Adapter trình duyệt: IndexedDB autosave, FFmpeg.wasm runner, Supabase/Cloud client
    src/stores/           # Zustand + zundo temporal stores (nối UI với hàm thuần trong packages/engine)
  api/                    # (Phase 2) Fastify + TypeScript + Drizzle/PostgreSQL + BullMQ + S3 Presigned URLs
  worker/                 # (Phase 2) BullMQ Render Worker chạy FFmpeg native, tái sử dụng packages/engine
packages/
  engine/                 # Engine TypeScript thuần (KHÔNG import React, Next.js hay Zustand)
    src/timeline/         # Hàm thuần thao tác project (move, trim, split, delete, snap, transitions, chromaKey)
    src/media/            # Import media cục bộ, MediaCache, AudioMasterClock, Canvas 2D renderFrame
    src/export/           # Chuyển đổi ProjectJSON -> FFmpeg CLI / filter_complex + phân tích export
  schema/                 # Định nghĩa kiểu TypeScript + Zod validator + Mock Project dùng chung
supabase/
  schema.sql              # SQL khởi tạo bảng projects, export_jobs, RLS và Storage bucket
```

## Chiều phụ thuộc một chiều
- Frontend: `apps/web (Next.js + Zustand)` -> `packages/engine (TS thuần)` -> `packages/schema (Zod + Types)`
- Backend / Worker: `apps/api`, `apps/worker` -> `packages/engine` -> `packages/schema`

Quy tắc cứng:
- `packages/schema`: không phụ thuộc React hay Browser/Node API nặng.
- `packages/engine`: TypeScript thuần, dùng chung được cả ở trình duyệt (`apps/web`) lẫn Node worker (`apps/worker`). **Tuyệt đối không import React, Next.js hay Zustand.**
- `apps/web`: chỉ render giao diện, quản lý UI state tạm thời (zoom, scroll, selection, modal) và ủy quyền toàn bộ biến đổi `ProjectJSON` qua Zustand store gọi vào `packages/engine`.

## Instructions
1. Trước khi tạo file/module mới, xác định đúng tầng (`apps/web`, `packages/engine`, `packages/schema`, `apps/api`, hoặc `apps/worker`).
2. Mọi dữ liệu dự án tuân theo `ProjectJSONSchema` trong `packages/schema` (đọc thêm `project-json-schema`).
3. Luôn đảm bảo `apps/web` chạy độc lập 100% ở chế độ Local (IndexedDB auto-save + Canvas 2D preview + FFmpeg.wasm) ngay cả khi Backend/Docker chưa khởi động.
4. Project luôn được lưu dưới dạng JSON mô tả (tracks, clips, transitions, effects), không lưu video đã ghép làm trạng thái chỉnh sửa.
5. Giữ nguyên headers `Cross-Origin-Opener-Policy: same-origin` và `Cross-Origin-Embedder-Policy: require-corp` trong `apps/web/next.config.ts`.

## Constraints
- Dự án thuần **100% Web App (TypeScript Monorepo)** — chỉ dùng Next.js + TypeScript + Tailwind CSS + Zustand ở frontend và Node.js/TypeScript ở các package/dịch vụ.
- Không đặt logic chỉnh sửa timeline, tính toán snap/trim, render Canvas hay dựng lệnh FFmpeg trực tiếp trong React component.
- Không lưu trạng thái giao diện tạm (zoom, vị trí cuộn, clip đang kéo) vào `ProjectJSON` hoặc lịch sử Undo/Redo.
- Không commit file chứa khóa bí mật (`.env`, `.env.local`).
