# OminiChat – Hộp thư chung dạng PWA

**Tiếng Việt** · [English](README.md)

Gom tin nhắn từ nhiều kênh (chat website, Facebook Messenger, Zalo OA) vào **một app**, giao diện kiểu Zalo, ưu tiên điện thoại, có phân quyền nhân viên. Cài lên điện thoại như app thật (PWA).

> Trạng thái: chạy được và có kiểm thử tự động. **Chưa thử với tài khoản Facebook / Zalo OA thật**, chưa triển khai HTTPS, giao diện điện thoại mới kiểm tra bằng đọc code (xem mục [Giới hạn](#giới-hạn-hiện-tại)).

## Chạy thử

Yêu cầu **Node.js ≥ 22.5** (dùng `node:sqlite`; phát triển trên Node 24).

```bash
npm install
npm start            # http://127.0.0.1:3000
npm test             # ratchet + kiểm thử end-to-end
npm run dev          # tự nạp lại khi sửa server
npm run icons        # sinh lại bộ icon + logo PWA
```

Lần chạy đầu tự tạo tài khoản `admin`; mật khẩu ngẫu nhiên nằm trong `data/admin-credentials.txt`
(**đổi mật khẩu rồi xóa file này**). Có thể đặt trước bằng biến môi trường `ADMIN_PASSWORD`.

Biến môi trường: `PORT`, `HOST` (mặc định `127.0.0.1`; `0.0.0.0` để truy cập trong LAN),
`BASE_URL` (URL công khai, dùng để hiển thị link webhook), `TRUST_PROXY=1` (khi chạy sau Nginx/Caddy), `DATA_DIR`.

## Đưa lên điện thoại

PWA **bắt buộc HTTPS** (trừ localhost). Triển khai lên VPS, đặt sau Caddy/Nginx có HTTPS, ví dụ Caddy:

```
chat.example.com {
  encode gzip
  reverse_proxy 127.0.0.1:3000
}
```

Chạy với `TRUST_PROXY=1 BASE_URL=https://chat.example.com`. Mở link trên điện thoại → "Thêm vào Màn hình chính".
Thông báo đẩy: Cài đặt → bật "Thông báo tin nhắn mới". iPhone cần iOS 16.4+ và phải cài vào Màn hình chính.
Server **chưa tự nén gzip**: nên bật nén ở proxy (như ví dụ trên).

## Phân quyền

| Vai trò | Quyền |
|---|---|
| Quản trị viên | Toàn quyền: nhân viên, kênh, tin nhắn mẫu, cài đặt tự động hóa, nhật ký, xem/giao mọi hội thoại |
| Quản lý | Xem mọi hội thoại, giao việc, soạn tin nhắn mẫu, quy tắc & macro, báo cáo |
| Nhân viên | Chỉ thấy hội thoại **được giao cho mình** hoặc **chưa giao thuộc kênh được cấp quyền** |

Số điện thoại khách có thể ẩn theo vai trò (Cài đặt → Tự động hóa); server che ở cả API, tìm kiếm và WebSocket.

## Kết nối kênh (Cài đặt → Kênh kết nối, chỉ Admin)

Chỉ dùng API chính thức để tài khoản không bị khóa.

- **Chat trên website**: dùng ngay. Link khung chat dạng `/w/<key>`, nhúng bằng `<iframe>` hoặc gửi cho khách.
- **Facebook Messenger (Page)**: tạo app Meta → thêm Messenger → Webhook URL = link hiển thị trong app,
  Verify Token = giá trị trong app; đăng ký sự kiện `messages`; dán Page Access Token và App Secret.
  Lưu ý cửa sổ trả lời 24 giờ (có thể kéo dài 7 ngày bằng thẻ Human Agent, chỉ cho nhân viên trả lời tay). App chưa cảnh báo khi hết cửa sổ.
- **Zalo OA**: tạo ứng dụng Zalo OA → Webhook URL = link hiển thị trong app (sự kiện `user_send_text`);
  dán OA Access Token, App ID, OA Secret Key. Access Token của Zalo hết hạn định kỳ, cần làm mới.
- WhatsApp, Line, Kakao, Instagram, TikTok: chưa có connector. Thêm trong `server/channels.js`
  (nhận webhook → `receiveInbound`, gửi → `sendOut`).

## Tính năng

**Hộp thư**
- Danh sách hội thoại có bộ lọc (Cần trả lời / Chưa đọc / Của tôi…), **ghim**, **hoãn** (1 giờ, 3 giờ, sáng mai, 3 ngày), đánh dấu chưa đọc, vuốt trên cảm ứng, chuột phải hoặc nhấn giữ để mở menu.
- **Tìm kiếm** không phân biệt dấu (`ngoc` khớp `Ngọc`, `d` khớp `đ`): theo khách / số điện thoại và theo **nội dung tin nhắn** bằng chỉ mục toàn văn SQLite FTS5 (1–6 ms trên ~118.000 tin), cộng thanh tìm trong hội thoại đang mở. Khớp theo từ liền nhau, từ cuối khớp tiền tố.
- Khung chat: cuộn tới đâu tự tải thêm tin cũ (chỉ chèn đoạn mới, không dựng lại cả danh sách), nút "xuống tin mới nhất" kèm số tin mới, gửi tin xong luôn xuống đáy, gộp các dòng hệ thống liên tiếp, cuộn bằng **chuột giữa** (máy tính).
- Soạn tin: máy tính hai hàng (thanh công cụ + ô nhập), điện thoại một hàng; gõ `/` để chọn tin mẫu; dán ảnh/kéo thả tệp; **xem trước liên kết** khi dán link (và trong bong bóng).

**Tin nhắn**
- Menu tin (chuột phải / nhấn giữ): Trả lời, Chuyển tiếp, Sao chép, Ghim, Chuyển thành ghi chú nội bộ, Xem chi tiết, Sửa, Thu hồi. Nút ba chấm / trả lời / chuyển tiếp hiện khi rê chuột; nút 👍 để thả cảm xúc (chỉ nội bộ, không gửi sang kênh).
- **Ghim nhiều tin** (tối đa 5): thanh ghim dưới tiêu đề, danh sách nổi "+N ghim", **Bảng tin hội thoại** (Tất cả / Tin ghim / Ghi chú).
- **Sửa / thu hồi tin đã gửi:** chỉ kênh website, khi khách chưa nhận và trong thời gian cho phép (mặc định sửa 15 phút, thu hồi 10 phút). Facebook / Zalo OA chưa có API chính thức được xác minh nên không bật.
- Dưới tin của nhân viên có dòng **"Được gửi bởi <tên>"** (chỉ nội bộ, khách không thấy).

**Khách hàng (bảng thông tin bên phải)**
Giai đoạn (mới / báo giá / đã cọc / chốt / không chốt), thông tin chuyến đi, ghi chú nội bộ, nhãn, nhắc việc gọi lại, booking (xuất CSV), thao tác nhanh (macro), hội thoại cùng số điện thoại ở kênh khác.

**Tự động hóa & quản trị** (Cài đặt)
- Tự chia vòng tròn cho nhân viên online + "Sẵn sàng" + chưa đủ tải; tin chào; tin ngoài giờ; cảnh báo SLA cho quản lý; quy tắc từ khóa → gắn nhãn / đổi giai đoạn / giao việc; **macro** một chạm; biến trong tin mẫu `{tên khách}`, `{tên}`, `{sđt}`, `{nhân viên}`; webhook ra ngoài.
- Nhắc tên đồng nghiệp bằng `@tên_đăng_nhập` trong ghi chú; nhắc việc; báo cáo theo nhân viên (CSV); nhật ký hoạt động; sao lưu hằng ngày (`data/backups`, giữ 7 bản); xác thực 2 lớp (TOTP); trạng thái làm việc và "không làm phiền".
- Phím tắt máy tính: `J`/`K` chuyển hội thoại, `E` đóng/mở lại, `/` vào ô soạn, `Ctrl+K` tìm kiếm.

## Cấu trúc

```
server/   index.js (HTTP, WebSocket, webhook, widget) · core.js (nghiệp vụ, phân quyền, tìm kiếm)
          features.js (tự động hóa, quy tắc, nhắc việc, booking, báo cáo, 2FA, sửa/thu hồi, xem trước link)
          linkpreview.js (lấy tiêu đề/ảnh trang, chống SSRF) · channels.js (kết nối kênh)
          files.js (tải lên) · db.js (SQLite + FTS5) · push.js (Web Push)
public/   index.html · app.js (lõi giao diện) · features.js (giao diện tính năng nghiệp vụ) · app.css · tokens.css
          sw.js (service worker) · widget.* (khung chat cho khách) · icon-set.js (sinh tự động) · icons/
scripts/  smoke-test.js (45 kiểm tra end-to-end) · check-*.js (ratchet) · build-icons.js
data/     chat.db, uploads/, backups/, vapid.json — KHÔNG commit, nhớ sao lưu
```

Không có bước build: giao diện là JS thuần. `features.js` là script thứ hai, dùng chung biến toàn cục của `app.js`.
**Khi sửa file trong `public/`, tăng `VERSION` trong `public/sw.js`** để trình duyệt nạp bản mới (service worker cache).

## Bảo mật đã có

Mật khẩu băm scrypt · cookie HttpOnly/SameSite · chặn CSRF theo Origin (cả WebSocket) · giới hạn thử mật khẩu / gửi / tải lên ·
xác minh chữ ký webhook Facebook/Zalo · bí mật kênh bị che khi trả ra giao diện · CSP, `nosniff`, chặn nhúng khung ·
tệp tải lên kiểm tra đuôi + chữ ký tệp · khóa nhân viên thu hồi phiên ngay · webhook ra ngoài và xem trước link chặn địa chỉ nội bộ (SSRF) ·
CSV chống chèn công thức · nội dung người dùng luôn đi qua `textContent` (không `innerHTML`).

## Quy ước chất lượng (ratchet, chạy tự động trong `npm test`)

Mỗi ratchet có ngưỡng **0 vi phạm**; chỉ được giảm, không được tăng. Chạy riêng: `npm run check`.

| Ratchet | Quy tắc |
|---|---|
| `check-fields.js` | Mọi `input`/`textarea` phải có `id` hoặc `name` và `autocomplete`; cấm `<select>` gốc, dùng `dropdown()` của app |
| `check-icons.js` | Icon chỉ từ bộ Lucide qua `icon-set.js`; cấm SVG vẽ tay; từng icon khớp bản gốc trong `lucide-static` |
| `check-radius.js` | Bo góc chỉ dùng thang `--r-xs / --r-s / --r-m / --r-full` (chuẩn Windows 11: 8px khối lớn, 4px điều khiển) |
| `check-images.js` | Ảnh `loading="lazy"` phải có `width` và `height` (tránh giật bố cục) |

Cần icon mới: thêm tên Lucide vào `USED` trong `scripts/build-icons.js` rồi `npm run icons`.

## Giao diện

- Hai tầng màu: `--bg` (nền khung chat, trang) và `--panel` (tiêu đề, ô soạn, danh sách, bảng thông tin); sáng/tối theo thiết bị, đổi tay ở Cài đặt.
- Mobile (≤760px) có bố cục riêng kiểu Zalo: tab gạch chân, avatar lớn, thanh điều hướng dưới, menu thành bảng trượt từ dưới.
- Cookie đăng nhập đặt tên theo cổng (`sid_<PORT>`) để nhiều server chạy cùng `127.0.0.1` không đè phiên của nhau.

## Giới hạn hiện tại

- **Chưa thử với Facebook / Zalo OA thật**; chưa triển khai HTTPS (cần cho cài PWA và thông báo đẩy).
- Giao diện **điện thoại** (chạm, vuốt, nhấn giữ, bàn phím ảo) và chế độ tối chưa được kiểm tra trên thiết bị thật.
- Gửi ảnh/tệp ra Facebook/Zalo cần `BASE_URL` là HTTPS công khai; Zalo chỉ nhận/gửi ảnh, tệp khác gửi dưới dạng liên kết.
- Chưa cảnh báo hết cửa sổ trả lời của Messenger (24 giờ) / Zalo; chưa có thẻ Human Agent.
- Chưa làm: dịch tự động, gợi ý trả lời bằng AI, khảo sát hài lòng, ZNS, tin thoại, hàng đợi khi mất mạng, "phát hiện hai người cùng trả lời một khách".
- Số "chưa đọc" dùng chung cho cả đội. Cảm xúc chỉ nội bộ. Chưa có kiểm thử tự động cho giao diện.
- Xem trước link chưa chống được DNS rebinding (đổi IP giữa hai lần phân giải).

## Giấy phép bên thứ ba

Lucide Icons © Lucide Icons and Contributors, ISC License.
