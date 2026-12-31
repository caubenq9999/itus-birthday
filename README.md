# Thiệp Sinh Nhật ITUS (Scrapbook / Polaroid)

Bộ template chúc mừng sinh nhật tái sử dụng của **Đoàn khoa - Liên chi Hội khoa Công nghệ thông tin (ITUS)**, đồng bộ với tinh thần lá thư năm ngoái (bầu trời xanh mây trắng, giấy vở kẻ ngang mực xanh, ngôi sao dán, logo **ITUS**) kết hợp ảnh chân dung pixel và bánh kem thổi nến tương tác.

---

## Dùng chung trên web

Mở https://itusbirthday.vercel.app/admin, tên đăng nhập gõ gì cũng được, mật khẩu là `ADMIN_PASSWORD`. Cả ban dùng chung một danh sách, một mẫu thư và một Gmail gửi: ai thêm người hay gửi thư thì mọi người đều thấy. Hai người cùng bấm gửi cho một người thì chỉ một thư đi.

Đổi mật khẩu (khi có người rời ban): sửa `ADMIN_PASSWORD` trên Vercel rồi deploy lại.

## Chạy trên máy (để sửa code)

```bash
npm install                        # chỉ lần đầu
pip install -r requirements.txt    # chỉ lần đầu, để vẽ ảnh pixel
npm run dev
```

Mở http://localhost:3000, không hỏi mật khẩu. Danh sách lúc này nằm riêng trên máy (`.data/db.json`) và không gửi thư được. Muốn dùng danh sách thật thì chép `KV_REST_API_URL` và `KV_REST_API_TOKEN` từ Vercel vào `.env.local`. Chạy test: `npm test` và `python -m unittest discover test`.

---

## Đưa lên Vercel (làm một lần)

1. **Gmail:** bật Xác minh 2 bước cho tài khoản gửi, rồi tạo mật khẩu ứng dụng tại https://myaccount.google.com/apppasswords.
2. **Kho chung (danh sách, ảnh, lịch gửi):** trong project trên Vercel, vào **Storage**, thêm **Upstash Redis** gói miễn phí và nối vào project. Vercel tự thêm `KV_REST_API_URL` và `KV_REST_API_TOKEN`.
3. **Settings → Environment Variables**, thêm cho môi trường Production:

   | Tên | Giá trị |
   |---|---|
   | `ADMIN_PASSWORD` | mật khẩu dài, khó đoán cho trang admin |
   | `GMAIL_USER` | địa chỉ Gmail dùng để gửi |
   | `GMAIL_APP_PASSWORD` | mật khẩu ứng dụng ở bước 1 |
   | `CRON_SECRET` | chuỗi ngẫu nhiên từ 16 ký tự |

4. Deploy lại, rồi mở `https://itusbirthday.vercel.app/admin`.

Thư hẹn được gửi trong khoảng 7h đến 8h sáng giờ Việt Nam. Thư lỗi không tự gửi lại: vào trang admin xem lý do rồi bấm **Gửi ngay**.

---

## Cấu trúc thư mục

```text
public/                 # Những gì người nhận mở được
├── index.html          # Tấm thiệp thổi nến (?id=xuanhuy, &style=simple)
├── members.json        # Lời chúc mẫu và người có sẵn (công khai, đừng ghi email vào đây)
├── members-data.js     # Dữ liệu tự sinh
├── email-preview.html  # Trang copy tay vào Gmail, chỉ có khi chạy trên máy
└── assets/<id>/        # avatar-pixel.png, email-polaroid.gif, wall/
app/admin/              # Trang admin
app/api/cron/           # Vercel gọi mỗi sáng để gửi thư đến hạn
app/api/member, image/  # Tên và ảnh của người nhận cho tấm thiệp, email
app/api/wall/           # Ảnh dán tường từ Google Drive
api/draw.py             # Vẽ ảnh pixel và GIF (hàm Python trên Vercel)
art/                    # Font, nón, bộ nhận mặt và tách người
lib/                    # Danh sách người, mẫu email, gửi Gmail, kho chung, Google Drive
build_assets.py         # Các hàm vẽ; chạy trực tiếp thì tạo lại ảnh có sẵn và members-data.js
```

---

## Dùng hằng tháng

1. Mở trang admin trên web.
2. **Nhập danh sách:** trong Excel hoặc Google Sheets xếp 4 cột Tên, Email, Ngày sinh (ngày/tháng), Loại (ĐKLCH hoặc CDCH), copy rồi dán vào ô nhập. Trùng email thì cập nhật người cũ.
3. **ĐKLCH:** bấm vào tên, thêm ảnh. Ảnh chụp tự được tách nền, vẽ lại thành người pixel đội nón rồi đặt vào khung như mẫu Xuân Huy (nên dùng ảnh một người, thấy từ ngực trở lên); ảnh pixel nền trong suốt được giữ nguyên. CDCH chỉ có bánh, không cần ảnh.
4. **Mẫu thư:** mỗi loại một mẫu. `{{tên}}` và `{{ngày sinh}}` tự đổi theo từng người, `{{ảnh}}` là chỗ đặt ảnh trong Nội dung thư. Khung bên phải hiện thư thật của người đang chọn.
5. Bấm **Hẹn gửi cả tháng**. Thư đã hẹn giữ nguyên nội dung lúc hẹn: sửa mẫu, email hay ngày sinh sau đó thì xóa thư cũ rồi hẹn lại.

Email và ngày sinh chỉ người có mật khẩu mới xem được. Tên và ảnh pixel thì ai có link thiệp cũng xem được. Ảnh gốc không được lưu lại. Xóa một người thì thiệp đã gửi cho họ không mở được nữa.

---

## Ảnh dán tường từ Google Drive (ĐKLCH)

Làm một lần:

1. Tạo một thư mục trên Google Drive, chia sẻ **Bất kỳ ai có đường liên kết** ở quyền **Người xem**.
2. Vào https://console.cloud.google.com, tạo project, bật **Google Drive API**, rồi vào **Credentials → Create credentials → API key**. Giới hạn key chỉ dùng cho Google Drive API.
3. Thêm vào `.env.local` và vào Environment Variables trên Vercel:
   ```
   DRIVE_API_KEY=...
   DRIVE_FOLDER=link thư mục
   ```

Sau đó chỉ cần thả ảnh vào thư mục, khoảng 5 phút sau web tự có, không phải deploy lại:

- Ảnh để ngoài dùng chung cho mọi người ĐKLCH.
- Thư mục con trùng tên người nhận (ví dụ `Minh Anh`) thì chỉ người đó dùng.

Mỗi thư mục đọc tối đa 200 ảnh mới nhất.

---

> **Mẹo chỉnh nhanh trên web:** Mở `index.html?id=xuanhuy&edit=1` (hoặc nhấn `Ctrl+Shift+E`) để hiện khung chỉnh tên, số nến, lời chúc. Khi gửi cho người nhận, bỏ `&edit=1` đi để giữ trọn bất ngờ.

---

## Dự phòng: copy tay vào Gmail

1. Chạy `npm run dev`, mở http://localhost:3000/email-preview.html.
2. Chọn thành viên cần gửi (ví dụ `Xuân Huy (xuanhuy)`).
3. Chọn **Kiểu thiệp**: *ĐKLCH* (tường ảnh, hộp quà) hoặc *CDCH* (chỉ bánh và thư, link có thêm `&style=simple`). Bấm **Mở trang thổi nến** để xem thử.
4. Kiểm tra ô **Link web đã host** đã hiện thông báo xanh **"Sẵn sàng!"**.
5. Bấm **Copy thiệp dán vào Gmail** → mở Gmail → Soạn thư mới → nhấn `Ctrl+V`.
6. Nếu **chưa kịp host ảnh**: sau khi dán vào Gmail, bấm **Tải ảnh GIF** và **Tải logo ITUS** rồi kéo thả `public/assets/<id>/email-polaroid.gif` và `public/assets/itus-logo.png` thay vào đúng khung ảnh là gửi được ngay.
