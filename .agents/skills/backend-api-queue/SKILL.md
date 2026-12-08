---
name: backend-api-queue
description: >-
  Quy tắc xây dựng Backend REST API (`apps/api` với Fastify + TypeScript + PostgreSQL/Drizzle) và hàng đợi render video (`apps/worker` với Redis + BullMQ + FFmpeg native có retry).
  Dùng khi: tạo hoặc sửa endpoint `/api/projects`, `/api/exports`, cấu hình schema PostgreSQL, thiết lập Redis/BullMQ queue, viết render worker chạy FFmpeg native, xử lý retry/tiến độ job, hoặc cấu hình `docker-compose.yml` cho Postgres/Redis.
  Không dùng khi: làm giao diện timeline hay Zustand store ở frontend (dùng `timeline-ui`), vẽ preview trên Canvas/Web Audio (dùng `browser-media-engine`), cấu hình FFmpeg.wasm chạy trong trình duyệt (dùng `export-pipeline`), hay xử lý riêng cơ chế Presigned URL S3/R2/MinIO và proxy media (dùng `storage-upload`).
---

# Backend API & Render Queue (Phase 2)

## Goal
Mở rộng hệ thống từ Browser-Only MVP sang kiến trúc Hybrid an toàn: lưu trữ `ProjectJSON` vào PostgreSQL, điều phối render video nặng (> 3 phút hoặc 4K) bất đồng bộ qua Redis + BullMQ, và thực thi FFmpeg native tách biệt trong `apps/worker` mà không làm rối `apps/web`.

## Kiến trúc tách biệt
```text
apps/web  ──(REST API + Presigned URL)──► apps/api (Fastify + Drizzle/PG + BullMQ Producer)
                                              │
                                              ▼ (Redis Queue: video-export)
                                          apps/worker (BullMQ Consumer + Native FFmpeg)
                                              │
                                              ▼ (Tái sử dụng)
                                          packages/engine (buildFFmpegExportPlan) + packages/schema
```

## Instructions
1. **Validation dùng chung**: Mọi payload `ProjectJSON` gửi lên `POST /api/projects`, `PUT /api/projects/:id`, `POST /api/exports` phải validate bằng `ProjectJSONSchema` từ `@video-editor/schema`.
2. **Database (`PostgreSQL` + `Drizzle ORM`)**:
   - Bảng `projects`: lưu `id`, `name`, `project_json` (`jsonb`), `created_at`, `updated_at`.
   - Bảng `export_jobs`: lưu `id`, `project_id`, `resolution`, `status` (`queued | processing | completed | failed`), `progress` (`0..100`), `stage`, `output_key`, `error_message`, timestamps.
3. **Hàng đợi render (`Redis` + `BullMQ`)**:
   - Queue tên `video-export`, cấu hình retry tự động với exponential backoff (`attempts: 3`, `backoff: { type: 'exponential', delay: 3000 }`).
   - API `POST /api/exports` chỉ lưu trạng thái `queued` và đẩy job vào Redis (trả `202 Accepted` kèm `jobId`), **không bao giờ** chạy FFmpeg trong HTTP request handler.
   - API `GET /api/exports/:jobId` trả về trạng thái, `%` tiến trình và link tải MP4 (Presigned GET URL) khi hoàn tất.
4. **Render Worker (`apps/worker`)**:
   - Tái sử dụng trực tiếp `buildFFmpegExportPlan` từ `@video-editor/engine` để đồng bộ hiệu ứng, cắt ghép, tốc độ, âm lượng, chroma key, chuyển cảnh giữa client và server.
   - Chạy FFmpeg native bằng `child_process.spawn(ffmpegBin, args)` (mảng tham số, không qua shell để chống command injection).
   - Cập nhật tiến độ liên tục bằng `-progress pipe:1` (`out_time_us`) về cả BullMQ và PostgreSQL.
   - Mỗi job chạy trong thư mục tạm riêng (`fs.mkdtemp`) và luôn xóa sạch trong khối `finally`.

## Constraints
- Không nhúng logic React/Next.js vào `apps/api` hoặc `apps/worker`.
- Không trả trực tiếp secret key (S3, DB, Redis) về client.
- Frontend `apps/web` phải hoạt động độc lập chế độ local (IndexedDB + FFmpeg.wasm) ngay cả khi `apps/api` / Docker chưa bật.
