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
