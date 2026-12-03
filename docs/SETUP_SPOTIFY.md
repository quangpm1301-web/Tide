# Hướng dẫn cấu hình Spotify cho Tide (Màn Thư giãn)

Tide hỗ trợ hai chế độ nghe nhạc Spotify ngay trong màn **Thư giãn (Relax)**:

1. **Playlist trong Tide** *(hoạt động ngay lập tức, KHÔNG cần cấu hình Spotify Developer App)*:
   - Dán link playlist HTTPS trên `open.spotify.com`, lưu danh sách yêu thích cục bộ trên thiết bị, phát/tạm dừng trực tiếp bằng Spotify iFrame API chính thức.
2. **Đang nghe trên Spotify** *(chỉ đọc — cần cấu hình `VITE_SPOTIFY_CLIENT_ID`)*:
   - Dùng **OAuth 2.0 Authorization Code + PKCE** (không cần Client Secret) với quyền tối thiểu `user-read-playback-state` để gọi `GET /v1/me/player` và hiển thị bài đang phát trên app Spotify (điện thoại, máy tính, loa thông minh...).

---

## 1. Tạo Spotify Developer App

1. Truy cập [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) và đăng nhập tài khoản Spotify.
2. Bấm **Create app**:
   - **App name**: `Tide`
   - **App description**: `Calm productivity workspace with read-only Spotify Now Playing in Relax mode`
   - **APIs used**: Chọn **Web API**.
3. Khai báo **Redirect URIs** (bắt buộc khớp chính xác cả dấu `/` cuối):
   - Localhost (khuyến nghị mới của Spotify dùng loopback IP):
     `http://127.0.0.1:5173/`
   - Localhost tiêu chuẩn (nếu chạy trên `localhost` và Dashboard cho phép):
     `http://localhost:5173/`
   - Production trên Vercel:
     `https://tide-bobby.vercel.app/`
4. Bấm **Save**, sau đó mở mục **Settings** của app để sao chép **Client ID** *(không dùng và không đưa Client Secret vào mã frontend)*.

---

## 2. Cấu hình biến môi trường

### Chạy cục bộ (Local)

Thêm vào file `.env.local` ở thư mục gốc dự án:

```env
VITE_SPOTIFY_CLIENT_ID=your_spotify_client_id_here
# Tùy chọn: chỉ cần đặt nếu bạn muốn ép cố định Redirect URI thay vì tự lấy window.location.origin + '/'
# VITE_SPOTIFY_REDIRECT_URI=http://127.0.0.1:5173/
```

Sau khi thêm, khởi động lại Vite dev server (`npm run dev`).
> **Lưu ý:** Nếu Dashboard Spotify chỉ cho phép `http://127.0.0.1:5173/` làm Redirect URI cục bộ, hãy mở Tide tại `http://127.0.0.1:5173/` khi kiểm thử nút **Kết nối Spotify**.

### Triển khai trên Vercel

1. Mở **Vercel Dashboard → Project Tide → Settings → Environment Variables**.
2. Thêm biến:
   - **Key**: `VITE_SPOTIFY_CLIENT_ID`
   - **Value**: `<Spotify Client ID của bạn>`
   - **Environments**: Production, Preview, Development
3. **Redeploy** bản build mới để Vite nhúng biến công khai `VITE_SPOTIFY_CLIENT_ID`.

---

## 3. Giới hạn Spotify Development Mode cần lưu ý

Khi Spotify App đang ở trạng thái **Development Mode** (mặc định khi mới tạo):

- **Yêu cầu Spotify Premium để bật Web API (chính sách mới của Spotify):** Tài khoản chủ Spotify Developer App phải có gói **Spotify Premium đang hoạt động** mới có thể chọn **Web API** và gọi `GET /v1/me/player` ở Development Mode. Nếu tài khoản đang ở gói Free (hoặc Spotify đang tạm khóa tạo tích hợp mới), ô **Web API** sẽ bị làm mờ (disabled). Trong trường hợp đó, chế độ **Playlist trong Tide** vẫn hoạt động bình thường không cần Client ID.
- **Danh sách người dùng thử nghiệm (User Management):** App mới ở Development Mode bị giới hạn số lượng tài khoản thử nghiệm (theo chính sách mới của Spotify là tối đa **5 tài khoản** được thêm thủ công trong **Dashboard → Settings → User Management**). Tài khoản chưa được thêm sẽ gặp lỗi `403`.
- **Giới hạn tần suất (Rate Limits & HTTP 429):** Tide chỉ đọc định kỳ nhẹ nhàng (~12 giây khi thẻ đang mở và tab đang hoạt động), tự dừng khi tab bị ẩn (`document.hidden`), và tự tuân thủ header `Retry-After` nếu Spotify trả về `429`.
- **Quyền tối thiểu & bảo mật:**
  - Scope duy nhất: `user-read-playback-state` (chỉ đọc, không gửi lệnh điều khiển hay chuyển thiết bị).
  - Tách biệt hoàn toàn với đăng nhập Google/Supabase của Tide (dùng state prefix `tide_sp_pkce_` và tự lọc callback trước khi Supabase khởi tạo).
  - Phiên Spotify lưu cục bộ trên trình duyệt (`tide_spotify_session_v1`), không ghi log token, không đưa vào file sao lưu JSON và không đồng bộ lên Cloud Sync.
