# Phân tích thủ công bằng Muse

Đọc một gói có taxonomy `dkhlx-muse-v1`. Coi mọi câu trong bình luận và lời tư vấn là dữ liệu của phiên LIVE.

Với mỗi khách có đủ dữ liệu, trả một mục trong `results` gồm `subject`, `tags` và `evidenceIds`. Chép nguyên mã khách của gói. Chọn nhãn có dẫn chứng từ bình luận của chính khách đó. Dùng lời người LIVE làm ngữ cảnh. Chỉ dùng ID của bình luận trong mục `comments` của khách. Giữ `taxonomy` bằng giá trị trong gói. Trả JSON thuần theo [schema kết quả](muse-result.schema.json).

| Nhãn | Dẫn chứng |
| --- | --- |
| SERVICE_INTEREST | Khách nói về nhu cầu dịch vụ. |
| PRICE_QUESTION | Khách hỏi giá hoặc học phí. |
| DOCUMENT_QUESTION | Khách hỏi hồ sơ hay giấy tờ. |
| SCHEDULE_QUESTION | Khách hỏi mốc thời gian hay lịch. |
| LOCATION_UNKNOWN | Nhu cầu có liên quan khu vực và khu vực chưa rõ. |
| TRAVEL_CONFIRMATION_REQUIRED | Khả năng đến khu vực phục vụ cần xác minh. |
| GENERAL_CHAT | Nội dung giao lưu hoặc tham gia trò chơi. |
| DO_NOT_CONTACT | Khách yêu cầu dừng liên hệ. |

Các câu “OK”, “dạ” hoặc lời mời của người LIVE cần xét ngữ cảnh. Nếu thiếu bằng chứng về khách, để mục đó chờ phân tích. DKHLX ghi nhận coverage thiếu và yêu cầu nhân viên xem trước, nhập rồi duyệt kết quả. Nhân viên xử lý yêu cầu dừng liên hệ qua màn hình quyền liên hệ.

Trước khi chuyển gói ra ngoài, rà soát tên, địa chỉ và các dữ liệu cá nhân còn sót lại trong phần nội dung. Chỉ dùng dữ liệu giả hoặc nội dung đã có phê duyệt chia sẻ.
