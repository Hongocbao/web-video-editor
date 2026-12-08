---
name: auth-billing
description: >-
  Quy tắc tích hợp xác thực người dùng (Supabase Auth với `@supabase/supabase-js` và `@supabase/ssr` cho Next.js App Router: Email/Password, Google OAuth, PKCE callback, RLS đa người dùng) và khung mở rộng gói cước/thanh toán (Billing) ở giai đoạn sau.
  Dùng khi: xây dựng hoặc sửa luồng đăng nhập/đăng ký/đăng xuất, cấu hình `@supabase/ssr` (browser client, server client, `/auth/callback`), bảo vệ dữ liệu theo `user_id` với Row Level Security (RLS), gắn nút Tài khoản/Cloud trên UI, hoặc tích hợp thanh toán/gói Pro sau này.
  Không dùng khi: làm thao tác kéo thả timeline (dùng `timeline-ui`), vẽ preview Canvas/Web Audio (dùng `browser-media-engine`), xuất MP4 bằng FFmpeg.wasm (dùng `export-pipeline`), quy định upload file lên Storage bucket (dùng `storage-upload`), hoặc viết BullMQ render worker (dùng `backend-api-queue`).
---

# Auth & Multi-User Access (Supabase Auth + Next.js App Router)

## Goal
Cho phép người dùng sử dụng Web Video Editor ngay lập tức ở chế độ local (IndexedDB) mà không bị ép đăng nhập, đồng thời bật luồng đăng nhập mượt mà (Email/Mật khẩu hoặc Google OAuth) khi cần lưu/mở/đồng bộ dự án trên Supabase Cloud với bảo mật cô lập theo `user_id` (RLS).

## Chuẩn tích hợp `@supabase/supabase-js` & `@supabase/ssr` trong Next.js App Router
1. **Browser Client** (`apps/web/src/lib/supabaseClient.ts`):
   - Dùng `createBrowserClient(url, publishableKey)` từ `@supabase/ssr` (singleton an toàn).
   - Đọc `NEXT_PUBLIC_SUPABASE_URL` và `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (hỗ trợ fallback `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
   - Nếu thiếu biến môi trường, trả `null` gọn gàng — **không bao giờ** làm crash chế độ local.
2. **Server Client** (`apps/web/src/lib/supabaseServer.ts`):
   - Dùng `createServerClient` từ `@supabase/ssr` kết hợp `await cookies()` từ `next/headers` cho Route Handlers và Server Components.
3. **OAuth / PKCE Callback** (`apps/web/src/app/auth/callback/route.ts`):
   - Nhận query `code` từ Google OAuth hoặc link xác nhận email, gọi `supabase.auth.exchangeCodeForSession(code)` rồi redirect về trang editor (`/`).
4. **Trải nghiệm Local-First**:
   - Khi chưa đăng nhập: toàn bộ Timeline, Canvas Preview, IndexedDB auto-save và FFmpeg.wasm Export vẫn hoạt động 100%.
   - Khi bấm nút **Cloud** hoặc **Đăng nhập / Tài khoản** trên `EditorHeader.tsx`: nếu chưa có phiên làm việc, hiển thị modal đăng nhập (Email/Mật khẩu hoặc Google OAuth).
5. **Cô lập dữ liệu đa người dùng (RLS)**:
   - Mọi bản ghi trong `public.projects` phải gắn `user_id = auth.uid()`.
   - Bật Row Level Security (RLS) trong `supabase/schema.sql` để người dùng chỉ được `SELECT / INSERT / UPDATE / DELETE` đúng dự án thuộc `auth.uid() = user_id`.

## Lộ trình Billing (Phase 3+)
- Chưa viết code Stripe/thanh toán ở giai đoạn hiện tại.
- Khi triển khai gói Pro (giới hạn dung lượng Storage, ưu tiên hàng đợi render 4K), mọi Stripe Secret Key & Webhook chỉ đặt ở `apps/api` (server-side), tuyệt đối không để ở `apps/web`.

## Constraints
- Không bao giờ để `SUPABASE_SERVICE_ROLE_KEY` hoặc Stripe secret key ở phía client (`NEXT_PUBLIC_*`).
- Không chặn người dùng chưa đăng nhập chỉnh sửa dự án local.
- Không commit file `.env` / `.env.local` lên Git.
