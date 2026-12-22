# OminiChat – Hộp thư chung dạng PWA

**Tiếng Việt** · [English](README.md)

Gom tin nhắn từ nhiều kênh (chat website, Facebook Messenger, Zalo OA, Telegram) vào **một app**, giao diện kiểu Zalo, ưu tiên điện thoại, có phân quyền nhân viên. Cài lên điện thoại như app thật (PWA).

> Trạng thái: chạy được và có kiểm thử tự động. **Chưa thử đăng nhập kênh Facebook / Zalo OA / Telegram với dịch vụ thật** (cần địa chỉ HTTPS công khai), chưa triển khai HTTPS, giao diện điện thoại mới xem bằng trình duyệt máy tính thu hẹp (xem mục [Giới hạn](#giới-hạn-hiện-tại)).

## Chạy thử

Yêu cầu **Node.js ≥ 22.5** (dùng `node:sqlite`; phát triển trên Node 24).

```bash
npm install
npm start            # http://127.0.0.1:3000
npm run test:ui      # kiểm thử giao diện bằng Chrome/Edge có sẵn (chạy ẩn, dữ liệu tạm)
npm test             # ratchet + kiểm thử end-to-end
npm run dev          # tự nạp lại khi sửa server
npm run icons        # sinh lại bộ icon + logo PWA
npm run fonts        # chép lại phông chữ tự lưu từ node_modules (devDependencies)
npm run reset-password -- admin   # đặt lại mật khẩu từ máy chủ (khi admin bị khóa); in mật khẩu ngẫu nhiên mới
```

Lần chạy đầu tự tạo tài khoản `admin`; mật khẩu ngẫu nhiên nằm trong `data/admin-credentials.txt`
(**đổi mật khẩu rồi xóa file này**). Có thể đặt trước bằng biến môi trường `ADMIN_PASSWORD`.

Biến môi trường: `PORT`, `HOST` (mặc định `127.0.0.1`; `0.0.0.0` để truy cập trong LAN),
`BASE_URL` (URL công khai: link webhook và địa chỉ gọi lại OAuth), `TRUST_PROXY=1` (khi chạy sau Nginx/Caddy), `DATA_DIR`.
Tùy chọn, thông tin ứng dụng nền tảng (nếu không thì nhập trong app): `FB_APP_ID`, `FB_APP_SECRET`, `ZALO_APP_ID`, `ZALO_APP_SECRET`, `ZALO_OA_SECRET`.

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
Server tự nén gzip phần chữ và JSON; proxy có thể nén thêm (như ví dụ trên).

## Phân quyền

| Vai trò | Quyền |
|---|---|
| Quản trị viên | Toàn quyền: nhân viên, kênh, tin nhắn mẫu, cài đặt tự động hóa, nhật ký, xem/giao mọi hội thoại |
| Quản lý | Xem mọi hội thoại, giao việc, soạn tin nhắn mẫu, quy tắc & macro, báo cáo |
| Nhân viên | Chỉ thấy hội thoại **được giao cho mình** hoặc **chưa giao thuộc kênh được cấp quyền** |

Số điện thoại và email khách có thể ẩn theo vai trò (Cài đặt → Tự động hóa); server che ở cả API, tìm kiếm và WebSocket.

## Kết nối kênh (Cài đặt → Kênh kết nối, chỉ Admin)

Chỉ dùng API chính thức để tài khoản không bị khóa. Nút **Thêm kênh** hiện bảng chọn nền tảng (giống Bizfly Live): chọn nền tảng → được chuyển sang Facebook / Zalo để đăng nhập và đồng ý chia sẻ → quay lại tích chọn Trang / OA muốn nhận tin.

- **Chat trên website**: dùng ngay. Link khung chat dạng `/w/<key>`, nhúng bằng `<iframe>` hoặc gửi cho khách.
- **Facebook Messenger / Zalo OA, kiểu đăng nhập**: thiết lập một lần cho mỗi nền tảng. Tạo ứng dụng Meta (loại Business, thêm Messenger và Đăng nhập Facebook cho doanh nghiệp) hoặc ứng dụng Zalo (bật Official Account API), rồi dán **App ID / App Secret** (Zalo thêm OA Secret Key) vào app. Hộp thoại hiển thị sẵn *URL gọi lại OAuth* và *Webhook URL* để chép sang bảng điều khiển Meta / Zalo. Từ đó mỗi lần thêm Trang hoặc OA chỉ là đăng nhập. Cần **`BASE_URL` là HTTPS công khai**. Ứng dụng Meta/Zalo ở chế độ phát triển dùng được cho quản trị viên và người thử của chính ứng dụng; muốn người khác kết nối Trang của họ thì phải gửi duyệt (App Review). App đổi sang token Trang dài hạn của Facebook, đăng ký Trang nhận `messages`, và làm mới token Zalo mỗi 10 phút (refresh token của Zalo chỉ dùng một lần).
  Mọi Trang / OA của một ứng dụng dùng chung một webhook (`/webhook/facebook`, `/webhook/zalo`); kênh được tìm theo mã Trang / mã OA. Webhook Facebook chung bắt buộc chữ ký App Secret, webhook Zalo chung bắt buộc OA Secret Key (thiếu thì trả 403).
  Lưu ý cửa sổ trả lời 24 giờ (có thể kéo dài 7 ngày bằng thẻ Human Agent, chỉ cho nhân viên trả lời tay). Khung chat hiện thời gian còn lại (Zalo OA: 48 giờ miễn phí, tối đa 7 ngày); tin nhân viên gửi Messenger sau 24 giờ được gắn thẻ Human Agent (ứng dụng Meta phải được duyệt quyền này).
- **Telegram**: tạo bot bằng @BotFather, dán token; app kiểm tra bằng `getMe` rồi đăng ký webhook kèm secret token. Cần `BASE_URL` HTTPS công khai. Chỉ nhận chat riêng với bot.
- Cách thiết lập thủ công cũ (mỗi kênh một link webhook, dán token tay) vẫn dùng được cho các kênh Facebook / Zalo đã có.
- WhatsApp, Line, Kakao, Instagram, TikTok: chưa có connector. Thêm trong `server/channels.js`
  (nhận webhook → `receiveInbound`, gửi → `sendOut`).

## Ngôn ngữ và giao diện

- **Tiếng Anh (mặc định) và tiếng Việt.** Ngôn ngữ chọn ở trang đăng nhập (nút cờ) cũng là ngôn ngữ trong app; khung chat của khách theo ngôn ngữ trình duyệt của khách. Khóa văn bản là câu tiếng Việt: `tr('câu tiếng Việt', {tham_số})`, bản tiếng Anh nằm ở `public/i18n-en.js`. Lỗi do server trả được dịch ở trình duyệt. Thêm ngôn ngữ: thêm một từ điển và một mục vào `LANGS` trong `public/i18n.js`.
- **Cài đặt → Giao diện**: sáng / tối / tự động, màu chủ đạo (5), hình nền khung chat (6) và phông chữ (hệ thống, Inter, Be Vietnam Pro, Nunito, Lexend; tự lưu, giấy phép SIL OFL), kèm ngôn ngữ. Mỗi mục có khung xem trước và nút **Áp dụng** riêng. Lựa chọn lưu **trong trình duyệt này** (localStorage), không theo tài khoản.
- **Mỗi màn hình có địa chỉ riêng** (`/`, `/chat/<id>`, `/contacts`, `/overview`, `/settings`, `/settings/<trang>`): nút Quay lại của trình duyệt và liên kết đều dùng được, server trả cùng một trang cho các địa chỉ này.
- Trang đăng nhập: hiện/ẩn mật khẩu, "Giữ đăng nhập" (30 ngày; bỏ tick = cookie phiên, hết hạn sau 12 giờ), hướng dẫn quên mật khẩu, cảnh báo Caps Lock, lỗi theo từng ô, giới hạn đăng nhập sai (đếm trong bộ nhớ nên khởi động lại là xóa).

## Tính năng

**Hộp thư**
- Danh sách hội thoại có bộ lọc (Cần trả lời / Chưa đọc / Của tôi…), **ghim**, **hoãn** (1 giờ, 3 giờ, sáng mai, 3 ngày), đánh dấu chưa đọc, vuốt trên cảm ứng, chuột phải hoặc nhấn giữ để mở menu.
- Danh sách tải 60 hội thoại đầu, cuộn xuống tải thêm; số chưa đọc trên tiêu đề tính cả phần chưa tải, không phụ thuộc bộ lọc.
- **Cần trả lời** xếp khách chờ lâu nhất lên đầu và hiện thời gian chờ. Tin tự động (tin chào, ngoài giờ) và tin gửi lỗi **không tính là đã trả lời**.
- **Danh bạ**: mọi khách được phép xem (kể cả đã đóng hoặc đang hoãn), xếp theo chữ cái, tìm theo tên / số điện thoại / email / nhãn; bấm để xem thông tin khách rồi mở hội thoại.
- **Tìm kiếm** không phân biệt dấu (`ngoc` khớp `Ngọc`, `d` khớp `đ`): theo khách / số điện thoại và theo **nội dung tin nhắn** bằng chỉ mục toàn văn SQLite FTS5 (1–6 ms trên ~118.000 tin), cộng thanh tìm trong hội thoại đang mở. Khớp theo từ liền nhau, từ cuối khớp tiền tố.
- Khung chat: cuộn tới đâu tự tải thêm tin cũ (chỉ chèn đoạn mới, không dựng lại cả danh sách), nút "xuống tin mới nhất" kèm số tin mới, gửi tin xong luôn xuống đáy, gộp các dòng hệ thống liên tiếp, cuộn bằng **chuột giữa** (máy tính).
- Soạn tin: máy tính hai hàng (thanh công cụ + ô nhập), điện thoại một hàng; gõ `/` để chọn tin mẫu; dán ảnh/kéo thả tệp; **xem trước liên kết** khi dán link (và trong bong bóng).

**Tin nhắn**
- Menu tin (chuột phải / nhấn giữ): Trả lời, Chuyển tiếp, Sao chép, Ghim, Chuyển thành ghi chú nội bộ, Xem chi tiết, Sửa, Thu hồi. Nút ba chấm / trả lời / chuyển tiếp hiện khi rê chuột; nút 👍 để thả cảm xúc (chỉ nội bộ, không gửi sang kênh).
- **Ghim nhiều tin** (tối đa 5): thanh ghim dưới tiêu đề, danh sách nổi "+N ghim", **Bảng tin hội thoại** (Tất cả / Tin ghim / Ghi chú).
- **Sửa / thu hồi tin đã gửi:** kênh website (khi khách chưa nhận) và Telegram, trong thời gian cho phép (mặc định sửa 15 phút, thu hồi 10 phút). Facebook / Zalo OA chưa có API chính thức được xác minh nên không bật.
- **Tin thoại** (nhân viên và khách trên website, tối đa 3 phút; cần HTTPS và quyền micro; khung chat nhúng `<iframe>` cần thêm `allow="microphone"`).
- **Gửi lại khi mất mạng:** tin chưa gửi được giữ trong trình duyệt của nhân viên và tự gửi lại theo thứ tự, không tạo bản trùng.
- Khung chat của khách cũng giữ tin chữ chưa gửi được (làm mờ) và tự gửi lại, không tạo bản trùng.
- **Tiếp cận:** hộp thoại giữ tiêu điểm bàn phím, trình đọc màn hình đọc tin mới, chữ phụ đạt tương phản 4.5:1.
- Dưới tin của nhân viên có dòng **"Được gửi bởi <tên>"** (chỉ nội bộ, khách không thấy).

**Khách hàng (bảng thông tin)**
Chia thành các cụm, bấm để vào chi tiết: thông tin khách (tên, điện thoại, email, ghi chú), phân loại (người phụ trách, nhãn), giai đoạn và chuyến đi, booking (xuất CSV), nhắc việc, ghi chú nội bộ. Màn đầu còn có thao tác nhanh (macro) và hội thoại cùng số điện thoại ở kênh khác.

Khung chat website mời khách để lại tên / email / số điện thoại sau tin đầu tiên (**không bắt buộc**). Thông tin này chỉ điền vào ô còn trống; số khách tự nhập được đánh dấu **chưa xác minh** cho tới khi nhân viên xác nhận hoặc sửa.

**Tự động hóa & quản trị** (Cài đặt)
- **Khảo sát hài lòng** (mặc định tắt): đóng hội thoại website thì khách được mời chấm 1–5; điểm trung bình 30 ngày ở trang Tổng quan.
- Tự chia vòng tròn cho nhân viên online + "Sẵn sàng" + chưa đủ tải; tin chào; tin ngoài giờ; cảnh báo SLA cho quản lý; quy tắc từ khóa → gắn nhãn / đổi giai đoạn / giao việc; **macro** một chạm; biến trong tin mẫu `{tên khách}`, `{tên}`, `{sđt}`, `{nhân viên}`; webhook ra ngoài.
- Nhắc tên đồng nghiệp bằng `@tên_đăng_nhập` trong ghi chú; nhắc việc; báo cáo theo nhân viên (phản hồi đầu và thời gian chờ mỗi lượt, CSV); nhật ký hoạt động; sao lưu hằng ngày (`data/backups`, giữ 7 bản); xác thực 2 lớp (TOTP); trạng thái làm việc và "không làm phiền".
- Phím tắt máy tính: `J`/`K` chuyển hội thoại, `E` đóng/mở lại, `/` vào ô soạn, `Ctrl+K` tìm kiếm.

## Cấu trúc

```
server/   index.js (HTTP, WebSocket, webhook, widget) · core.js (nghiệp vụ, phân quyền, tìm kiếm)
          connect.js (kết nối Facebook / Zalo bằng đăng nhập, làm mới token, thông tin ứng dụng nền tảng)
          features.js (tự động hóa, quy tắc, nhắc việc, booking, báo cáo, 2FA, sửa/thu hồi, xem trước link)
          linkpreview.js (lấy tiêu đề/ảnh trang, chống SSRF) · channels.js (kết nối kênh)
          files.js (tải lên) · compress.js (nén gzip) · db.js (SQLite + FTS5) · push.js (Web Push)
public/   index.html · app.js (lõi giao diện) · features.js (giao diện tính năng nghiệp vụ) · app.css · tokens.css
          i18n.js + i18n-en.js (ngôn ngữ) · fonts.css + fonts/ (phông tự lưu, sinh tự động) · flags/
          sw.js (service worker) · widget.* (khung chat cho khách) · icon-set.js (sinh tự động) · icons/
scripts/  smoke-test.js (57 kiểm tra end-to-end) · ui-test.js (18 kiểm tra giao diện) · check-*.js (ratchet) · build-icons.js · build-fonts.js · reset-password.js
data/     chat.db, uploads/, backups/, vapid.json — KHÔNG commit, nhớ sao lưu
```

Không có bước build: giao diện là JS thuần. `features.js` là script thứ hai, dùng chung biến toàn cục của `app.js`.
**Khi sửa file trong `public/`, tăng `VERSION` trong `public/sw.js`** để trình duyệt nạp bản mới (service worker cache).

## Bảo mật đã có

Mật khẩu băm scrypt · cookie HttpOnly/SameSite · chặn CSRF theo Origin (cả WebSocket) · giới hạn thử mật khẩu / gửi / tải lên ·
xác minh chữ ký webhook Facebook/Zalo (bắt buộc ở webhook dùng chung), secret token của Telegram · state OAuth dùng một lần, hết hạn sau 10 phút và gắn với admin đã bắt đầu · App Secret và token nền tảng không bao giờ trả lại trình duyệt (bị che) · bí mật kênh bị che khi trả ra giao diện · CSP, `nosniff`, chặn nhúng khung ·
tệp tải lên kiểm tra đuôi + chữ ký tệp · khóa nhân viên thu hồi phiên ngay · webhook ra ngoài và xem trước link chặn địa chỉ nội bộ (SSRF) ·
CSV chống chèn công thức · nội dung người dùng luôn đi qua `textContent` (không `innerHTML`).

## Quy ước chất lượng (ratchet, chạy tự động trong `npm test`)

Mỗi ratchet có ngưỡng **0 vi phạm**; chỉ được giảm, không được tăng. Chạy riêng: `npm run check`.

| Ratchet | Quy tắc |
|---|---|
| `check-fields.js` | Mọi `input`/`textarea` phải có `id` hoặc `name` và `autocomplete`; cấm `<select>` gốc, dùng `dropdown()` của app |
| `check-icons.js` | Icon chỉ từ bộ Lucide qua `icon-set.js`; cấm SVG vẽ tay; từng icon khớp bản gốc trong `lucide-static` |
| `check-radius.js` | Bo góc chỉ dùng thang `--r-xs / --r-s / --r-m / --r-full` (chuẩn Windows 11: 8px khối lớn, 4px điều khiển). `--r-m` chỉ dành cho bề mặt cấp trên trong danh sách cho phép; khối nằm trong thẻ dùng `--r-s` để các góc bo đồng tâm |
| `check-font.js` | Cỡ chữ chỉ dùng thang `--fs-*` trong `tokens.css`, không ghi số px trực tiếp |
| `check-css.js` | `app.css` phải cân bằng ngoặc và còn đủ quy tắc khung chính (từng có lần xóa nhầm một dòng quy tắc làm cả trang cuộn) |
| `check-contrast.js` | Chữ phụ đạt tương phản ≥ 4.5:1 trên các nền chính (sáng và tối) và lời chào ở khung chat khách |
| `check-images.js` | Ảnh `loading="lazy"` phải có `width` và `height` (tránh giật bố cục) |
| `check-i18n.js` | Mọi chuỗi tiếng Việt trong `public/*.js` phải đi qua `tr()`, mọi khóa phải có bản dịch tiếng Anh, và mọi lỗi tiếng Việt do server trả đều phải có bản dịch. Dòng có `// i18n-ok` được miễn |

Chú thích trong mã viết bằng **tiếng Anh**. Chuỗi giao diện vẫn dùng câu tiếng Việt làm khóa dịch.

Cần icon mới: thêm tên Lucide vào `USED` trong `scripts/build-icons.js` rồi `npm run icons`.

## Giao diện

- Hai tầng màu: `--bg` (nền khung chat, trang) và `--panel` (tiêu đề, ô soạn, danh sách, bảng thông tin); mặc định sáng/tối theo thiết bị; màu chủ đạo, hình nền khung chat và phông chữ đặt ở Cài đặt → Giao diện (màu suy ra từ `--blue` bằng `color-mix`).
- Mobile (≤760px) có bố cục riêng kiểu Zalo: tab gạch chân, avatar lớn, thanh điều hướng dưới, menu thành bảng trượt từ dưới.
- Cookie đăng nhập đặt tên theo cổng (`sid_<PORT>`) để nhiều server chạy cùng `127.0.0.1` không đè phiên của nhau.

## Giới hạn hiện tại

- **Kết nối kênh bằng đăng nhập Facebook / Zalo / Telegram chưa thử với dịch vụ thật**: kiểm thử dùng bản giả. Cần địa chỉ HTTPS công khai và, với người ngoài ứng dụng của bạn, phải qua duyệt ứng dụng của Meta / Zalo. Chưa triển khai HTTPS (cũng cần cho cài PWA và thông báo đẩy).
- Giao diện **điện thoại** (chạm, vuốt, nhấn giữ, bàn phím ảo) và chế độ tối chưa được kiểm tra trên thiết bị thật.
- Chỉ có tiếng Anh và tiếng Việt. Lựa chọn giao diện lưu theo trình duyệt. Số lần sai mật khẩu đếm trong bộ nhớ (khởi động lại là xóa). Các màu cam, tím, hồng mới xem lướt ở chế độ tối.
- Gửi ảnh/tệp ra Facebook/Zalo cần `BASE_URL` là HTTPS công khai; Zalo chỉ nhận/gửi ảnh, tệp khác gửi dưới dạng liên kết.
- Thẻ Human Agent của Messenger chưa được Meta duyệt và chưa gửi thử thật.
- Sửa/thu hồi trên Telegram và tin thoại chưa thử với dịch vụ, micro thật.
- Chưa làm: dịch tự động, gợi ý trả lời bằng AI, ZNS, "phát hiện hai người cùng trả lời một khách".
- Số "chưa đọc" dùng chung cho cả đội. Cảm xúc chỉ nội bộ. Kiểm thử giao diện mới phủ các luồng chính, chưa phủ ghi âm và khảo sát.
- Khung chat khách không xếp hàng ảnh, tệp, tin thoại khi mất mạng (tin thoại vừa ghi sẽ mất). Số "chưa đọc" chỉ tính trong 1.000 hội thoại mới nhất.
- Xem trước link chưa chống được DNS rebinding (đổi IP giữa hai lần phân giải).

## Giấy phép bên thứ ba

Lucide Icons © Lucide Icons and Contributors, ISC License.

Phông chữ (tự lưu trong `public/fonts/`, giấy phép ở `public/fonts/licenses/`): Inter, Nunito, Lexend và Be Vietnam Pro, đều theo SIL Open Font License 1.1, lấy qua Fontsource. Hai ảnh cờ trong `public/flags/` do dự án tự vẽ.
