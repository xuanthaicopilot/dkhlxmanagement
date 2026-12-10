# Kho tri thức GPLX: hướng dẫn cho người vận hành

**Phạm vi:** quản trị kiến thức nội bộ trên SQLite và tạo **bản nháp** cho nhân viên trong Lead 360. Nhập dữ liệu ≠ xác minh pháp lý ≠ xuất bản ≠ gửi khách. Không dùng nhánh này để tự gửi TikTok/Zalo. Kho trống hoặc không đủ chứng cứ phải trả về cần rà soát; đây là kết quả đúng.

## Chạy lần đầu trong staging riêng

1. Dừng tiến trình ghi, checkpoint SQLite và tạo bản sao **toàn bộ** cơ sở dữ liệu trước khi thử migration Lead Intelligence v1.2 và khởi tạo KB. Xem tài liệu backup của dự án. Ghi nhận build, cấu hình, schema, checksum và quyền truy cập. Không commit DB, API cookie, gói nhập hoặc văn bản rà soát nội bộ.
2. Chạy bản Release sau v1.2 với `LEGAL_KB_ENABLED=true`, `CARE_COPILOT_ENABLED=true` và `LEAD_SCORING_ENABLED=true`. Hai người dùng Admin khác nhau thực hiện xác minh và phê duyệt. Vào Leads → Kho tri thức GPLX → khởi tạo. API quản trị cùng nguồn: `/api/admin/legal-kb`, phiên đăng nhập + CSRF; quyền API không phụ thuộc việc ẩn nút.
3. Chuẩn bị gói ở **ngoài git checkout**, với Python 3.9 trở lên: `python3 tools/legal_kb_import.py --source-dir <thu-muc-noi-bo> --out <goi-moi.json> --report <bao-cao-moi.json>`. Kiểm tra báo cáo, SHA-256 của từng đầu vào, slug trùng/thiếu, 173 mục, 60 văn bản, danh sách theo dõi, 97 review / 76 quarantine ban đầu. Sửa đầu vào rồi chạy lại khi đối soát lỗi; không chỉnh tay số tổng. Các b1–b14 là ghi chú sửa, không phải bài mới.
4. Với cùng một JSON, chạy POST `/import?dryRun=true` trước; chỉ sau đối soát mới chạy `/import?dryRun=false`. Gọi lại với gói không đổi không tạo lại phiên bản. Kiểm tra `/items`, `/sources`, lịch sử từng slug và **0 bài Published** sau lần nhập đầu tiên. 55 mục chưa kiểm chứng vẫn có hồ sơ nội bộ, không tham gia trả lời khách. Các nhãn rà soát, kể cả DUNG, không phải giấy phép xuất bản. Khi nhập gói khác, kiểm tra số mục/nguồn thay đổi ở dry-run. Mục đã sửa sẽ được đưa lại vào hàng rà soát/cách ly, đình chỉ bản đang xuất bản và hủy nháp liên quan. Nếu bản ghi nguồn nhập đổi, phải xác minh lại nguồn, các bài chịu ảnh hưởng và lập nháp mới. Lần đầu yêu cầu đúng phân bổ đã đối soát. Gói hiệu chỉnh sau đó phải giữ bộ slug, mã nguồn và trạng thái gốc theo từng slug, đồng thời khai báo đúng tổng theo phán định mới; dry-run từ chối số tổng sai. Công cụ tạo gói CLI ở bước 3 dành cho bộ hồ sơ ban đầu.
5. Đăng ký/đối chiếu nguồn với **bản gốc chính thống**: đúng số văn bản, điều/khoản, phạm vi, ngày có hiệu lực, trích đoạn nguyên văn và URL. Một URL .gov.vn hoặc trích đoạn khớp chữ không chứng minh hai văn bản tương đương. Tuyệt đối không biến tài liệu yếu, lệ phí dịch vụ của trung tâm hay lộ trình dự thảo thành quy định hiện hành.
6. Chọn một bài → tạo phiên bản rà soát với từng khẳng định, câu hỏi, dịch vụ/khu vực, nguồn, điều khoản, trích dẫn và thời hạn. Xác minh → Admin thứ hai phê duyệt → xuất bản riêng. Ngày đầu có hiệu lực được tính, ngày kết thúc không được tính (ngày Việt Nam). Nếu còn điều kiện, phụ thuộc, xung đột hoặc ngoại lệ, đừng xóa chúng để vượt kiểm tra: giữ lại để chuyên viên xử lý.
7. Với lead được phân quyền, xác nhận liên kết hội thoại/inbound và đồng ý đúng **kênh + mục đích**. Có SĐT không tự cấp quyền Zalo. Dùng câu hỏi đã duyệt ở hàng đợi chăm sóc; xem nguồn rồi lưu nháp. Nếu có nhiều kết quả phù hợp hoặc nguồn thay đổi, dừng lại và xác minh. Thu hồi xuất bản/nguồn khi phát hiện sai. Bản nháp cũ là lịch sử nội bộ, không phải quyền tiếp tục gửi và không nên chép thủ công cho khách.

## Hoàn tác

Tắt Care Copilot để ngừng cung cấp tư vấn, rồi tắt cờ KB để ngừng truy cập quản trị. **Chỉ tắt cờ KB trong khi Care còn bật có thể chọn lại chế độ snapshot cũ**; không coi đây là cách đình chỉ mọi tư vấn. Tắt cờ không xóa bảng hay dữ liệu. Nếu phải hoàn nguyên dữ liệu, ngừng mọi writer trước. Kiểm tra bản sao trong một thư mục mới trước khi thay DB: `PRAGMA integrity_check`, số mục/phiên bản, nguồn, lịch sử và bản nháp; thử đăng nhập/tra lại với cấu hình tương ứng. Khôi phục toàn DB cũng hoàn tác các thay đổi lead/hội thoại sau thời điểm backup. Không chép riêng file .db đang mở hoặc xóa WAL thủ công. Bản sao DB không bảo toàn các file nguồn nhập, cấu hình, secret, khóa bảo vệ phiên hay quyền máy chủ. Chưa nghiệm thu phục hồi sự cố production cho bản phát hành này.

## Đối chiếu phạm vi thiết kế (0–18)

| Mốc | Có trong lát cắt hiện tại | Giới hạn / việc vận hành còn lại |
|---|---|---|
|0 Khảo sát|Bám v1.2, SQLite, Care có sẵn|Không đổi DB hay triển khai production|
|1 Mô hình|Nguồn, revision, article/version, claim, audit/import|Không phải đồ thị pháp lý tổng quát|
|2 Nhập|Đối soát gói cố định; dry run; idempotency|Không nhận mọi định dạng tài liệu; nguồn thật ở ngoài Git|
|3 Khắc phục nội dung|Sửa bằng revision, giữ bản gốc và lý do|Từng khẳng định cần người rà soát; không tuyên bố đã xác minh 173 bài|
|4 Hiệu lực|Ngày UTC+7, trạng thái và revision nguồn; chặn điều kiện chưa giải quyết|Không diễn giải tự động điều khoản chuyển tiếp|
|5 Quy trình|Rà soát → xác minh → phê duyệt → xuất bản; thu hồi|Cần ít nhất hai Admin độc lập|
|6 Giao diện|Workbench quản trị và lịch sử|Chưa chứng nhận khả năng tiếp cận đầy đủ|
|7 Tìm kiếm|Tra khớp câu đã duyệt, phạm vi dịch vụ/khu vực|Không tìm kiếm ngữ nghĩa hoặc tự suy diễn|
|8 API|Quản trị tách endpoint tra cứu theo lead|Không API trả lời công khai|
|9 Trợ lý tư vấn|Chỉ dựng nháp từ claim có chứng cứ|Không dùng LLM viết thêm kết luận pháp lý|
|10 Lead 360|Ghi nháp kèm truy vết, kiểm lại trước lưu|Không gửi qua nhà cung cấp và không cam kết chốt khách|
|11 Phí|Chỉ đọc claim đủ tiêu chuẩn|Chưa có máy tính phí hay đối soát phí nhà nước/phí dịch vụ|
|12 Theo dõi|Lưu đầu vào theo dõi; thay nguồn làm cũ chứng thực|Chưa tự dò công báo/cảnh báo tác động|
|13 Phân quyền|Admin quản trị, tư vấn viên trong phạm vi lead và consent|Chưa có role biên tập viên pháp lý riêng|
|14 Thu hồi|Tra lại nguồn và bản xuất bản; không fallback snapshot khi cờ KB bật|Không thu hồi tin đã gửi ngoài hệ thống|
|15 QA|Bộ thử synthetic API/SQLite và Chromium|Không là ý kiến tư vấn pháp lý, không phải test TikTok/Zalo thực|
|16 Hiệu năng|Chạy cùng ứng dụng, SQLite|Chưa SLA, benchmark tải lớn hoặc HA|
|17 Sao lưu|Theo cơ chế backup cả DB hiện có|Chưa diễn tập restore production hay phục hồi theo từng bài|
|18 Tài liệu|Runbook này và công cụ import|Quy trình phê duyệt/phân công thực tế do đơn vị vận hành quyết định|

### Chạy lại kiểm thử

Build Release bằng .NET SDK của dự án. Chạy `python3 tests/legal_kb_acceptance.py` (HTTP, SQLite tạm, dữ liệu giả lập) và `python3 tests/legal_kb_ui.py` (Chromium với Python Playwright; đặt `DKHLX_CHROMIUM` nếu dùng executable riêng). Mỗi lần dùng DB riêng, không dùng cấu hình hoặc thông tin khách thật.

**Kết quả nghiệm thu trên bản sao cô lập:** với gói nội bộ thực tế, đã đối soát 173/173 mục, 60 nguồn, 39 mục theo dõi và 14 ghi chú sửa. Dry-run, nhập, nhập lại và phục hồi backup SQLite đã được kiểm tra: sau nhập có 53 Review, 120 Quarantine (gồm 55 chưa kiểm chứng), 0 Published; sau phục hồi, số bản ghi khớp và kiểm tra toàn vẹn đạt. Đây không phải phục hồi môi trường production, không phải xác minh nội dung của 173 mục, không có tài liệu nào được cấp quyền tư vấn thật. Không tự làm mới nguồn từ Internet. Những quy định chồng lấn một phần vẫn cần người đánh giá; chỉ khớp chính xác nhiều claim đang hoạt động thì hệ thống tự chặn. Xem thêm [hướng dẫn Care Copilot và chế độ snapshot trước đây](CARE-COPILOT.md).
