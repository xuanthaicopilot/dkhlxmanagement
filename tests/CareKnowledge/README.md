# Kiểm thử hợp đồng Knowledge Base (không phải nội dung GPLX)

Chạy `dotnet run --project tests/CareKnowledge`. Fixture chỉ có trong bộ nhớ / file tạm. Không dùng làm KB thật.

Reader chỉ đọc bản xuất JSON nội bộ của kho tri thức; không import, duyệt, xuất bản hay thay đổi kho gốc. File cấu hình phải nằm ngoài wwwroot và thư mục Git, chỉ cho tiến trình đọc; bên xuất cần ghi file mới rồi đổi tên nguyên tử. Không đưa dữ liệu khách, tài liệu nội bộ hoặc bài/chủ trương chưa duyệt vào file. Mỗi dòng đại diện cho **một câu trả lời hoàn chỉnh chỉ gồm nội dung của một claim đã duyệt**, có version bất biến, một dẫn chứng chính thức đã xác minh. Không dùng cho câu trả lời hỗn hợp nhiều claim. Tên trường và giá trị minh họa trong Program.cs. Mốc ngày Việt Nam là [effectiveFrom, effectiveUntil), null khi không có ngày kết thúc đã biết. Aliases so khớp toàn bộ câu, không suy đoán từ khoá; service/region là mã ổn định, * trong snapshot chỉ khi áp dụng cho mọi giá trị.

Review/Quarantine vẫn có thể tồn tại trong kho riêng, nhưng không làm nguồn trả lời. DUNG không phải Published. Mục cần chứng minh thêm dữ kiện, có xung đột, dự thảo, sai địa bàn hoặc bằng chứng không rõ thì không trả lời tự động. Không có dịch vụ API ngoài, không gửi tin; ngay cả kết quả hợp lệ chỉ là bản nháp. Kiểm tra domain là lớp chặn phụ: nguồn và điều khoản phải được người duyệt xác minh trong KB gốc. Với phí dịch vụ nội bộ không có nguồn pháp lý tương ứng, chuyển người phụ trách, không gán phí cho một văn bản nhà nước.

Bản nháp ghim định danh itemId, version, claimId và sourceId bắt buộc; mỗi mã tối đa 128 ký tự, câu trả lời tối đa 3.000 ký tự.
