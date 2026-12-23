# Mẫu lộ trình và checklist từng dịch vụ

Vào **Mẫu lộ trình**. Quản trị có thể mở mẫu còn hiệu lực và chọn **Đặt làm mặc định**, hoặc tạo phiên bản riêng. Với mẫu A1, Cấp đổi và Cấp mất, nút **Tạo bản từ mẫu gợi ý** chỉ chép nội dung vào biểu mẫu mới, không sửa mẫu đang dùng. Sau khi lưu, xem lại và đặt bản mới làm mặc định. Nếu chưa chọn mặc định riêng cho dịch vụ, ứng dụng dùng mẫu đang có hiệu lực theo thứ tự phiên bản hiện tại.

Mở **Checklist theo dịch vụ** để xem và công bố phiên bản giấy tờ mới. Lượt ghi danh mới nhận đúng lộ trình và checklist tương ứng. Hồ sơ cũ giữ nguyên các bước, giấy tờ, thời điểm và phiên bản đã có. Lộ trình hoặc checklist của dịch vụ không có cấu hình mới vẫn dùng quy tắc cũ. Công bố một checklist quản trị thủ công vẫn dùng được khi sản phẩm tắt giao diện xác minh giấy tờ V3; không tự bật phân hệ.

Nếu dịch vụ trên hồ sơ khác với dịch vụ trên mẫu, quản trị có thể chọn **Đổi về mẫu đúng dịch vụ**. API chỉ cho phép nếu hồ sơ đang chờ, không xếp lớp hoặc bàn giao, các bước chưa làm, giấy tờ chưa được nhập/xác minh và không có lịch sử thi, đào tạo hay giấy tờ đã thay đổi. Lần sửa có lý do và nhật ký trước/sau; giữ hồ sơ chính, khoản thu và hoạt động đã liên kết. Nếu đã phát sinh nghiệp vụ, dừng và giữ hồ sơ để rà soát, không xoá dữ liệu hoặc sửa trực tiếp SQLite. Không tự động sửa hàng loạt.

Bắt đầu / đánh dấu làm xong công đoạn thực hiện sử dụng ServicePaymentPolicy. Các bước tiếp nhận, kiểm tra, xác minh thông tin hoặc ghi danh vẫn có thể làm trước; không chặn nhập hồ sơ hoặc ghi thu. Không áp dụng quy tắc thu đủ cho dịch vụ được phép chia đợt.

Không nâng schema SQLite trong bản thay đổi riêng này. Giữ sao lưu được kiểm chứng và triển khai cùng thay đổi danh mục/tài chính để có đủ chính sách và tên dịch vụ.
