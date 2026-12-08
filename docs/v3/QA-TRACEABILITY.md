# Ma trận 64 kịch bản QA V3.0

Môi trường kiểm thử cục bộ Windows x64, .NET 10, Edge và SQLite giả lập. Hàng ghi **PASS** có bằng chứng trong các bộ kiểm thử tương ứng. **NOT RUN** được sử dụng khi còn một phần của kịch bản chưa có bằng chứng đầy đủ. **BLOCKED** chỉ bước phụ thuộc nguồn hoặc môi trường chưa có. Báo cáo không tính các kiểm tra con thành một kịch bản hoàn chỉnh.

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
| QA-L04 | BLOCKED | PASS cursor và liên kết sự kiện đến muộn V3. Lượt chạy bổ sung để kiểm tra bộ lọc kết hợp bị chặn vì workspace hết credits duyệt. |
| QA-L05 | PASS | LIVE 05, Smoke 17 và V3 kiểm tra thu hồi consent trong phiên đối tác. |
| QA-L06 | PASS | LIVE 01, 04, 06 và Smoke 18 về xác thực, origin, replay và kênh. |
| QA-S01 | PASS | V3 A1 và B tự động cùng Contact, đếm đúng hai ghi danh và hai nhu cầu. |
| QA-S02 | PASS | V3 kiểm tra Student, Advisor, Coordinator, Finance và Partner, bao gồm phân quyền ID lồng và lọc trường. |
| QA-S03 | NOT RUN | PASS Operations 05 về chuyển đổi đồng thời và V3 C01 về sức chứa. Thiếu tích hợp cả hai trong cùng giao dịch thử. |
| QA-D01 | PASS | Ưu tiên phiên bản mẫu V3 mới qua flow ghi danh, checklist Complete lịch sử giữ nguyên. |
| QA-D02 | PASS | Luồng nhận, từ chối, hết hạn, xác minh, CSRF, quyền ghi, mục bắt buộc và phiên bản cũ. |
| QA-D03 | PASS | LegacyRecorded, từ chối payload upload và mã số thô, audit không chứa dữ liệu đó. |
| QA-P01 | PASS | Hai địa điểm cùng đơn vị đào tạo, đơn vị sát hạch có vai trò riêng, chưa gán xác minh giấy phép. |
| QA-P02 | NOT RUN | PASS snapshot thỏa thuận vào ghi danh V3. Chưa so sánh hai kỳ hiệu lực khi ghi danh trước/sau. |
| QA-P03 | NOT RUN | PASS lịch sử gửi/tiếp nhận, mất quyền khi thu hồi consent. Operations 06 kiểm tra đổi/hủy V2. Chưa thử đối tác ngừng hoạt động trên V3. |
| QA-P04 | PASS | Đối tác B nhận 404 khi đọc hồ sơ lồng và tổng hợp nội bộ, nhận 403 khi yêu cầu xuất báo cáo. |
| QA-F01 | NOT RUN | PASS phiên bản giá không chồng, snapshot giá cũ ổn định sau giá mới. Chưa chạy qua mốc đổi giá ở ghi danh mới. |
| QA-F02 | PASS | Smoke 15–16 tách bên nhận và phí giới thiệu, Training 05 chia đợt, V3 kiểm tra thiếu ngày hạn và số dư điều chỉnh. |
| QA-F03 | PASS | V3 thu đồng thời cùng mã và hoàn đồng thời, có đúng số lượng ghi sổ và tổng thu ròng. |
| QA-F04 | NOT RUN | Operations 06 kiểm tra hủy và hoàn, V3 kiểm tra điều chỉnh append-only. Thiếu ca đầy đủ tham chiếu đảo giao dịch. |
| QA-F05 | PASS | Thêm nguồn, chống trùng, chốt kỳ và đưa khoản hoàn vào kỳ sau. Dòng sổ kỳ đã chốt giữ nguyên. |
| QA-F06 | PASS | Đối chiếu từng dòng Payment giữa hai DB giả và V2 Smoke 16, V3 DTO học viên. |
| QA-C01 | PASS | Hai yêu cầu đồng thời cho một chỗ, waitlist không giữ suất, phiên bản cũ bị từ chối. |
| QA-C02 | BLOCKED | PASS lớp sai đối tác và phiên bản cũ giữ lớp hiện tại. Lượt kiểm thử bổ sung lớp sai dịch vụ và lớp đầy bị chặn ở bước duyệt. |
| QA-C03 | PASS | Mở và đóng intake, hủy hồ sơ giải phóng suất, chuyển hồ sơ chờ vào đúng một chỗ trong giao dịch. |
| QA-C04 | NOT RUN | Training 01, 03 và Smoke 12. Chưa chạy trọn kịch bản sửa lịch, ngừng lớp và phạm vi cổng V3. |
| QA-W01 | PASS | Nháp, công bố, chọn tự động theo ngày hiệu lực và giữ nguyên snapshot cũ. |
| QA-W02 | NOT RUN | PASS bước bắt buộc, bước phụ thuộc và dữ liệu xác minh, chặn stale edit. Chưa chạy đầy đủ reopen và role. |
| QA-W03 | PASS | Hai cập nhật cùng phiên bản. Một cập nhật lưu thành công, một trả 409. |
| QA-W04 | NOT RUN | PASS tính hạn từ bước trước và Training 03 nhắc thi idempotent. Chưa chạy đủ các loại mốc và tác vụ V3. |
| QA-T01 | BLOCKED | PASS tiến độ nội bộ xác minh qua mã chứng cứ. Chưa có nguồn nhập đã được phê duyệt để kiểm tra VerifiedImport. |
| QA-T02 | PASS | Replay cùng thao tác ổn định, payload khác xung đột, hồ sơ cũ đánh dấu Superseded. |
| QA-T03 | BLOCKED | PASS tiến độ vận hành tách pháp lý và đối tác ngoài phạm vi bị 404 khi đọc. Lượt chạy bổ sung kiểm tra ghi chéo đối tác bị chặn ở bước duyệt. |
| QA-A01 | NOT RUN | Operations 02–03 kiểm tra hẹn, dời lịch, chờ và log. Chưa đo ranh giới múi giờ riêng cho lịch hẹn. |
| QA-A02 | PASS | Operations 03–04, 07. Chuyển chủ sở hữu, vô hiệu hóa và việc của chuyên trách. |
| QA-A03 | NOT RUN | Training 03 kiểm tra nhắc thi chạy lại và job preview. Chưa chạy lịch nền V3 qua restart và hủy. |
| QA-E01 | PASS | Hai trường cùng đăng ký vào một kỳ của trung tâm sát hạch khác. |
| QA-E02 | PASS | Gửi lại đăng ký ổn định, lượt vắng giữ lịch sử, thi lại có số lượt mới, hủy kỳ tạo trạng thái hủy đăng ký. |
| QA-E03 | PASS | Chính sách phần thi, bằng chứng để xác nhận đạt và audit hiệu chỉnh kết quả. |
| QA-E04 | PASS | Khi Passed, GPLX vẫn Unknown. Issued và Received có chứng cứ riêng. |
| QA-B01 | PASS | Cohort fixture, đếm Lead riêng với Contact, enrollment link và khoảng ngày. |
| QA-B02 | NOT RUN | PASS tổng sổ theo Kind/Recipient, số dư có điều chỉnh và đối soát. Chưa xác minh cùng tập có tỷ lệ thi đạt và công nợ/đối soát đầy đủ. |
| QA-B03 | PASS | Fixture đặt đúng trước và sau mốc 00:00 UTC+7, bộ lọc owner/partner/course và phạm vi Advisor. |
| QA-B04 | PASS | CSV có BOM, escape nguồn bắt đầu bằng dấu bằng, không chứa số điện thoại, có audit. |
| QA-X01 | PASS | V3 anonymous, Student timeline 403, nested partner 404 và kiểm tra bulk V2. |
| QA-X02 | BLOCKED | PASS các ca CSRF thiếu token, hiển thị văn bản và payload raw đã chạy. Bài bổ sung từng FAIL vì so sánh nguyên chuỗi Cache-Control. Đã đổi kiểm tra sang chỉ thị no-store, lượt chạy lại bị chặn ở bước duyệt. |
| QA-X03 | PASS | LIVE 06 token theo kênh, xoay vòng và thu hồi, payload synthetic. |
| QA-X04 | PASS | Vô hiệu hóa tài khoản đang đăng nhập và thu hồi chia sẻ, xác nhận bằng lần truy cập kế tiếp. |
| QA-X05 | PASS | Xem Student 360, tài liệu, mutation và export có audit theo actor/action/scope/trace. Bằng chứng số thô bị từ chối. |
| QA-X06 | NOT RUN | PASS clone, cấm payload raw và WAL sentinel. Chưa chạy đủ quyền truy cập đường dẫn backup và symlink trên Linux. |
| QA-M01 | PASS | Operations Migration chạy schema 2–7, cùng bản giả lên 8 bằng CLI, đối chiếu giao dịch đã biết. |
| QA-M02 | PASS | CSDL thiếu, hỏng, schema không hỗ trợ, chạy lại, trigger bơm lỗi và rollback giao dịch. |
| QA-M03 | PASS | So sánh bảng/index/ràng buộc V2 và V3 giữa schema 8 tạo mới và nâng cấp, SQLite toàn vẹn. |
| QA-M04 | NOT RUN | PASS bản backup lịch sử 2,3,4,5,6,7,8 quan sát trong các suite. Chưa diễn tập dùng trọn keyring với tất cả bản cũ. |
| QA-M05 | BLOCKED | PASS SQLite có writer, thiếu xác nhận và WAL tồn tại. Thiếu volume thử có quota riêng để mô phỏng đầy đĩa. |
| QA-M06 | PASS | Quay lui trước khi ghi, sau đó mô phỏng rollback trên bản sao riêng có Lead, Payment và LIVE mới. CSDL gốc giả lập và backup V3 giữ toàn bộ dữ liệu mới. |

Các tệp chạy trực tiếp gồm `tests/v3_acceptance.py`, `tests/v3_migration.py` và bộ hồi quy V2.x. [Đường cơ sở](BASELINE.md) · [Báo cáo phát hành](RELEASE-REPORT.md)
