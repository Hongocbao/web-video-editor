---
name: storage-upload
description: >-
  Quy tắc tải media trực tiếp lên Object Storage (tương thích AWS S3, Cloudflare R2 và MinIO cục bộ) bằng Presigned URL, quản lý khóa đối tượng (object keys), tạo video proxy 480p/720p cho preview mượt và bảo toàn file gốc cho server render.
  Dùng khi: viết API cấp Presigned PUT/GET URL (`POST /api/uploads/presign`), tải file từ trình duyệt lên S3/MinIO/R2, tải file nguồn/kết quả trong `apps/worker`, cấu hình CORS/CORP cho bucket storage, hoặc thiết kế quy trình tạo file proxy preview.
  Không dùng khi: chỉnh sửa schema ProjectJSON cốt lõi (dùng `project-json-schema`), lập lịch job BullMQ hay viết CRUD PostgreSQL (dùng `backend-api-queue`), dựng giao diện timeline (dùng `timeline-ui`), hay vẽ khung hình Canvas 2D (dùng `browser-media-engine`).
---

# Object Storage & Presigned Upload (Phase 2)

## Goal
Cho phép trình duyệt upload file media dung lượng lớn trực tiếp lên S3 / Cloudflare R2 / MinIO qua Presigned URL mà không đi qua băng thông API server, bảo toàn tuyệt đối file gốc để server render chất lượng cao, đồng thời sẵn sàng sinh proxy 480p/720p cho preview nhẹ.

## Quy ước đặt tên Object Key
```text
uploads/{projectId}/{assetId}/{safeFileName}   # File nguồn gốc (bất biến, KHÔNG ghi đè/xóa nhầm)
proxies/{projectId}/{assetId}_proxy.mp4        # Bản proxy 480p/720p nhẹ cho preview trình duyệt
overlays/{jobId}/{clipId}.png                  # Lớp chữ/phụ đề PNG phục vụ server render
exports/{jobId}/{safeOutputName}.mp4           # File MP4 đầu ra sau khi worker render xong
```

## Instructions
1. **Presigned URL (Upload & Download)**:
   - Dùng `@aws-sdk/client-s3` và `@aws-sdk/s3-request-presigner` với `forcePathStyle: true` khi kết nối MinIO cục bộ.
   - Endpoint `POST /api/uploads/presign` kiểm tra loại file/kích thước hợp lệ, trả về `{ uploadUrl, objectKey, expiresIn }` (thời hạn ngắn ~15 phút).
   - Trình duyệt `PUT` trực tiếp `File`/`Blob` lên `uploadUrl` kèm đúng header `Content-Type`.
   - File MP4 xuất xong được trả về client qua **Presigned GET URL** có `ResponseContentDisposition: attachment` để trình duyệt tải xuống an toàn.
2. **Tách biệt Proxy và File gốc**:
   - File gốc (`uploads/...`) chỉ dùng khi `apps/worker` render xuất bản cuối cùng (1080p/4K).
   - File proxy (`proxies/...`, 480p/720p H.264 CRF 28, `-g 30` để tua keyframe nhanh) dùng cho trường hợp mở project từ cloud trên trình duyệt.
3. **Tương thích COOP/COEP của trình duyệt**:
   - Bucket S3/R2/MinIO cần cấu hình CORS cho phép `PUT`, `GET`, `HEAD` từ origin của `apps/web` (vd: `http://localhost:3000`).
   - Khi trả file media/proxy cho trình duyệt bật `Cross-Origin-Embedder-Policy: require-corp`, cần kèm header `Cross-Origin-Resource-Policy: cross-origin` hoặc `Access-Control-Allow-Origin` phù hợp.

## Constraints
- Không bao giờ lưu hay truyền `S3_SECRET_ACCESS_KEY` xuống `apps/web`.
- Không stream file media lớn đi vòng qua `apps/api`; luôn upload trực tiếp từ client sang Object Storage bằng Presigned URL.
- Không xóa hoặc ghi đè file gốc của người dùng trong bucket `uploads/`.
