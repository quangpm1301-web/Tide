# Hướng dẫn Thiết lập Supabase Cloud Sync & Deploy (Vercel / Cloudflare Pages)

Tide chạy ở chế độ **Local-First (IndexedDB)** ngay khi mở ứng dụng mà không cần tài khoản hay backend. Tài liệu này liệt kê đầy đủ các bước thiết lập phía dịch vụ khi bạn muốn bật **Google OAuth PKCE**, **Cloud Sync đa thiết bị**, và **PWA Offline**.

---

## 1. Thiết lập Cơ sở dữ liệu & Bảo mật trên Supabase

1. Tạo dự án mới trên [Supabase](https://supabase.com/) (PostgreSQL 15+).
2. Mở **SQL Editor** và chạy toàn bộ tệp [`supabase/schema.sql`](../supabase/schema.sql).
3. Xác nhận các cơ chế bảo vệ đã hoạt động:
   - Toàn bộ bảng đồng bộ đã bật **Row Level Security (RLS)** (`auth.uid() = user_id`).
   - Role `authenticated` đã bị thu hồi quyền `INSERT / UPDATE / DELETE` trực tiếp (mọi đường ghi đều đi qua RPC `SECURITY DEFINER` có `SET search_path = pg_catalog, public`).
   - Trigger bảo vệ nhóm mặc định, chống chu trình `project_nodes`, khóa khoản chi gốc khi hoàn tiền, và phát `sync_tombstones` khi `DELETE / CASCADE` đều đã được gắn.
4. *(Khuyên dùng)* Chạy thử bộ kiểm chứng giao thức đồng bộ trực tiếp trên PostgreSQL thật (trong transaction tự `ROLLBACK`, không làm bẩn dữ liệu):
   ```bash
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/verify_sync_prototype.sql
   ```

---

## 2. Bật Google OAuth PKCE

1. Tạo OAuth 2.0 Web Client trong **Google Cloud Console** → lấy `Client ID` và `Client Secret`.
2. Khai báo **Authorized Redirect URI** trong Google Cloud Console là callback của Supabase:
   `https://<your-project-ref>.supabase.co/auth/v1/callback`
3. Trong **Supabase Dashboard → Authentication → Providers → Google**, bật nhà cung cấp Google và dán `Client ID` + `Client Secret`.
4. Trong **Supabase Dashboard → Authentication → URL Configuration**, thêm các địa chỉ chuyển hướng (Redirect URLs):
   - `http://localhost:5173/`
   - `https://<your-production-domain>/`

---

## 3. Biến môi trường Cục bộ (`.env.local`)

Tạo tệp `.env.local` trong thư mục `tide-workspace` (không commit lên Git):

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-supabase-publishable-or-anon-key>
```

Sau khi khởi động lại `npm run dev`, bấm nút trạng thái đồng bộ trên thanh trên cùng để đăng nhập bằng Google. Nếu trên máy đã có dữ liệu Guest, ứng dụng sẽ hiện hộp thoại cho chọn **Nhập dữ liệu trên máy vào tài khoản** hoặc **Giữ riêng**.

---

## 4. Deploy lên Vercel hoặc Cloudflare Pages (Không dùng Netlify)

### A. Vercel
- Kết nối repo Git chứa thư mục `tide-workspace` (đã có sẵn [`vercel.json`](../vercel.json)).
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- Thêm 2 biến môi trường `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY` trong **Project Settings → Environment Variables**.

### B. Cloudflare Pages
- Kết nối repo Git (đã có sẵn [`public/_redirects`](../public/_redirects) cho SPA fallback).
- **Build Command:** `npm run build`
- **Build output directory:** `dist`
- Thêm 2 biến môi trường trên trong **Settings → Environment Variables**.

---

## 5. Phân biệt Chế độ Không Backend vs Offline PWA

- **Chạy không cần backend (Local-First):** Mở ứng dụng lần đầu khi có mạng (hoặc `localhost`), toàn bộ dữ liệu lưu bền vững trong IndexedDB (`tide_db_guest`), dùng được ngay không cần cấu hình Supabase.
- **Đóng & mở lại khi mất mạng (PWA Offline):** Bản build production (`npm run build` / deploy HTTPS) tích hợp Service Worker (`vite-plugin-pwa`) cache toàn bộ App Shell (`HTML/JS/CSS/Fonts`), giúp mở lại ứng dụng khi hoàn toàn mất mạng và giữ an toàn `sync_outbox` chờ đồng bộ lại khi có mạng.
