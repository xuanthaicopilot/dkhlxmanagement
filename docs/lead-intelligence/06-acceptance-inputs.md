# Đầu vào và tiêu chí nghiệm thu V1.2

## Trạng thái hiện tại

DKHLX local đã lưu và xử lý 5 bình luận, tạo hoặc gắn 3 Lead từ phiên thử thật. Phiên được ngắt ở DKHLX khi TikTok còn LIVE. Lần thử này chưa xác minh tín hiệu TikTok kết thúc và không có audio. Nhập MP4 và chuyển giọng nói bằng Whisper đã chạy trên Windows với mẫu công khai. Muse đã qua kiểm tra JSON giả lập. Docker, Oracle ARM64 và luồng thu audio tự động chưa được nghiệm thu. Cấu hình thu audio tự động chưa có trong bản hiện tại.

## Đầu vào cần chuẩn bị một lượt

| Mức | Đầu vào | Cần cung cấp hoặc xác nhận |
| --- | --- | --- |
| Chặn thu tự động | Nguồn audio được phép cho kênh test | Tên nguồn, link tài liệu hoặc mục cài đặt, đầu ra audio nhận được, cách ánh xạ đến @username hoặc Room ID, khung thời gian hiệu lực, phương thức xác thực, hạn mức và chi phí. Cần một LIVE do bạn mở để kiểm tra nguồn. Một URL xem LIVE hoặc kết nối bình luận riêng chỉ giúp nhận diện phiên. |
| Chặn thu tự động | Phạm vi thu và lưu | Kênh được phép, người nói được phép ghi, đoạn được xử lý, người được nghe lại, thời gian lưu và người quyết định xóa. Dùng câu thử và tài khoản thử trong nghiệm thu. |
| Chặn nghiệm thu VPS | Staging Oracle ARM64/Coolify | Tên ứng dụng staging, cách cấp quyền riêng, volume SQLite/audio/backup tách biệt, quota CPU/RAM/đĩa, ngân sách được duyệt và phương án phục hồi. Có thể dùng thêm mẫu tiếng Việt 15/30/60 phút có quyền sử dụng. |
| Chặn nghiệm thu Muse thật | Cách trao đổi với Muse | Tài khoản hoặc quy trình do người vận hành sử dụng. Chuẩn bị gói giả lập cho thử thủ công. Nếu cần chế độ tự động, cần tài liệu connector chính thức, phạm vi cấp quyền và hạn mức. |
| Chặn nghiệm thu nghiệp vụ đầy đủ | Quy tắc DKHLX | Danh mục dịch vụ và vùng, tên địa danh cũ/mới, quyền liên hệ, giờ làm việc và SLA theo nhóm Lead. Các giá trị thử có thể dùng khi kiểm tra phần mềm. |
| Dự phòng, không chặn thử thu tự động | Một replay mẫu | Tệp MP4/M4A/WAV của phiên được phép, Room ID tương ứng và độ lệch thời điểm bắt đầu nếu bản ghi không bắt đầu cùng phiên. Chỉ dùng để thử phục hồi khi thu tự động thiếu hoặc lỗi. |

Chỉ chia sẻ thông tin mô tả hoặc tài liệu. Dùng kho bí mật để cấp token, API key hoặc URL media có chữ ký.

## Điều kiện nghiệm thu

1. Mở TikTok LIVE và xác nhận DKHLX dùng đúng kênh, đúng Room ID, nhận bình luận và lưu được đoạn audio tự động. Đối chiếu timestamp giữa bình luận và audio.
2. Thử mất kết nối ngắn, dừng thu tại DKHLX và kết thúc TikTok LIVE như ba tình huống riêng. Dừng thu bằng tay cần lưu mốc dừng mà không thay trạng thái sự kiện TikTok. Việc xử lý từng đợt thu khi TikTok còn LIVE là thay đổi so với yêu cầu ban đầu chỉ chạy Whisper/Muse sau LIVE, cần xác nhận một lần cho cả luồng.
3. Khi đủ dữ liệu và đến mốc xử lý đã duyệt, hệ thống tự đưa bản ghi vào hàng đợi, tạo transcript tiếng Việt và gợi ý ghép hội thoại. Dùng replay thủ công khi nguồn thiếu hoặc lỗi. Chạy lại cùng dữ liệu không sinh bản ghi, job hoặc task trùng.
4. Kiểm tra Muse với dữ liệu giả, ghi nhận khách bị bỏ sót và từ chối dẫn chứng sai. Xác minh quyền liên hệ, điểm theo dẫn chứng và SLA trước khi bật quy trình chăm sóc.
5. Trên staging ARM64, chạy migration, backup/restore, benchmark 15/30/60 phút, kiểm tra tải collector khi Whisper chạy và đối chiếu chi phí. Chỉ chuyển production sau khi có kết quả và phê duyệt.

Nguồn audio là đầu vào cần tra cứu trước. Khi có tên hoặc tài liệu của nguồn, bước đầu là kiểm tra tính khả thi bằng một đoạn thử ngay trên kênh được phép. Mỗi phần còn lại dùng dữ liệu giả cho đến khi tới cổng nghiệm thu tương ứng.
