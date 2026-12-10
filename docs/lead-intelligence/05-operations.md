# Cấu hình và vận hành Lead Intelligence

## Staging và migration

Chạy trong bản sao cô lập bằng dữ liệu giả, với quyền ghi DataDir riêng. Dừng ứng dụng và tất cả tiến trình ghi vào SQLite của bản sao. Sao lưu audio cùng thời điểm và chọn một đường dẫn backup chưa tồn tại. Chạy lệnh sau từ thư mục chạy ứng dụng, với DataDir đã trỏ đúng bản sao.

```sh
dotnet DKHLX.Web.dll migrate-live-replay /backups/before-lead-intelligence.db --confirm-offline
```

Lệnh tạo backup SQLite được kiểm tra toàn vẹn trước khi tạo bảng, xác minh khóa ngoại và integrity sau migration. Kho audio mặc định ở `DataDir/live-replay`. Khi quay lui chức năng, tắt cờ tương ứng. Để kiểm tra phục hồi, chạy `dotnet DKHLX.Web.dll restore /backups/before-lead-intelligence.db --confirm-offline` với DataDir riêng, sau đó kiểm tra dữ liệu phát sinh cần giữ lại trước khi áp dụng cho môi trường đích.

## Cấu hình

| Biến | Hành vi khi bật |
| --- | --- |
| `LIVE_REPLAY_IMPORT_ENABLED` | Xem, nhập và phát replay cùng báo cáo hậu kỳ |
| `TRANSCRIPTION_ENABLED` | Đưa vào hàng đợi và chạy Whisper hậu kỳ |
| `CONVERSATION_MATCHING_ENABLED` | Gợi ý và duyệt liên kết trong phiên |
| `AI_TAGGING_ENABLED` | Gói trao đổi Muse thủ công |
| `LEAD_SCORING_ENABLED` | Xem và ghi điểm có dẫn chứng |
| `CUSTOMER_CARE_AUTOMATION_ENABLED` | Tạo task rà soát vùng trên những Lead phù hợp |

Các cờ mặc định tắt. Ứng dụng dùng một worker transcription, hai thread Whisper và một thread FFmpeg. Trên Linux có cgroup v2 và giới hạn bộ nhớ, `Transcription__MemoryReserveMb` mặc định 256. Hàng đợi chờ khi bộ nhớ còn trống dưới mức đó. Job xử lý từng cửa sổ 90 giây có vùng chồng lấn 2 giây. Từng phần có timeout 10 phút và checkpoint. Giữ các ứng dụng dùng cùng một writer cho SQLite và media trên volume cục bộ.

Cấu hình công cụ bằng `Transcription__FfmpegPath`, `Transcription__WhisperPath`, `Transcription__ModelPath`, `Transcription__ModelVersion` và `Transcription__ModelSha256`. Có thể đặt `Transcription__VadPath` cho bản whisper.cpp hỗ trợ VAD. Model phải là đa ngôn ngữ và quyền mount chỉ đọc. Chọn `ggml-base-q5_1.bin` cho lần thử đầu với SHA-256 `422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898`. [Model và checksum chính thức](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base-q5_1.bin)

Docker mặc định giữ image ứng dụng hiện tại. Target `manager-with-whisper` xây CLI v1.9.6 và cài FFmpeg. Với Compose, hợp nhất `deploy/compose.yml` và `deploy/compose.whisper.yml`; khai báo `WHISPER_MODEL_FILE`, `WHISPER_MODEL_VERSION`, `WHISPER_MODEL_SHA256` rồi kiểm tra cấu hình trước khi chạy. Trong Coolify, chọn target tương ứng, giữ nguyên volume DB và thêm bind mount model. Các thông số và giới hạn chỉ dùng sau khi thử trên ARM64 và xác minh chi phí tài nguyên. [Bản phát hành whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6)

## Nghiệp vụ

1. Đăng nhập Admin, mở TikTok LIVE và chọn phiên đã ghi nhận kết thúc.
2. Nhập WAV PCM 16-bit hoặc MP4/M4A có audio khi máy chủ có FFmpeg. Kích thước tệp tối đa 128 MiB. Điền mốc audio tính từ đầu phiên, phát lại để kiểm tra và bấm **Chuyển giọng nói** khi cờ transcription đã bật.
3. Bấm **Làm mới**, chọn **Xem transcript**, sau đó chọn **Đối chiếu bình luận**. Xác nhận hoặc bỏ liên kết theo bằng chứng. Phát đoạn nguồn trong phạm vi quyền Admin.
4. Trong phiên đã kết thúc, chọn **Tạo gói Muse** theo mã Lead. Kiểm tra và ẩn PII còn lại trước khi chia sẻ có phê duyệt. Nhập kết quả JSON, xem preview, duyệt kết quả trong màn hình batch.
5. Mở **Lịch sử & chăm sóc → Điểm và dẫn chứng**. Chọn bình luận gốc, khai báo các dữ kiện đã xác minh và lưu lịch sử điểm. Hội thoại và nhãn đã duyệt hiển thị tại đây. Nút **Lead Intelligence** trong danh sách Lead mở bảng điểm có bộ lọc. Mở **Dữ liệu hậu kỳ** ở chi tiết phiên để xem độ phủ audio, tổng bình luận quan sát được và kết quả đang chờ duyệt.

## Kiểm tra và xử lý lỗi

Trong bảng **Lead Intelligence**, Admin có thể bấm **Chấm lại theo lô** và nhập tối đa 50 mã Lead đã có điểm. Hệ thống dùng lại dữ kiện gần nhất đã lưu, kiểm tra dẫn chứng và tính theo cấu hình hiện hành. Xem trước hiển thị kết quả từng Lead. Lưu từng Lead trong giao dịch riêng, nên có thể thử lại nếu mất kết nối. Lead đã chốt, đã mất hoặc có dẫn chứng hết hiệu lực được bỏ qua. **Xuất CSV theo bộ lọc** giới hạn 5.000 dòng, yêu cầu lý do và ghi audit. CSV chứa mã Lead và dữ liệu phân loại, không chứa tên hay số điện thoại thực tế.

Đặt `LeadIntelligence__AreaReviewSla__Minutes` để tính hạn cho công việc rà soát khu vực mới. Mặc định là 0, tức chưa áp hạn. Có thể chỉnh `StartHour`, `EndHour` và danh sách `Workdays__0` trở đi trong cùng nhóm cấu hình. Khi bật SLA với các giá trị còn lại để mặc định, hạn chạy theo giờ Việt Nam từ 08:00 đến 17:00, thứ Hai đến thứ Sáu. Bộ lọc **Công việc** xét việc đang mở và quá hạn. Cấu hình SLA này áp dụng cho việc rà soát khu vực nội bộ.

- Dùng `/health` để kiểm tra kết nối DB. Khi chức năng bật nhưng API trả 503, kiểm tra migration trên đúng bản sao. Trạng thái worker hiển thị khi sai checksum, thiếu chương trình, model không đọc được hoặc bộ nhớ cgroup thấp.
- Job bị lỗi có backoff, lỗi terminal hiển thị trong chi tiết phiên. Chọn **Tiếp tục** để chạy lại từ checkpoint với đúng phiên bản model. Khi đổi file model, job cũ vẫn gắn với hash đã đăng ký.
- HTTP 413 từ proxy cần đối chiếu giới hạn của proxy và ứng dụng. HTTP 507 cho biết kho audio đạt quota. Đặt `LiveReplay__StorageMiB` để đổi mặc định 1024 MiB. Cần phê duyệt riêng trước khi dọn audio hoặc bật retention.
- Tích hợp thu LIVE chỉ được mở khi nguồn media và quyền thu đã được xác minh. Bản hiện tại dùng đường replay. Muse tự động, AI trả phí và gửi tin vẫn tắt.
- Dùng `tests/lead_intelligence_benchmark.py` với audio tiếng Việt có giấy phép, model có checksum và CLI tương ứng. Chạy từng model trên ARM64, đồng thời đo độ trễ API/collector và chất lượng theo các trường hợp nghiệp vụ. Harness đo xử lý theo chunk. Tải giả lập, độ chính xác và năng lực thực tế của Oracle cần các phép thử riêng.

### Khi collector đã dừng nhưng phiên thiếu mốc kết thúc

Sau khi kiểm tra bản ghi gốc, quản trị viên mở **chi tiết phiên → Xác nhận phiên đã kết thúc**, nhập lại Room ID, thời điểm và căn cứ. Không dùng lúc đang thu, không dùng mất kết nối làm bằng chứng. Mốc không được sớm hơn tương tác cuối, ở tương lai hay thay đổi mốc đã lưu; xác nhận lặp lại cùng mốc không ghi hai lần. Hệ thống lưu người xác nhận và căn cứ trước khi cho nhập replay.

Dung lượng tệp tạm được giới hạn riêng; máy chủ cần chỗ trống để nhận/chuẩn hóa audio và tối thiểu 16 MiB dự phòng. Chỉ WAV giữ lại lần đầu bị tính vào quota. Tải lại bản đã nhập vẫn trả về đúng ID khi đủ chỗ tạm, kể cả khi quota lưu trữ đã đầy.

## Phân tích toàn bộ phiên trên DKHLX

Khi đã cài `migrate-live-replay` và bật `LIVE_REPLAY_IMPORT_ENABLED` +
`LEAD_SCORING_ENABLED`, Admin mở phiên **đã kết thúc** → **Phân tích toàn bộ phiên**.
Chức năng đọc các bình luận liên kết với lead của đúng phiên, mỗi lô tối đa 20 lead.
Để tab mở cho đến khi bộ đếm đã xét khớp tổng. Không nhập mã, không cần Whisper, Muse
hay dịch vụ bên ngoài. Bình luận chưa gắn lead được đếm riêng để không bị nhầm là
đã phân tích. Nút **Cần xử lý** lọc trường hợp thiếu căn cứ, cần xác minh hoặc lỗi.
Nếu một yêu cầu mạng bị lỗi, **Tiếp tục từ lô lỗi** giữ các lô đã hoàn thành.
Bình luận đến sau mốc bắt đầu cần chạy một lượt mới.

Đây là đề xuất dựa trên quy tắc tiếng Việt, không phải kết luận ý định hay điểm đã lưu.
Nhãn có ID bình luận nguồn; lời mời của người LIVE không được dùng như xác nhận của khách.
Không tự xác nhận khu vực, giấy tờ, số điện thoại, quyền liên hệ hay thời điểm cần dịch vụ.
Kết quả ở màn hình hiện tại, không chạy ngầm sau khi đóng tab và không ghi đè điểm cũ,
không ghi nhãn Muse, tạo công việc, gửi tin, thay quyền liên hệ hay đổi SQLite schema.
Riêng chức năng đọc và phân tích theo phiên không cần chạy lại migration nếu **Dữ liệu hậu kỳ** đã mở được trên bản trước.
Kiểm thử luồng trên SQLite giả và Chromium: `python tests/live_session_analysis.py`.

## Bảng cấu hình điểm cho quản trị viên

Vào **Lead → Lead Intelligence → Cấu hình điểm**. Màn hình có 5 trọng số, 4 ngưỡng
phân loại và lịch sử phiên bản. Quy trình **Sửa cấu hình → Xem trước thay đổi →
Áp dụng cấu hình** đòi lý do, kiểm tra tổng bằng 100, ngưỡng tăng nghiêm ngặt và
từ chối ghi nếu quản trị viên khác đã áp dụng trước. Xem trước so sánh thang điểm
và tối đa 8 lead mở có dẫn chứng đã lưu; không lưu điểm hay ghi cấu hình.

Phiên bản đang áp dụng là dòng mới nhất của bảng SQLite `LeadScoreConfigurationV1`.
Trước lần áp dụng đầu tiên, máy chủ tiếp tục dùng trọng số từ cấu hình vận hành.
Sau đó tính điểm mới ưu tiên chính sách lưu trong SQLite. Điểm đã lưu giữ nguyên;
việc làm mới tương tác dùng ngưỡng và trọng số lưu cùng bản điểm, không lấy
cấu hình mới để đổi phân loại cũ. **Chấm lại theo lô** mới chủ động áp dụng cấu
hình hiện hành vào lead cũ. Phân tích LIVE dừng nếu phiên bản đổi giữa các lô.
Không đổi các điều kiện quyền liên hệ hoặc định tuyến chăm sóc cũ.

**Nâng cấp từ bản đã từng migrate-live-replay:** phiên bản có bảng cấu hình yêu cầu
chạy lại **một lần** lệnh `migrate-live-replay` từ **image mới**, offline và dùng
đường dẫn backup mới theo mục đầu trang. Migration bổ sung bảng, không đổi schema
8 hay ghi đè dữ liệu đã có. Nếu chưa nâng cấp, màn hình chỉ xem và giải thích lý do;
scoring/hậu kỳ tiếp tục dùng cấu hình máy chủ. Không xóa bảng cũ khi rollback;
image trước sẽ bỏ qua bảng bổ sung. Kiểm thử: `python tests/lead_score_configuration.py`.
