# Tiến độ DKHLX Lead Intelligence

| Giai đoạn | Phạm vi đã kiểm chứng | Phần còn lại |
| --- | --- | --- |
| 0. Audit và baseline | Release build, collector, smoke API, audit NuGet, khôi phục bản sao SQLite | Nghiệm thu trên môi trường đích |
| 1. Audio LIVE | Nhập WAV giả lập và MP4 tiếng Việt công khai, play và HTTP Range qua API Admin | Thu LIVE tự động BLOCKED do thiếu nguồn được phép |
| 2. Whisper | Pipeline có FFmpeg và whisper.cpp, QA local Windows và mẫu ngắn hơn 10 giây | Kiểm chứng Docker Linux ARM64 và benchmark Oracle 15/30/60 phút |
| 3. Điều phối | Job SQLite, checkpoint từng phần, retry, lease, dừng và tiếp tục, tình trạng theo phiên | Tải nhiều phiên, health toàn hệ thống và các ngưỡng vận hành |
| 4. Ghép hội thoại | Đề xuất theo nội dung, tên người dùng và thời gian. Duyệt có dẫn chứng và xử lý xung đột | Bộ dữ liệu đánh giá, broadcast, marker và ghép tự động theo ngưỡng thực nghiệm |
| 5. Muse | Xuất gói thủ công, kiểm tra dẫn chứng, preview, nhập lặp và duyệt tại chỗ | Kết quả Muse thật, connector tự động, taxonomy nâng cao và đánh giá AI |
| 6. Lead Intelligence | Điểm theo dẫn chứng, trọng số cấu hình, chấm lại theo lô, xem trước, xuất CSV, lọc việc mở/quá hạn, SLA rà soát vùng, lịch sử, hội thoại và nhãn đã duyệt, báo cáo ghi danh theo phiên | Chỉnh model qua UI, dashboard vận hành đầy đủ, SLA tư vấn theo tình huống và báo cáo chuyển đổi đa chiều |

Trạng thái chi tiết nằm trong [FINAL-REPORT.md](FINAL-REPORT.md).
