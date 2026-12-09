# Báo cáo DKHLX Lead Intelligence V1.2

Bản tích hợp hiện chạy được luồng hậu kỳ cơ bản, từ nhập replay tới xem điểm và bằng chứng trên Lead. Toàn bộ dữ liệu chức năng mới dùng SQLite hiện có. Môi trường thử nghiệm là Windows x64 với SQLite cô lập, tài khoản giả và một mẫu audio tiếng Việt công khai.

## Yêu cầu và trạng thái

| Hạng mục | Trạng thái | Phạm vi |
| --- | --- | --- |
| Migration, sao lưu và phục hồi | TESTED | Migration bổ sung giữ schema chính, chạy lặp, thử phục hồi trước migration, kiểm tra khóa ngoại và toàn vẹn SQLite. |
| Nhập replay và phát lại | TESTED | Nhập WAV và MP4 qua trình duyệt. MP4 được chuyển sang PCM, giữ audio riêng khỏi SQLite. Chặn sai phiên và tác vụ khi phiên chưa kết thúc. Kiểm tra CSRF, role, upload trên 1 MiB, idempotency và HTTP Range sau restart. |
| Thu LIVE tự động | BLOCKED | Chưa có endpoint âm thanh được chủ nguồn cấp quyền và xác minh. Recorder LIVE nhiều kênh và chế độ tự thu chưa triển khai. |
| Whisper tiếng Việt | TESTED cục bộ | FFmpeg và whisper.cpp thật, model đa ngôn ngữ được kiểm SHA-256. Chạy sau LIVE, timeout từng chunk, hai thread. VAD cấu hình được nhưng chưa kiểm tra. |
| Điều phối SQLite | TESTED cục bộ | Job theo replay, claim giao dịch ngắn, lease, idempotency, retry, checkpoint, khôi phục lease hết hạn, dừng/tái chạy. Giới hạn RAM cgroup Linux đã viết. Chưa đo tải hoặc fault injection toàn hệ thống trên VPS. |
| Ghép hội thoại | TESTED cục bộ | Đề xuất theo khớp nội dung, username và vị trí thời gian. Nhân viên xác nhận hoặc bỏ liên kết. API kiểm tra đúng phiên và revision. Chưa có điểm chuẩn xác, marker và trạng thái broadcast. |
| Muse thủ công | TESTED bằng JSON giả lập | Gói dùng mã khách tạm, bình luận và lời người LIVE đã duyệt. Ẩn các mẫu điện thoại, email và @handle phổ biến. Preview schema, xác minh dẫn chứng, đếm khách vắng mặt, nhập lặp và duyệt. Kết quả đã duyệt xuất hiện trong hồ sơ. Chưa gửi dữ liệu hay kết nối Muse thật. |
| Lead Scoring V1 | TESTED cục bộ | Dùng dữ kiện được nhân viên xác nhận và bình luận gốc. Có lịch sử, cấu phần, trọng số qua cấu hình, xem trước và chấm lại toàn bộ cấu phần cho tối đa 50 Lead mỗi lô. Tiến trình mỗi giờ cập nhật cấu phần tương tác gần. Chỉnh cấu hình điểm qua UI còn chờ. |
| Lead Intelligence Center và Lead 360 | TESTED một phần | Có lọc theo grade, dịch vụ, vùng, có số điện thoại, quyền, người phụ trách, phiên và việc mở/quá hạn. Xuất CSV Admin có lý do và audit. Hồ sơ xem hội thoại, nhãn và lịch sử điểm. Điều phối nhiều intent mở rộng và các bộ lọc khác còn chờ. |
| Chăm sóc và báo cáo | TESTED một phần | Nhiệm vụ rà soát vùng nội bộ chống trùng, có SLA giờ làm việc cấu hình được và đóng khi rút quyền. Báo cáo phiên thêm tỷ lệ ghi danh của các Lead được gán vào phiên bình luận đầu tiên. SLA tư vấn theo tình huống và báo cáo đa chiều còn chờ. |
| Oracle, Docker ARM64, Coolify | NOT_VERIFIED | Đã thêm target Docker tùy chọn và cấu hình Compose. Chưa chạy build Docker, migration hoặc kiểm thử trên VPS thật. |
| Chi phí API | TESTED trong phạm vi chạy cục bộ | Không có cuộc gọi AI trả phí trong các đường chạy đã thử. Chưa kiểm tra chi phí hạ tầng Oracle. |

## Kết quả kiểm thử

- Release build tách output với 0 cảnh báo, 0 lỗi. Kiểm tra cú pháp JavaScript và `git diff --check`.
- `node --test tests/*.test.mjs` qua 9 test. 8 test collector và 1 luồng tích hợp API kiểm tra fixture nhiều giai đoạn, quyền truy cập, khôi phục checkpoint, nhập Muse, chấm điểm, thu hồi quyền và báo cáo.
- `tests/smoke_api.py` qua 21 phép thử. `dotnet list ... package --vulnerable --include-transitive --no-restore` báo không có gói dễ bị tổn thương theo nguồn NuGet tại thời điểm chạy.
- `tests/lead_intelligence_ui.py` qua bản WAV giả lập và cấu hình MP4 + Whisper thật trên Edge 158 ở viewport 390 px, gồm mở bộ lọc Lead Intelligence. Lượt MP4 cuối hoàn thành điều hướng tới trình đối chiếu sau 12,18 giây kể từ lúc đưa vào queue.
- Regression LIVE cũ qua `live_acceptance.py`, `community_live_acceptance.py`, `direct_live_acceptance.py` và `live_ui.py`. Ba kênh giữ riêng phiên, bình luận và Lead trong bài thử giả lập.
- Các suite `windows_acceptance.py`, `guide_acceptance.py`, `office_acceptance.py`, `operations_acceptance.py`, `training_acceptance.py`, `v3_followup.py` và `v3_acceptance.py` qua trên dữ liệu giả. Giải mã QR bằng thư viện tùy chọn chưa chạy trong suite đào tạo.
- Mẫu benchmark base q5_1 lặp đến khoảng một phút. Windows x64, hai thread, 23,89 giây xử lý, hệ số thời gian thực 0,3982, 11 đoạn thô. Chế độ Windows của harness chưa ghi CPU hoặc RSS. Mẫu không đại diện dữ liệu nghiệp vụ DKHLX. Giá trị 15/30/60 phút và throughput ARM64 chưa đo. [Mẫu ghi âm của Nghiem Mai Phuong, nguồn Nicolas Raymond, CC BY-SA 3.0](https://commons.wikimedia.org/wiki/File:Universal_declaration_of_human_rights_VN.ogg)

## Trạng thái vận hành

Cờ tính năng vẫn mặc định tắt. Chưa triển khai production, thao tác OCI/Coolify hoặc gửi thông tin khách hàng sang AI. Muốn kiểm chứng đích cần staging ARM64 được ủy quyền, nguồn LIVE và phạm vi thu âm được phê duyệt, cùng bộ dữ liệu tiếng Việt có nhãn tham chiếu. Kiểm tra quyền và chi phí trước khi kích hoạt tích hợp hay thay đổi tài nguyên.

## Thứ tự nghiệm thu còn lại

1. Xác nhận staging ARM64 được phép dùng, DataDir cô lập và quyền đọc thông tin chi phí, hạn mức. Dùng dữ liệu giả để chạy build, migration, restore, thử tải collector đồng thời với Whisper và benchmark base/small 15/30/60 phút.
2. Xác nhận một kênh thử, quyền thu và nguồn audio chính thức đã cấp. Thử vòng đời phiên từ điện thoại, ngắt kết nối ngắn và thu nhiều kênh có giám sát. Tiếp tục dùng replay khi chưa có nguồn được phép.
3. Nghiệm thu gói Muse bằng dữ liệu giả được phê duyệt. Đo bộ dữ liệu tiếng Việt đã gắn nhãn trước khi cân nhắc nối tự động. Sau đó chốt SLA tư vấn và chiều báo cáo còn thiếu theo nghiệp vụ DKHLX.
4. Trình kết quả staging, kế hoạch sao lưu và quay lui để xin phê duyệt riêng trước khi triển khai production.

[Hướng dẫn vận hành, backup và rollback](05-operations.md) · [Tiến độ các phase](PROGRESS.md) · [Mô hình điểm](scoring-v1.md) · [Schema Muse](muse-result.schema.json)
