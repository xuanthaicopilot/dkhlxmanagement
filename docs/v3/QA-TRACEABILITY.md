# Ma trận 64 kịch bản QA V3.0

Môi trường kiểm thử cục bộ Windows x64, .NET 10, Edge và SQLite giả lập. Tổng kết **62 PASS, 2 BLOCKED**. Mỗi hàng PASS có bằng chứng trong các bộ kiểm thử tương ứng. Hai kịch bản BLOCKED phụ thuộc nguồn nhập được duyệt hoặc môi trường thử đầy đĩa.

| ID | Kết quả | Bằng chứng hoặc phần còn thiếu |
|---|---|---|
| QA-R01 | PASS | Smoke 01–03, 11–14, Windows 21 và V3 QA-X04. |
| QA-R02 | PASS | Smoke 19, Office 01–02, Windows 23–24 và UI mock (bổ sung). |
| QA-R03 | PASS | Operations 01–05 và 07, Smoke 08. |
| QA-R04 | PASS | Smoke 15–16, Operations 06–07, Windows 27–29. |
| QA-R05 | PASS | LIVE 01–08, Direct 01–03, Community và Node 8/8. |
| QA-R06 | PASS | Smoke 11–12, 16–17, 20 và Operations 03, 06. |
| QA-R07 | PASS | Chạy `Run-Local.cmd` trên bản sao riêng, đăng nhập và mở hồ sơ giả ở loopback. Bộ Guide kiểm tra ZIP và connector. |
| QA-R08 | PASS | Test tắt cờ và đọc checklist V3 có sẵn, quyền ghi trả 404. |
| QA-L01 | PASS | LIVE 01–02, 100 bình luận và 100 lượt phát lại, một Lead trong cùng nhu cầu. |
| QA-L02 | PASS | LIVE 02–04, Office 01 và Node về tên/số trùng, định danh dài. V3 Sandbox kiểm tra bắt buộc có bằng chứng, cùng Contact và khóa liên kết. |
| QA-L03 | PASS | V3 hai CTV, một Contact, phạm vi từng Lead và cursor khóa. |
| QA-L04 | PASS | Lọc kết hợp điện thoại, đồng ý, dịch vụ, nguồn, ngày và phiên. Cursor giữ thứ tự khi có bình luận đến muộn. |
| QA-L05 | PASS | LIVE 05, Smoke 17 và V3 kiểm tra thu hồi consent trong phiên đối tác. |
| QA-L06 | PASS | LIVE 01, 04, 06 và Smoke 18 về xác thực, origin, replay và kênh. |
| QA-S01 | PASS | V3 A1 và B tự động cùng Contact, đếm đúng hai ghi danh và hai nhu cầu. |
| QA-S02 | PASS | V3 kiểm tra Student, Advisor, Coordinator, Finance và Partner, bao gồm phân quyền ID lồng và lọc trường. |
| QA-S03 | PASS | Hai yêu cầu chuyển đổi cùng Lead tạo một hồ sơ và checklist. Xếp lớp xác nhận đúng một suất, lớp đầy từ chối yêu cầu tiếp theo. |
| QA-D01 | PASS | Ưu tiên phiên bản mẫu V3 mới qua flow ghi danh, checklist Complete lịch sử giữ nguyên. |
| QA-D02 | PASS | Luồng nhận, từ chối, hết hạn, xác minh, CSRF, quyền ghi, mục bắt buộc và phiên bản cũ. |
| QA-D03 | PASS | LegacyRecorded, từ chối payload upload và mã số thô, audit không chứa dữ liệu đó. |
| QA-P01 | PASS | Hai địa điểm cùng đơn vị đào tạo, đơn vị sát hạch có vai trò riêng, chưa gán xác minh giấy phép. |
| QA-P02 | PASS | Giả lập mốc chuyển kỳ. Hồ sơ mới dùng phiên bản thỏa thuận đang hiệu lực, hồ sơ cũ giữ snapshot ban đầu. |
| QA-P03 | PASS | Đối tác bị ngừng, thu hồi, chuyển hoặc hủy bàn giao đều mất quyền cổng ngay. Chuỗi sự kiện bàn giao vẫn đọc được theo quyền nội bộ. |
| QA-P04 | PASS | Đối tác B nhận 404 khi đọc hồ sơ lồng và tổng hợp nội bộ, nhận 403 khi yêu cầu xuất báo cáo. |
| QA-F01 | PASS | Từ chối giá tương lai và hết hiệu lực. Giả lập chuyển kỳ cho thấy ghi danh mới lấy giá mới, hồ sơ ghi trước và học phí thủ công giữ nguyên. |
| QA-F02 | PASS | Smoke 15–16 tách bên nhận và phí giới thiệu, Training 05 chia đợt, V3 kiểm tra thiếu ngày hạn và số dư điều chỉnh. |
| QA-F03 | PASS | V3 thu đồng thời cùng mã và hoàn đồng thời, có đúng số lượng ghi sổ và tổng thu ròng. |
| QA-F04 | PASS | Hủy hồ sơ đã thu một phần chỉ tạo việc đối soát. Finance ghi khoản hoàn tham chiếu biên nhận gốc và khoản điều chỉnh, tổng tiền khớp và biên nhận cũ giữ nguyên. |
| QA-F05 | PASS | Thêm nguồn, chống trùng, chốt kỳ và đưa khoản hoàn vào kỳ sau. Dòng sổ kỳ đã chốt giữ nguyên. |
| QA-F06 | PASS | Đối chiếu từng dòng Payment giữa hai DB giả và V2 Smoke 16, V3 DTO học viên. |
| QA-C01 | PASS | Hai yêu cầu đồng thời cho một chỗ, waitlist không giữ suất, phiên bản cũ bị từ chối. |
| QA-C02 | PASS | Sai đối tác, sai hạng, lớp đầy và xung đột phiên bản đều giữ nguyên lớp hiện hành. |
| QA-C03 | PASS | Mở và đóng intake, hủy hồ sơ giải phóng suất, chuyển hồ sơ chờ vào đúng một chỗ trong giao dịch. |
| QA-C04 | PASS | Từ chối thời gian không hợp lệ. Lịch sửa đúng được lưu, lớp ngừng vẫn giữ lịch sử và cổng chỉ trả lịch đúng lớp. |
| QA-W01 | PASS | Nháp, công bố, chọn tự động theo ngày hiệu lực và giữ nguyên snapshot cũ. |
| QA-W02 | PASS | Kiểm tra vai trò, bước phụ thuộc, bỏ qua bước bắt buộc, mở lại có lý do và nhật ký. |
| QA-W03 | PASS | Hai cập nhật cùng phiên bản. Một cập nhật lưu thành công, một trả 409. |
| QA-W04 | PASS | Tính hạn từ lúc ghi danh, bước trước, bàn giao và khai giảng. Mã nguồn việc ổn định qua lượt chạy lặp. |
| QA-T01 | BLOCKED | PASS tiến độ nội bộ xác minh qua mã chứng cứ. Chưa có nguồn nhập đã được phê duyệt để kiểm tra VerifiedImport. |
| QA-T02 | PASS | Replay cùng thao tác ổn định, payload khác xung đột, hồ sơ cũ đánh dấu Superseded. |
| QA-T03 | PASS | Từ chối ghi tiến độ chéo đối tác và từ chối đối tác tự xác minh. Hồ sơ thiếu bước vẫn có điều kiện pháp lý chưa xác định. |
| QA-A01 | PASS | Kiểm tra đầu ngày và cuối ngày UTC+7, dời lịch, vắng hẹn, chờ rà soát và lịch sử chủ hồ sơ. |
| QA-A02 | PASS | Operations 03–04, 07. Chuyển chủ sở hữu, vô hiệu hóa và việc của chuyên trách. |
| QA-A03 | PASS | Nhắc lớp chạy lại và khởi động lại tiến trình. Hồ sơ hủy không sinh việc mới, việc cũ được đóng với lý do hủy. Đồng bộ lịch ngoài tắt. |
| QA-E01 | PASS | Hai trường cùng đăng ký vào một kỳ của trung tâm sát hạch khác. |
| QA-E02 | PASS | Gửi lại đăng ký ổn định, lượt vắng giữ lịch sử, thi lại có số lượt mới, hủy kỳ tạo trạng thái hủy đăng ký. |
| QA-E03 | PASS | Chính sách phần thi, bằng chứng để xác nhận đạt và audit hiệu chỉnh kết quả. |
| QA-E04 | PASS | Khi Passed, GPLX vẫn Unknown. Issued và Received có chứng cứ riêng. |
| QA-B01 | PASS | Cohort fixture, đếm Lead riêng với Contact, enrollment link và khoảng ngày. |
| QA-B02 | PASS | Cùng một fixture kiểm tra mẫu số sát hạch đã xác minh, tách thu học phí và phí giới thiệu, nợ còn lại, hạn chưa xác định và đối soát đã chốt. |
| QA-B03 | PASS | Fixture đặt đúng trước và sau mốc 00:00 UTC+7, bộ lọc owner/partner/course và phạm vi Advisor. |
| QA-B04 | PASS | CSV có BOM, escape nguồn bắt đầu bằng dấu bằng, không chứa số điện thoại, có audit. |
| QA-X01 | PASS | V3 anonymous, Student timeline 403, nested partner 404 và kiểm tra bulk V2. |
| QA-X02 | PASS | CSRF thiếu/sai, văn bản hiển thị an toàn, dữ liệu raw bị từ chối, giới hạn đầu vào và giữ CSP, noindex, no-store. |
| QA-X03 | PASS | LIVE 06 token theo kênh, xoay vòng và thu hồi, payload synthetic. |
| QA-X04 | PASS | Vô hiệu hóa tài khoản đang đăng nhập và thu hồi chia sẻ, xác nhận bằng lần truy cập kế tiếp. |
| QA-X05 | PASS | Xem Student 360, tài liệu, mutation và export có audit theo actor/action/scope/trace. Bằng chứng số thô bị từ chối. |
| QA-X06 | PASS | Fixture Windows tách đường dẫn và khóa khỏi môi trường đang chạy. Từ chối dữ liệu raw, đường dẫn công khai, tệp đã tồn tại, thư mục thiếu, liên kết và ACL cấm ghi. Dữ liệu nguồn giữ nguyên. |
| QA-M01 | PASS | Operations Migration chạy schema 2–7, cùng bản giả lên 8 bằng CLI, đối chiếu giao dịch đã biết. |
| QA-M02 | PASS | CSDL thiếu, hỏng, schema không hỗ trợ, chạy lại, trigger bơm lỗi và rollback giao dịch. |
| QA-M03 | PASS | So sánh bảng/index/ràng buộc V2 và V3 giữa schema 8 tạo mới và nâng cấp, SQLite toàn vẹn. |
| QA-M04 | PASS | Diễn tập các bản backup schema 2–8. Binary cũ từ chối schema 8. Cùng phiên đăng nhập hoạt động sau nâng cấp và sau khôi phục khi dùng bộ khóa gốc. |
| QA-M05 | PASS | SQLite có writer, thiếu xác nhận và WAL tồn tại đều bị từ chối. Trên Docker ARM64, tmpfs backup 2 MiB đã hết block, SQLite trả lỗi 13 và lệnh migration thoát khác 0. SHA-256 của SQLite nguồn giữ nguyên, schema vẫn là 7, integrity `ok`, không vi phạm khóa ngoại và không còn bản backup dở. |
| QA-M06 | PASS | Quay lui trước khi ghi, sau đó mô phỏng rollback trên bản sao riêng có Lead, Payment và LIVE mới. CSDL gốc giả lập và backup V3 giữ toàn bộ dữ liệu mới. |

Các tệp chạy trực tiếp gồm `tests/v3_acceptance.py`, `tests/v3_followup.py`, `tests/v3_migration.py` và bộ hồi quy V2.x. [Đường cơ sở](BASELINE.md) · [Báo cáo phát hành](RELEASE-REPORT.md)
