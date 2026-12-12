# Euler trên VPS: kiểm tra giao tín hiệu, chưa tự thu bình luận

Dành cho app **dkhlx-management / staging** hiện có trên Coolify. Bản này chỉ xác
thực thông báo Euler và hiển thị giờ nhận, tên/kiểu trường, hoặc lý do từ chối gần
nhất cho Admin. Không dùng API Key, không mở kết nối TikTok, không tạo phiên/lead,
không sửa schema SQLite, không có migration cho tính năng này. Biên nhận trong bộ
nhớ sẽ mất khi app restart. Nút **Kết nối** hiện tại không đổi.

## Bắt đầu

1. Xác minh Go/No-Go và chi phí theo [runbook DKHLX](DEPLOY.md#staging-trên-vps-oracle-arm64-qua-coolify-self-hosted).
   Ghi lại **SHA đang chạy thực tế** để quay lui và xác nhận mount **/data**,
   **/backups**, bản sao hiện có, không có phiên LIVE, đủ chỗ cho build/rollback.
   Dùng đúng app staging hiện có; không tạo VPS, app, volume, port hoặc domain mới.
   Nếu chi phí/quyền sử dụng chưa rõ thì dừng trước khi deploy.
2. Coolify → app staging → **Configuration → Environment Variables**, phần chạy
   chính của app, không phải Preview: thêm `EulerWebhook__Enabled=true` và
   `EulerWebhook__Secret` = **Webhook Secret** của tài khoản tạo alert trong
   Euler Dashboard. Bật **Runtime**, không bật **Buildtime**. Nếu có tùy chọn
   Is Literal, dùng khi lưu secret để giữ đúng từng ký tự, không bọc bằng dấu
   nháy. Không dán API Key, không gửi secret qua chat. Khóa demo PC bị từ chối.
3. **Git Source**: chọn nhánh thử nghiệm PR và ghim **commit SHA** bàn giao,
   hoặc dùng SHA đã merge nếu PR đã được duyệt/merge sau này. Kiểm tra auto-deploy
   đang tắt, giữ nguyên Dockerfile, port nội bộ và mounts, rồi bấm **Deploy**.
   Đây là mã mới nên không chỉ Restart container cũ. Chờ Healthy, đăng nhập,
   mở **TikTok LIVE → Euler Stream · Chỉ nhận tín hiệu → Kiểm tra tín hiệu Euler**.
4. Trong **Euler Alert** của một kênh được phép thử, đổi **Alert Target** từ
   địa chỉ tạm sang `https://managed.daotaolaixe.ggff.net/api/intake/euler/live`.
   Nếu giao diện không cho sửa URL, tạo Target mới **trong Alert cũ** khi đã
   biết đúng alert của kênh, xác nhận target mới rồi bỏ target tạm; không cần
   tạo thêm Alert. Không thêm đăng nhập tương tác ở callback; giữ nguyên chính
   sách bảo vệ Admin và các đường dẫn còn lại. Nếu Cloudflare Access/WAF đang
   chặn, xác minh riêng đúng POST callback theo chính sách đã duyệt, không gỡ
   bảo vệ toàn domain.
5. Bấm [Test alert target](https://www.eulerstream.com/docs/api/tiktok-live-alert-targets)
   một lần, rồi mở lại **Kiểm tra tín hiệu Euler**. Cần thấy **Đã xác thực chữ ký**
   với giờ mới; HTTP 200 trên Euler **chưa đủ**. Lỗi thiếu chữ ký, không khớp khóa,
   sai loại nội dung hoặc quá 64 KB sẽ hiện lý do ở màn hình Admin khi đúng
   request đã vào app. Nếu không có biên nhận lẫn lý do, kiểm tra đường dẫn,
   HTTPS, luật proxy/Cloudflare và đúng SHA; đừng xoay khóa vội.
6. Khi có người LIVE thử, không bấm Test lần nữa: đối chiếu thời gian tín hiệu
   mới và danh sách tên trường/kiểu. Test API và thông báo LIVE thật có thể khác
   nhau. Không gửi khóa, raw body hoặc dữ liệu người dùng. Chưa bật tự thu ở bản này.

**Quay lui:** Tắt `EulerWebhook__Enabled` và áp dụng lại runtime; nếu cần quay
mã thì chọn đúng SHA đã lưu ở bước 1. Không xóa volume, không chạy restore và
không chạy `migrate-live-replay` cho thay đổi webhook. Gỡ target thử tại Euler
nếu dừng pilot; giữ nút **Kết nối** để vận hành như trước.

**Kiểm thử:** `python3 tests/euler_live_receipt.py` trên Release với SQLite tổng hợp;
nguồn Euler thật, Coolify/HTTPS và Docker ARM64 chưa kiểm chứng bởi bộ test này.
Chữ ký HMAC được mô tả tại [Euler](https://www.eulerstream.com/docs/sign-server/live-alerts#validating-webhook-requests).

## Bật tự kết nối cho đúng một kênh sau khi đã nhận LIVE thật

- Dùng app staging và URL callback hiện có, không tạo target mới, không đổi secret,
  không mở thêm port. Giữ nguyên `EulerWebhook__Enabled=true` và secret đã kiểm tra.
- Chỉ cần thêm một biến **Runtime**: `EulerWebhook__AutoConnect=true`.
  Không dùng `EulerWebhook__Channels`; danh sách cũ không tự bật các kênh.
  Mở **TikTok LIVE → Kênh TikTok**: **Thêm kênh**, **Cho phép nhận**, rồi
  **Bật tự kết nối** ở từng hàng cần thử. Thêm/bật/tắt/sửa/xóa không cần chỉnh
  Coolify hoặc restart. Nếu kênh đã có lịch sử, có khách liên kết hoặc kết nối
  đang chạy, chỉ sửa tên hiển thị; tạo kênh mới khi chuyển sang tài khoản khác.
  **Xóa kết nối** lưu trữ kênh và giữ phiên/bình luận cũ; khôi phục vẫn để auto tắt.
  **Tắt tự kết nối** không ngắt bộ thu được mở thủ công.
- Mỗi username cần một **Alert** riêng trong Euler, cùng URL Alert Target của
  DKHLX. Các nút trong DKHLX không tạo/xóa Alert từ phía Euler. Kiểm tra hạn mức
  tài khoản trước khi thêm kênh. Nếu bỏ hẳn một kênh, dọn Alert tương ứng trong Euler.
- Giữ nguyên `Live__Mode=ApprovedImport` nếu app đã được cấp quyền thu bình luận.
  Không tự đổi mode chỉ vì webhook hoạt động. Cài đặt từng kênh nằm trong
  `/data/euler-channels.v1.json` trên volume hiện có, được giữ khi redeploy một
  replica. File không có khóa/mật khẩu. Khi sao lưu ngoài VPS, lưu file này cùng
  bộ backup app (lệnh backup SQLite không bao gồm file). Nếu file mất/hỏng,
  hệ thống không tự kết nối; phục hồi bản đã kiểm tra hoặc cấu hình lại rõ ràng.
- Ghim SHA phát hành trên cùng nhánh thử và **Deploy** như trên; không migration.
  Mở **TikTok LIVE → Euler Stream · Tự kết nối LIVE → Kiểm tra tín hiệu Euler**.
  Dùng **một tài khoản thử/bình luận giả**, không bấm **Kết nối**. Khi mở LIVE,
  DKHLX cần báo đã gửi lệnh nối, rồi trạng thái kênh chuyển **Đang live**; khi
  kết thúc cần ngắt đúng phòng, giữ bình luận và ghi thời điểm kết thúc. Thử hai
  phiên liên tiếp trước khi thêm kênh khác.
- Tín hiệu **Test alert target** có ghi chú thử nghiệm và bị bỏ qua; không dùng
  nó thay cho LIVE thật. Webhook phải có chữ ký, chuyển trạng thái, kênh khớp
  allowlist và mã phòng đã xác nhận. Một mã phòng không khớp phòng mà bộ thu
  quan sát được không được phép ghi bình luận. Nếu tín hiệu kết thúc thiếu
  mã phòng, không ngắt một phiên khác: chờ tín hiệu hết LIVE từ bộ thu hoặc kiểm
  tra thủ công. Lỗi nối chỉ được thử tối đa 3 lần cho phiên tự động; không dò
  kênh định kỳ. Hết LIVE từ bộ thu cũng dừng kết nối lại.
- Mất cửa sổ trước thời điểm kết nối không khôi phục bình luận đã bỏ lỡ. Không
  tự khôi phục bộ thu giữa phiên sau restart; dùng nút **Kết nối** dự phòng.
  Tắt `EulerWebhook__AutoConnect` để quay về chế độ chỉ nhận, giữ target và khóa.
  Không đổi/xóa SQLite, tenant, billing hoặc dịch vụ khác.
- Kiểm thử bổ sung: `node --test tests/live-worker.test.mjs`,
  `python3 tests/euler_live_autoconnect.py`. Mẫu tổng hợp kiểm tra start/stop,
  hai kênh, phòng sai, retry, Test, và không ngắt luồng bật thủ công. Không thay
  cho nghiệm thu phiên thật sau deploy.

## Tự tạo và xóa Alert qua API từ màn Kênh TikTok

Trên Coolify, thêm hai biến **Runtime**: `EulerAlerts__Manage=true` và
`EulerAlerts__ApiKey` (API Key có quyền quản lý Alert). **Giữ nguyên**
`EulerWebhook__Secret` để xác thực tín hiệu đến; hai khóa không thay thế nhau.
Có thể đặt `EulerAlerts__AccountId` để khóa phạm vi một tài khoản. Callback mặc
định là `https://managed.daotaolaixe.ggff.net/api/intake/euler/live`; nếu dùng
host DKHLX khác thì phải cấu hình `EulerAlerts__WebhookUrl` bằng URL cố định đã
được duyệt. Không dùng Quick Tunnel. Mặc định tính năng quản lý Alert tắt.
Không cần PowerShell trên VPS và không đổi schema SQLite.

- **Thêm kênh:** DKHLX lưu kênh rồi kiểm tra tài khoản/hạn mức, tìm Alert qua API,
  tạo Alert API và Target nếu cần. Kênh mới vẫn tắt tự thu cho đến khi được
  bật riêng. Nếu Euler lỗi, kênh vẫn nằm trong DKHLX và màn hình báo rõ chưa
  đồng bộ. Chọn **Đồng bộ Alert** để kiểm tra lại, không thêm lại kênh.
- **Kênh đang có:** dùng **Đồng bộ Alert**. Alert có sẵn trỏ đúng callback được
  dùng lại, không nhận quyền sở hữu. Alert read-only hoặc trỏ chỗ khác không bị
  tự sửa. Kiểm tra Dashboard/script cũ nếu cần dọn Alert thủ công.
- **Xóa kết nối:** chỉ xóa Alert do bản DKHLX này tạo và xác minh không có Target
  của hệ thống khác. Euler phải xác nhận Alert đã biến mất trước khi lưu trữ
  kênh; lỗi xóa không làm mất kênh hoặc lịch sử. Alert có sẵn từ script/Dashboard
  được giữ nguyên. Nếu kết quả tạo trước bị mất, DKHLX kiểm tra danh sách trước
  và không gửi lại một lệnh tạo không biết kết quả.
- Sao lưu `/data/euler-alerts.v1.json` cùng bộ backup server (ngoài tệp backup
  SQLite). Chỉ chứa ID/trạng thái quản lý; không chứa API Key hoặc webhook
  secret. Không chỉnh file này bằng tay khi app đang chạy.
- Thử với **một kênh được phép** và còn suất. Đối chiếu **Đã đồng bộ** trong
  DKHLX, mở phiên LIVE thử để xác minh biên nhận, rồi thử xóa trên kênh thử.
  Không tự nâng gói. [API Alert](https://www.eulerstream.com/docs/api/tiktok-live-alerts)
  · [API Target](https://www.eulerstream.com/docs/api/tiktok-live-alert-targets).

`python3 tests/euler_managed_alerts.py` chạy qua API Euler giả lập trên loopback;
không tạo, xóa hoặc truy cập Alert thật.

### Đối chiếu webhook Test và LIVE

Nếu một lần LIVE có chữ ký đúng nhưng hệ thống hiển thị tín hiệu Test, **không bỏ chặn tín hiệu Test chỉ vì LIVE thật cũng có trường `_note`**. Khi được duyệt thử trên staging, bật tạm `EulerWebhook__CompareReceipts=true` và dùng cùng đích để đối chiếu theo thứ tự: Test khi kênh không LIVE, bắt đầu LIVE thử, rồi kết thúc phiên. Không bấm Kết nối thủ công trong đợt đối chiếu. Admin đọc trường `diagnostics` tại `/api/admin/live/euler-receipt`. Tối đa 12 sự kiện có chữ ký gần nhất trong 30 phút có thể xem, chỉ trong bộ nhớ; không đọc lưu nguyên văn chú thích, mã phòng, tên kênh, bình luận hay bí mật. Tắt cấu hình sau khi đối chiếu. Tùy chọn này không thay đổi quyết định kết nối, không thêm polling và không cần migration. Chỉ sửa nhận diện khi có dấu hiệu đủ phân biệt; nếu mẫu vẫn trùng, xác minh bằng trạng thái phòng từ nguồn độc lập trước khi cân nhắc sửa.
