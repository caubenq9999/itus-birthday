# Thiệp Sinh Nhật ITUS (Scrapbook / Polaroid)

Bộ template chúc mừng sinh nhật tái sử dụng của **Đoàn khoa - Liên chi Hội khoa Công nghệ thông tin (ITUS)**, đồng bộ với tinh thần lá thư năm ngoái (bầu trời xanh mây trắng, giấy vở kẻ ngang mực xanh, ngôi sao dán, logo **ITUS**) kết hợp ảnh chân dung pixel và bánh kem thổi nến tương tác.

---

## Cấu trúc thư mục

```text
ITUS-Birthday/
├── XuanHuy.png                 # Ảnh pixel gốc (giữ nguyên)
├── thoi-nen.html               # Trang gốc (giữ nguyên tham khảo)
├── members.json                # Cấu hình chung, mẫu lời chúc ITUS ({name}, {shortName}) & danh sách thành viên
├── build_assets.py             # Script tạo logo tối ưu, avatar PNG, GIF Polaroid+Bánh, email HTML & members-data.js
├── members-data.js             # Dữ liệu tự sinh (chạy mượt cả khi mở trực tiếp file://)
├── index.html                  # Trang web thổi nến tương tác (?id=xuanhuy)
├── email-preview.html          # Trang xem trước & Copy 1 chạm vào Gmail
├── assets/
│   ├── ITUS_100 miếng.png      # Logo ITUS gốc (giữ nguyên)
│   ├── itus-logo.png           # Logo ITUS tên file chuẩn URL, đã cắt sát & tối ưu
│   └── <id>/
│       ├── avatar-pixel.png    # Ảnh pixel đã cắt gọn & tối ưu dung lượng (hiện trong khung ảnh trên bàn)
│       ├── wall/               # Ảnh dán trên tường (JPG 480x360)
│       └── email-polaroid.gif  # Ảnh GIF bầu trời + mây + Polaroid + tem logo ITUS + nến cháy
└── generated/
    └── email-<id>.html         # File HTML email độc lập chuẩn Gmail
```

---

## Thêm sinh nhật thành viên mới (3 bước)

1. Thả ảnh pixel nền trong suốt của bạn đó vào thư mục `ITUS-Birthday/` (ví dụ `MinhAnh.png`).
2. Mở [members.json](members.json), thêm 1 object mới vào mảng `"members"`:
   ```json
   {
     "id": "minhanh",
     "name": "Nguyễn Minh Anh",
     "shortName": "Minh Anh",
     "polaroidCaption": "Minh Anh",
     "photo": "MinhAnh.png",
     "candles": 7,
     "accent": "#0e6eb8",
     "dateLabel": "HAPPY BIRTHDAY"
   }
   ```
   > **Tự động điền lời chúc:** `letterTemplate` và `emailTeaserTemplate` trong `members.json` sẽ tự thay `{name}` và `{shortName}` bằng tên thành viên. Nếu muốn viết riêng cho một bạn đặc biệt, chỉ cần thêm `"wish"`, `"emailTeaser"` hoặc `"from"` vào object của bạn đó để ghi đè!
   > **Ảnh trên tường (không bắt buộc):** bỏ ảnh JPG 4:3 vào `assets/<id>/wall/` rồi thêm `"wall": [["a1.jpg", "a2.jpg"], ["b.jpg"]]`. Mỗi nhóm là một cảnh; mỗi lần mở trang, tối đa 16 cảnh được chọn ngẫu nhiên, mỗi cảnh một ảnh.
3. Chạy lệnh tạo ảnh & email (cần Python 3 và thư viện `pillow`):
   ```bash
   python build_assets.py
   ```
   Sau đó mở `email-preview.html` để xem trước!

> **Mẹo chỉnh nhanh trên web:** Mở `index.html?id=xuanhuy&edit=1` (hoặc nhấn `Ctrl+Shift+E`) để hiện khung chỉnh tên, số nến, lời chúc. Khi gửi cho người nhận, bỏ `&edit=1` đi để giữ trọn bất ngờ.

---

## Host miễn phí trên GitHub Pages (để chạy micro & gửi Gmail đẹp)

Micro trên trình duyệt **bắt buộc HTTPS**, và Gmail cần link ảnh HTTPS công khai để hiển thị GIF động & logo ITUS:

1. Tạo 1 repository trên GitHub (ví dụ `ITUS-Birthday`), upload `index.html`, `members.json`, `members-data.js` và thư mục `assets/` (có thể bỏ qua file ảnh gốc nặng).
2. Vào **Settings → Pages → Build and deployment**: chọn branch `main`, folder `/ (root)` rồi bấm **Save**.
3. Sau ~1 phút bạn sẽ có link dạng `https://<ten-github>.github.io/ITUS-Birthday`.
4. Điền link đó vào `"siteUrl"` trong `members.json` rồi chạy lại `python build_assets.py` (hoặc dán thẳng vào ô **Link web đã host** trong `email-preview.html`).

---

## Cách Copy & Gửi vào Gmail

1. Mở `email-preview.html` trên trình duyệt.
2. Chọn thành viên cần gửi (ví dụ `Xuân Huy (xuanhuy)`).
3. Kiểm tra ô **Link web đã host** đã hiện thông báo xanh **"Sẵn sàng!"**.
4. Bấm **Copy thiệp dán vào Gmail** → mở Gmail → Soạn thư mới → nhấn `Ctrl+V`.
5. Nếu **chưa kịp host ảnh**: sau khi dán vào Gmail, bấm **Tải ảnh GIF** và **Tải logo ITUS** rồi kéo thả `assets/<id>/email-polaroid.gif` và `assets/itus-logo.png` thay vào đúng khung ảnh là gửi được ngay.
