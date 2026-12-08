---
name: storage-upload
description: >-
  Quy tắc tải và đồng bộ media (video/ảnh/audio) lên Cloud Object Storage: Supabase Storage bucket `editor-media` theo cấu trúc `{user_id}/{project_id}` (cho lưu dự án Cloud trên `apps/web`) và S3 / Cloudflare R2 / MinIO Presigned URL (cho server render `apps/api` + `apps/worker`), kèm quy tắc proxy 480p/720p và tương thích COOP/COEP.
  Dùng khi: upload file `blob:` cục bộ lên Supabase Storage `editor-media`, thay thế `src` trong `ProjectJSON` bằng URL cloud thật, viết API cấp Presigned PUT/GET URL (`POST /api/uploads/presign`), tải file nguồn/kết quả trong `apps/worker`, cấu hình RLS/CORS/CORP cho bucket storage, hoặc thiết kế quy trình proxy preview.
  Không dùng khi: cấu hình đăng nhập/OAuth/session (dùng `auth-billing`), chỉnh sửa schema ProjectJSON cốt lõi (dùng `project-json-schema`), lập lịch job BullMQ hay viết CRUD PostgreSQL (dùng `backend-api-queue`), dựng giao diện timeline (dùng `timeline-ui`), hay vẽ khung hình Canvas 2D (dùng `browser-media-engine`).
---

# Cloud Storage & Media Upload (Supabase Storage + S3/R2/MinIO)

## Goal
Đảm bảo mọi file media cục bộ (`blob:`) được đồng bộ an toàn lên Cloud theo từng người dùng/dự án trước khi lưu `ProjectJSON`, không làm chết link media khi mở trên máy khác, đồng thời tương thích tuyệt đối với COOP/COEP của trình duyệt và pipeline server render.

## 1. Luồng Supabase Storage (`apps/web` — bucket `editor-media`)
### Quy ước đường dẫn đối tượng
```text
{user_id}/{project_id}/{asset_id}_{safeFileName}
```
- Bucket mặc định: **`editor-media`** (cấu hình RLS theo folder đầu tiên `(storage.foldername(name))[1] = auth.uid()::text` trong `supabase/schema.sql`).
- Khi người dùng bấm **Lưu Cloud**:
  1. Quét toàn bộ `project.assets[]` và `tracks[].clips[]` để tìm các asset đang dùng `blob:` cục bộ.
  2. Đọc `File`/`Blob` từ `browserMediaCache` (fallback `fetch(blobUrl)`), upload lên `editor-media` tại `{user_id}/{project_id}/{asset_id}_{safeFileName}` (`upsert: true`, giữ đúng `contentType`).
  3. Thay thế toàn bộ `src` dạng `blob:` trong `ProjectJSON` bằng URL thật trên Supabase Storage (`.../storage/v1/object/public/editor-media/{user_id}/{project_id}/...`) rồi mới lưu vào bảng `public.projects` kèm `user_id`.
- Khi người dùng bấm **Mở lại dự án từ Cloud**:
  1. Tải `ProjectJSON` từ bảng `public.projects`.
  2. Với các asset trỏ tới bucket `editor-media`, tải file qua `supabase.storage.from('editor-media').download(path)` thành `Blob`/`File` cục bộ, tạo `URL.createObjectURL` cùng origin và đăng ký vào `browserMediaCache`. Cách này đảm bảo hoạt động cho cả bucket Private lẫn Public và không bị chặn bởi `Cross-Origin-Embedder-Policy: require-corp` hay tainted Canvas (Chroma Key).

## 2. Luồng Presigned URL S3 / R2 / MinIO (`apps/api` + `apps/worker` — Server Render)
### Quy ước Object Key
```text
uploads/{projectId}/{assetId}/{safeFileName}   # File nguồn gốc (bất biến, KHÔNG ghi đè/xóa nhầm)
proxies/{projectId}/{assetId}_proxy.mp4        # Bản proxy 480p/720p nhẹ cho preview trình duyệt
overlays/{jobId}/{clipId}.png                  # Lớp chữ/phụ đề PNG phục vụ server render
exports/{jobId}/{safeOutputName}.mp4           # File MP4 đầu ra sau khi worker render xong
```
- Dùng `@aws-sdk/client-s3` và `@aws-sdk/s3-request-presigner` (`forcePathStyle: true` cho MinIO).
- Trình duyệt `PUT` trực tiếp lên Presigned URL (không đi qua băng thông API server), nhận kết quả qua Presigned GET URL có `ResponseContentDisposition: attachment`.

## Constraints
- Không bao giờ lưu chuỗi `blob:...` tạm thời xuống bảng `projects` nếu file gốc đã upload lên được Storage.
- Không bao giờ lưu hay truyền `S3_SECRET_ACCESS_KEY` / `SUPABASE_SERVICE_ROLE_KEY` xuống `apps/web`.
- Không xóa hoặc ghi đè file gốc của người dùng khi tạo bản proxy hoặc render xuất bản.
