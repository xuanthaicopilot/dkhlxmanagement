'use strict';

const topics = [
    {id:'bat-dau', route:'guide',title:'Bắt đầu, lọc và sắp xếp',summary:'Tìm chức năng và làm việc với danh sách trên máy tính hoặc điện thoại.',
        steps:[
            'Trên điện thoại, bấm Mở menu. Chọn nhóm công việc rồi mở chức năng cần dùng. Menu chỉ hiện các chức năng tài khoản được cấp quyền.',
            'Dùng ô tìm kiếm hoặc bộ lọc của màn hình để thu hẹp kết quả. Nếu có nút Áp dụng, bấm nút đó rồi xem lại tổng số và trang hiện tại.',
            'Dùng Sắp xếp bảng hoặc bấm tiêu đề cột khi bảng hỗ trợ. Bộ lọc của báo cáo và chức năng xuất dữ liệu áp dụng theo phạm vi ghi trên màn hình.',
            'Có thể sao chép URL của một màn hình hoặc hồ sơ có đường dẫn riêng để mở lại sau. Người nhận liên kết cần đăng nhập và có quyền với hồ sơ.'
        ]},
    {id:'phan-quyen', route:'guide',title:'Vai trò, phân quyền và dữ liệu cá nhân',summary:'Chọn đúng tài khoản và hiểu phạm vi dữ liệu của mình.',
        sections:[
            {title:'Quản trị',steps:['Quản lý tài khoản, quyền, tích hợp, xuất dữ liệu, nhật ký và sao lưu. Khi bàn giao công việc, chọn đúng người phụ trách và ghi lý do.']},
            {title:'Tư vấn và điều phối',steps:['Tư vấn tiếp nhận Lead, theo dõi hội thoại và ghi danh trong phạm vi được giao. Điều phối xử lý học viên, giấy tờ, lớp, lịch, giáo viên và sát hạch theo phạm vi phụ trách.']},
            {title:'Tài chính',steps:['Xem dữ liệu cần thiết để quản lý học phí, số còn lại, bảng giá, thu hoặc hoàn, kỳ đối soát và báo cáo được cấp quyền.']},
            {title:'Học viên và đối tác',steps:['Học viên xem hồ sơ, lộ trình, lịch và học phí của mình. Đối tác xem hồ sơ được chia sẻ cho đơn vị và xác nhận bàn giao. Khi một hồ sơ không xuất hiện, kiểm tra liên kết tài khoản và trạng thái bàn giao.']},
            {title:'Đồng ý và xuất dữ liệu',steps:['Khi ghi đồng ý, nhập bằng chứng, kênh và thời điểm theo các trường được yêu cầu. Kiểm tra vai trò trước khi mở thông tin đã che. Khi xuất CSV, nhập lý do và giữ tệp ở nơi được phép.']}
        ]},
    {id:'hoc-vien',title:'Học viên 360 và lịch sử theo phiên LIVE',summary:'Xem mọi nhu cầu và lượt ghi danh của một người trong cùng màn hình.',
        steps:[
            'Mở Học viên 360. Dùng bộ lọc và thứ tự sắp xếp, rồi bấm tên học viên hoặc mã hồ sơ.',
            'Trong Ghi danh và nhu cầu, chọn lượt ghi danh cần xem. Mở Giấy tờ, Tiến độ, Học phí hoặc Sát hạch tùy quyền của tài khoản.',
            'Mở Lịch sử tương tác, chọn loại sự kiện hoặc phiên LIVE rồi bấm Áp dụng. Chọn Tải thêm để xem các sự kiện cũ hơn.'
        ]},
    {id:'mau-ho-so',title:'Mẫu giấy tờ và checklist V3',summary:'Công bố danh mục giấy tờ theo dịch vụ và theo dõi từng mục trong hồ sơ.',
        steps:[
            'Quản trị mở Mẫu giấy tờ, chọn dịch vụ, lập danh mục giấy tờ và đánh dấu những mục bắt buộc trước khi công bố phiên bản.',
            'Trong Học viên 360, mở một lượt ghi danh rồi chọn Giấy tờ. Khi kiểm tra xong, bấm Cập nhật để ghi trạng thái, mã tham chiếu nội bộ và ngày hết hạn nếu có.',
            'Dùng mã tham chiếu để tìm giấy tờ trong kho đã được duyệt. DKHLX lưu trạng thái và mã tham chiếu, việc lưu bản scan nằm ngoài màn hình này.'
        ]},
    {id:'lo-trinh',title:'Lộ trình phiên bản và xác minh tiến độ',summary:'Quản lý phiên bản quy trình và đọc tiến độ theo chứng cứ.',
        steps:[
            'Quản trị vào Lộ trình phiên bản, kiểm tra mẫu, dịch vụ và các bước. Chỉ công bố bản nháp đã được duyệt.',
            'Vào Học viên 360, chọn lượt ghi danh rồi mở Tiến độ. Xem số bước đã xử lý cùng trạng thái xác minh. Khi cần thao tác công đoạn hằng ngày, vào Học viên và mở Lộ trình học viên.',
            'Giữ riêng tiến độ nội bộ và kết quả do đối tác hoặc nguồn tích hợp cung cấp. Nguồn nhập tiến độ xác minh chỉ dùng sau khi được cấu hình và duyệt.'
        ]},
    {id:'gia-doi-soat',title:'Giá V3 và kỳ đối soát',summary:'Theo dõi giá theo hiệu lực, giá riêng và giao dịch đã đối chiếu.',
        steps:[
            'Trong Giá và đối soát, chọn Bảng giá. Kiểm tra giá gốc, giá báo và ngày hiệu lực theo dịch vụ. Quản trị công bố giá sau khi kiểm tra phạm vi áp dụng.',
            'Chọn đối tác hoặc địa điểm khi công bố giá riêng theo đơn vị. Trong Tài chính → Thỏa thuận phí, ghi học phí và phí giới thiệu đã chốt cho từng hồ sơ. Kỳ đối soát không tự quyết định số tiền trả CTV.',
            'Chọn Kỳ đối soát → Tạo kỳ đối soát. Gắn nguồn và xem các giao dịch trong kỳ. Quản trị bấm Đối soát rồi Chốt kỳ sau khi đối chiếu với chứng từ.'
        ]},
    {id:'sat-hach',title:'Theo dõi đợt sát hạch V3',summary:'Xem đợt sát hạch và tiến độ GPLX của từng học viên.',
        steps:[
            'Mở Sát hạch V3 để rà đợt, dịch vụ và đơn vị sát hạch. Mở Học viên 360 → Ghi danh → Sát hạch để xem trạng thái và lượt thi của từng người.',
            'Dùng Thi & cấp bằng cho thao tác V2 đang hiện trên giao diện như lập lịch thi, nhập kết quả, thi lại và ghi bàn giao. Đối chiếu ngày, người nhận và mã ký nhận trước khi lưu.'
        ]},
    {id:'bao-cao',title:'Báo cáo theo kỳ V3',summary:'Đối chiếu phễu, tiền, tiến độ và sát hạch trong một kỳ.',
        steps:[
            'Mở Báo cáo theo kỳ, đặt ngày bắt đầu, ngày kết thúc và các điều kiện thích hợp. Đọc riêng số hồ sơ, số tiền và kết quả sát hạch theo cụm báo cáo.',
            'Dùng cùng một khoảng ngày và cùng phạm vi quyền khi so sánh hai kết quả. Nếu có quyền xuất, dùng Xuất CSV và nhập lý do khi được yêu cầu.'
        ]},
    {id:'search',title:'Tìm kiếm toàn cục',summary:'Mở nhanh hồ sơ khi biết tên hoặc mã.',
        steps:['Nhập tên, số điện thoại hoặc mã vào ô tìm kiếm. Chọn đúng nhóm kết quả và đối chiếu thông tin trước khi mở hồ sơ. Kết quả phụ thuộc quyền của tài khoản.']},
    {id:'instructors',title:'Giáo viên',summary:'Quản lý giáo viên để phân công lịch đào tạo.',
        steps:['Mở Giáo viên, tạo hoặc cập nhật thông tin người dạy. Sau đó mở Lớp & lịch học, chọn giáo viên khi thêm hoặc sửa một buổi. Rà thời gian và lớp nếu hệ thống cảnh báo trùng lịch.']},
    {id:'pricing',title:'Bảng giá dịch vụ',summary:'Tra giá niêm yết trước khi báo giá hoặc ghi danh.',
        steps:['Chọn dịch vụ và rà các mức giá đang áp dụng. Khi học viên đã chốt mức riêng, ghi theo thỏa thuận của hồ sơ để dự toán công nợ đúng.']},
    {id:'reconciliation',title:'Đối soát quỹ',summary:'Đối chiếu tiền mặt và ngân hàng theo ngày.',
        steps:['Chọn ngày và phương thức thu. So khoản thu, hoàn và số ròng với chứng từ hoặc sao kê trước khi xác nhận. Rà mã giao dịch trong Tài chính nếu có khoản lệch.']},
    {id:'live-finance',title:'Chi phí và doanh thu LIVE',summary:'Đối chiếu hiệu quả kinh tế của các phiên.',
        steps:['Chọn kỳ và phiên LIVE. Ghi chi phí có chứng từ, rồi đọc riêng tiền đã thu và doanh thu được quy về phiên. Đồng nhất kỳ và cách quy nguồn trước khi so sánh.']},
    {id:'office-automation',title:'Nhắc việc vận hành',summary:'Kiểm tra tác vụ nhắc việc và lịch sử chạy.',
        steps:['Vào Nhắc việc vận hành, xem điều kiện, lịch sử và trạng thái. Dùng chế độ thử nếu có trước khi bật quy tắc. Rà việc được tạo trong danh sách Công việc.']},
    {id:'backups',title:'Sao lưu và kiểm tra khôi phục',summary:'Kiểm tra lượt sao lưu gần nhất và xử lý khi có lỗi.',
        steps:['Mở Sao lưu, xem tình trạng, giờ chạy và bản gần nhất. Nếu báo lỗi hoặc quá hạn, báo người vận hành. Thử khôi phục trên một bản sao cách ly trước khi có kế hoạch phục hồi hệ thống đang chạy.']},
    {id:'training-flow',route:'courses',title:'Xếp lớp, lịch học và điểm danh',
        summary:'Hoàn tất checklist, phân giáo viên và ghi giờ lý thuyết/thực hành.',
        screenshot:'/images/huong-dan-diem-danh.png',
        steps:[
            'Mở hồ sơ học viên. Xác nhận các mục bắt buộc trong Checklist hồ sơ rồi bấm Chỉnh sửa để xác nhận lớp đã chọn dự kiến.',
            'Mở Giáo viên để bổ sung người dạy. Ở Lớp & lịch học, chọn lớp, loại buổi, giáo viên, địa điểm và thời gian.',
            'Mở Điểm danh trong dòng lịch. Dùng QR trong khung giờ cho phép hoặc nhập trạng thái thủ công. Sau buổi, xác nhận số phút thực tế.',
            'Gõ vào Lọc trong bảng để thu hẹp các dòng đang xem. Chọn Sắp xếp bảng hoặc bấm tên cột trên máy tính.'
        ]},
    {id:'exams',title:'Thi, thi lại và trả bằng',summary:'Tạo đợt, theo dõi kết quả và ghi ký nhận.',
        steps:[
            'Tạo đợt thi theo hạng bằng, lịch và đối tác. Ghi danh dự thi từ hồ sơ đã đủ giấy tờ hoặc từ danh sách thí sinh.',
            'Sau giờ bắt đầu, ghi kết quả. Khi chưa đạt, chọn đợt mới để tạo lượt thi lại, nhập phí thỏa thuận trước khi thu.',
            'Sau khi đạt, mở Cấp và bàn giao bằng trong hồ sơ, ghi ngày/số bằng và căn cứ người nhận đã ký.'
        ]},
    {id:'tuition-plan',route:'finance',title:'Chia đợt học phí, hoàn tiền và biên nhận',
        summary:'Theo dõi khoản phải thu theo từng hạn và lưu chứng từ nội bộ.',
        steps:[
            'Mở hồ sơ tài chính và kiểm tra học phí thỏa thuận. Đặt các đợt theo ngày tăng dần với tổng bằng học phí.',
            'Ghi khoản thu hoặc hoàn, chọn phương thức và nhập mã chứng từ. Số thu ròng được phân bổ theo thứ tự đợt.',
            'Bấm Biên nhận ở dòng giao dịch để xem và in. Mở Đối soát quỹ để so lại tiền mặt, ngân hàng theo ngày.'
        ]},
    {id:'funnel',title:'Phễu ghi danh',summary:'So sánh nguồn, người phụ trách và đối tác theo khoảng ngày.',
        steps:[
            'Mở Báo cáo ghi danh và chọn khoảng ngày, đối tác hoặc nguồn. Dùng cột đã đóng và hoàn thành để kiểm tra từng nhóm.',
            'Mở Chi phí & doanh thu LIVE để nhập chi phí phiên. Báo cáo quy một Lead về phiên đầu tiên có bình luận đã ghi nhận.'
        ]},
    {id:'dashboard', title:'Tổng quan', summary:'Xem số liệu và chọn việc cần xử lý.',
        steps:[
            'Mở Tổng quan. Đọc các ô Lead tháng này, Đã ghi danh, Học viên đang học và Công việc chưa xong.',
            'Xem biểu đồ Nguồn Lead và Trạng thái Lead để biết khách đến từ đâu và đang ở bước nào.',
            'Nếu có việc quá hạn, mở Công việc và chọn Quá hạn. Các số liệu trên màn hình phụ thuộc quyền của tài khoản.'
        ]},
    {id:'leads', title:'Lead', summary:'Tiếp nhận nhu cầu và theo dõi đến lúc ghi danh.',
        steps:[
            'Bấm Thêm Lead. Nhập tên, số điện thoại, hạng bằng và nguồn. Nếu khách đã có hồ sơ cá nhân, mở hồ sơ đó và bấm Nhu cầu mới để giữ một hồ sơ cho cùng người.',
            'Đặt giờ hẹn khi khách đã chốt lịch. Nếu chưa chốt, tạo việc gọi lại. Quản trị có thể chọn tư vấn viên phụ trách khi tạo.',
            'Tìm theo tên hoặc số điện thoại. Mở Bộ lọc để lọc theo nguồn, hạng bằng, phân loại hoặc trạng thái liên hệ. Dùng Lưu bộ lọc để giữ cấu hình trên trình duyệt này.',
            'Mở Lead để chỉnh sửa trạng thái, xem Công việc hoặc vào Lịch sử & chăm sóc. Khi khách đủ điều kiện, bấm Ghi danh và chọn mẫu lộ trình cùng hạng bằng.',
            'Có thể chọn nhiều Lead đang mở rồi bấm Tạo việc cho Lead đã chọn. Quản trị có thể Xuất CSV theo bộ lọc.'
        ]},
    {id:'contacts', title:'Hồ sơ cá nhân', summary:'Giữ thông tin và các nhu cầu của một người trong cùng hồ sơ.',
        steps:[
            'Quản trị có thể bấm + Thêm hồ sơ cá nhân để lưu người mới mà không cần tạo Lead.',
            'Tìm hồ sơ theo tên hoặc số điện thoại. Đối chiếu tên và khu vực nếu nhiều người dùng chung một số.',
            'Dùng Nhu cầu mới để gắn một Lead khác vào hồ sơ. Dùng Ghi danh khi cần mở hồ sơ học viên trực tiếp.',
            'Quản trị có thể bấm Sửa để cập nhật thông tin và ghi căn cứ chia sẻ cho đối tác. Việc đồng ý chia sẻ hồ sơ và quyền nhắn tư vấn được ghi ở hai nơi riêng.'
        ]},
    {id:'students', title:'Học viên', summary:'Theo dõi ghi danh, checklist và bàn giao đào tạo.',
        steps:[
            'Chọn + Thêm học viên nếu đã chốt ở ngoài. Nếu số điện thoại trùng, đối chiếu và chọn hồ sơ có sẵn. Không tạo Lead.',
            'Tìm theo tên hoặc trạng thái, rồi mở hồ sơ để xem đối tác, lớp, lộ trình và công việc.',
            'Trong Lộ trình học viên, bấm Cập nhật ở từng công đoạn. Trong Checklist hồ sơ, thêm mục và xác nhận khi đã kiểm tra.',
            'Dùng Chỉnh sửa để xếp lớp hoặc chọn đối tác. Khi bàn giao, ghi căn cứ chia sẻ và cập nhật trạng thái bàn giao phù hợp.',
            'Khi hoàn thành hồ sơ, kiểm tra các công đoạn đã hoàn tất hoặc được bỏ qua có chủ đích. Khi hủy hồ sơ đã thu tiền, chuyển việc đối chiếu sang Tài chính.'
        ]},
    {id:'tasks', title:'Công việc và bàn giao CTV', summary:'Giao việc, đặt lịch và chốt kết quả.',
        steps:[
            'Mở Công việc và chọn Thêm công việc. Chọn loại việc, người xử lý và hạn phù hợp. Với cuộc hẹn, nhập giờ đã thống nhất.',
            'Dùng Quá hạn để rà việc chưa xong và Cần chốt để tìm các cuộc hẹn đã qua giờ. Chọn Chốt kết quả để lưu kết quả và bước tiếp theo.',
            'Nếu đổi giờ, dùng Dời lịch hoặc Dời hạn. Nếu đang đợi phản hồi, dùng Đang chờ và đặt hạn rà soát.',
            'Quản trị có thể mở Lead hoặc hồ sơ học viên, bấm Bàn giao CTV, xem các việc sẽ chuyển rồi chọn người mới, nhập lý do và lưu. Dùng Cần phân công để rà việc hoặc hồ sơ thiếu người phụ trách.'
        ]},
    {id:'courses', title:'Lớp & lịch học', summary:'Tạo lớp và lên lịch từng buổi đào tạo.',
        steps:[
            'Tạo đối tác đang hoạt động trước. Trong Lớp & lịch học, bấm Tạo lớp và chọn hạng bằng, đối tác, sức chứa cùng ngày bắt đầu.',
            'Tạo từng buổi học bằng chức năng thêm lịch. Nhập tên buổi, địa điểm, ngày giờ bắt đầu và kết thúc.',
            'Khi xếp lớp cho học viên, chọn lớp phù hợp hạng bằng và đối tác. Hệ thống kiểm tra chỗ trống khi ghi.'
        ]},
    {id:'partners', title:'Đối tác', summary:'Quản lý đơn vị đào tạo và thông tin phối hợp.',
        steps:[
            'Tạo đối tác với tên đơn vị và thông tin liên hệ. Đặt trạng thái hoạt động để có thể chọn khi tạo lớp hoặc ghi danh.',
            'Khi cần cấp tài khoản, quản trị vào Tài khoản, chọn vai trò Đối tác và liên kết đúng đơn vị. Hồ sơ xuất hiện cho đối tác sau khi bàn giao và có căn cứ chia sẻ.'
        ]},
    {id:'templates', title:'Mẫu lộ trình', summary:'Định nghĩa các công đoạn cho từng hạng bằng.',
        steps:[
            'Quản trị bấm Tạo mẫu, chọn hạng bằng và nhập mỗi công đoạn trên một dòng. Có thể ghi dạng Kiểm tra hồ sơ | 7 để đặt hạn dự kiến.',
            'Mở mẫu để xem trình tự. Khi quy trình thay đổi, tạo phiên bản mới. Hồ sơ đã ghi danh tiếp tục dùng bản lộ trình được sao chép trước đó.'
        ]},
    {id:'finance', title:'Tài chính', summary:'Ghi nhận học phí, phí giới thiệu và công nợ.',
        steps:[
            'Tìm học viên và mở Thỏa thuận phí. Giá chốt chưa cộng phí. Tự khám không thu tiền khám; khám tại trung tâm cộng 200.000 ₫. Chỉ đánh dấu tra cứu hoặc cập nhật thông tin khi phát sinh trong cấp mất, cấp đổi.',
            'Chọn cách tính lãi: dịch vụ dùng tổng sau điều chỉnh, thu hộ chỉ dùng phí giới thiệu. Trừ đúng phần giá vốn trung tâm chịu. Để trống chi phí chưa biết. Không tính hồ sơ hủy hay thiếu dữ liệu vào lãi gộp dự kiến.',
            'Nếu tổng thay đổi, kiểm tra số tiền và đặt lại lịch đóng. Hạn chung chỉ áp dụng khi chưa chia đợt.',
            'Bấm Giao dịch, chọn loại thu hoặc hoàn, bên nhận, số tiền VND, ngày và mã chứng từ. Đối chiếu chứng từ trước khi lưu.',
            'Kiểm tra số thu ròng và số còn lại sau giao dịch. Nếu hạch toán nhầm, ghi nhận nghiệp vụ hoàn hoặc điều chỉnh theo quy trình đã duyệt. Giao dịch cũ được giữ để đối soát.'
        ]},
    {id:'attribution', title:'Đối soát CTV (thử)', summary:'Đối chiếu lần phân công, sự kiện và giao dịch liên quan.',
        steps:[
            'Mở báo cáo, lọc theo cột mốc hoặc các điều kiện đang cần đối chiếu, rồi đọc CTV tại thời điểm sự kiện và tài khoản xác nhận.',
            'Đối chiếu mã giao dịch trước khi tổng hợp vì một khoản thu/hoàn có thể được dẫn từ nhiều sự kiện. Xác minh riêng các hồ sơ thiếu lịch sử trước mốc nâng cấp.',
            'Dùng kết quả làm dữ liệu kiểm tra. Trung tâm vẫn cần chốt quy tắc hoa hồng trước khi chi trả.'
        ]},
    {id:'calendar', title:'Lịch & tích hợp', summary:'Đưa lịch công việc và lịch đào tạo lên ứng dụng lịch.',
        steps:[
            'Bấm Tải lịch ICS và nhập tệp vào ứng dụng lịch đang dùng. Tiêu đề sự kiện dùng mã nội bộ.',
            'Nếu đơn vị đã cấu hình Google Calendar, quản trị có thể đăng lịch một chiều theo nút trên màn hình. Xem trạng thái tích hợp trước khi sử dụng.'
        ]},
    {id:'live', title:'TikTok LIVE', summary:'Tạo kênh, xem phiên và đối chiếu bình luận đã nhận.',
        steps:[
            'Bấm Thêm kênh. Đặt ID kênh ổn định, ví dụ tiktok-khuyenmai. Điền username TikTok và tên hiển thị. Dùng lại cùng kênh khi mở các phiên sau.',
            'Bấm Cho phép nhận khi môi trường và phạm vi thu thập đã được duyệt. Khi cần, bấm Dừng nhận để khóa tiếp nhận ở DKHLX.',
            'Khi chạy thử bằng tệp, chọn Nhập tệp JSON và chọn kênh. Tệp mẫu nằm trong bộ kết nối Windows. Nhập lại cùng sự kiện để kiểm tra chống trùng.',
            'Mở phiên để xem Bình luận, Đang chờ, Lỗi và Gián đoạn. Chọn Lead trong phiên hoặc tên khách để kiểm tra dữ liệu đã gắn. Dùng Thử lại cho sự kiện lỗi sau khi đã xử lý nguyên nhân.'
        ]},
    {id:'connector', route:'integrations', title:'Kết nối LIVE từ Windows', summary:'Tải launcher, thử bằng điện thoại và cấu hình nhận dữ liệu.',
        sections:[
            {title:'Cài trên máy Windows',steps:[
                'Tải và giải nén cả bộ vào một thư mục riêng. Máy tính chạy launcher cần Node.js 24. Cách nhận trực tiếp dùng thư viện tiktok-live-connector đi kèm cấu hình của bộ kết nối.',
                'Mở Start-Live.cmd. Để thử giao diện, giữ Chế độ thử và thêm tối đa ba username giả. Để dừng một kênh, chọn dòng của kênh rồi bấm Dừng kênh đã chọn.'
            ]},
            {title:'Kiểm tra LIVE điện thoại',steps:[
                'Phát LIVE trên điện thoại bằng tài khoản bạn được phép thử. Trong Start-Live.cmd, nhập @username rồi bấm Kiểm tra LIVE điện thoại.',
                'Khi đã kết nối, dùng tài khoản thử gửi đúng mã DKHLX hiển thị. Cửa sổ báo Đạt nếu nhận đúng mã trong 90 giây. Bài thử kiểm tra kết nối nguồn và không lưu bình luận vào DKHLX.'
            ]},
            {title:'Lưu bình luận vào DKHLX',steps:[
                'Quản trị chuẩn bị kênh, credential Ghi sự kiện LIVE và quyền lưu bình luận. Trong launcher, bỏ Chế độ thử rồi cấu hình một lần địa chỉ HTTPS, credential và thư mục thư viện đã cài.',
                'Nhập @username rồi bấm Thêm kênh LIVE cho mỗi kênh đang phát. Theo dõi số Nhận, Chờ và Lỗi, sau đó mở TikTok LIVE trong DKHLX để đối chiếu phiên và bình luận.'
            ]},
            {title:'Dùng TikFinity Desktop',steps:[
                'Mở TikFinity Desktop và kết nối phiên. Mở connector/TikFinity.cmd trên cùng máy.',
                'Điền HTTPS, credential, Room ID dạng số và thời điểm bắt đầu. Bấm Kiểm tra TikFinity Desktop rồi Bắt đầu nhận cho phiên này.'
            ]},
            {title:'Khi chưa thấy bình luận trong DKHLX',steps:[
                'Nếu bản thử báo Đạt nhưng danh sách trống, kiểm tra Chế độ tiếp nhận trong Ứng dụng tích hợp và trạng thái Cho phép nhận của kênh.',
                'Nếu bị từ chối credential, kiểm tra tên kênh, phạm vi Ghi sự kiện LIVE và hạn dùng. Khi Euler Stream giới hạn yêu cầu, chờ hạn mức phục hồi trước khi kết nối lại.'
            ]}
        ]},
    {id:'integrations', title:'Ứng dụng tích hợp và credential', summary:'Cấp một credential giới hạn cho từng kênh và quản lý hiệu lực.',
        steps:[
            'Tạo kênh trong TikTok LIVE trước. Vào Quản trị → Ứng dụng tích hợp → Tạo ứng dụng, đặt tên, chọn đúng kênh, nhập thời hạn và bật Ghi sự kiện LIVE cho launcher.',
            'Bấm Lưu rồi Sao chép credential. Dán vào phần cấu hình kênh trên máy Windows. Trang chỉ hiện chuỗi khóa ngay sau khi tạo hoặc đổi khóa.',
            'Kiểm tra Lần cuối và Hết hạn. Nếu cần thay khóa, bấm Đổi khóa và cập nhật launcher. Nếu ngừng dùng hoặc lộ khóa, bấm Thu hồi.',
            'Nếu màn hình báo Đang tắt, môi trường chưa nhận bình luận từ connector. Nếu báo Dữ liệu thử, dùng tệp QA. Tiếp nhận thật chỉ dùng khi môi trường và kênh đã được cho phép.'
        ]},
    {id:'care', route:'leads', title:'Lịch sử, điểm Lead và quyền liên hệ', summary:'Xem bình luận, phân loại, số điện thoại và căn cứ tư vấn.',
        steps:[
            'Mở một Lead rồi chọn Lịch sử & chăm sóc. Kiểm tra nguồn, hạng bằng, bình luận và thời gian tương tác gần nhất trước khi liên hệ.',
            'Dùng các bộ lọc trong Lịch sử tương tác để xem riêng LIVE, Tin nhắn, Công việc hoặc Ghi danh.',
            'Có thể bấm Điều chỉnh điểm trên Lead đang mở nếu đánh giá hiện tại chưa sát. Dùng Quyền liên hệ để ghi theo kênh, mục đích và bằng chứng.',
            'Khi khách từ chối, chọn Đã từ chối và ghi bằng chứng. Quyết định rút quyền tư vấn sẽ dừng hội thoại tương ứng và hủy các bản nháp đang chờ.'
        ]},
    {id:'inbox', title:'Hộp thư', summary:'Mở hội thoại đã xác minh, rà số điện thoại và chuẩn bị nội dung tư vấn.',
        steps:[
            'Tìm khách hoặc lọc theo kênh. Quản trị dùng Liên kết hội thoại để gắn đúng Lead, ID hội thoại từ nền tảng và bằng chứng xác minh.',
            'Mở hội thoại rồi xem tin nhắn, trạng thái đã đọc và tùy chọn Nhân viên tiếp quản.',
            'Khi có số điện thoại cần kiểm tra, bấm Xác minh SĐT và ghi căn cứ. Số trùng hoặc xung đột cần xác minh riêng.',
            'Dùng Soạn nháp để chuẩn bị nội dung. Duyệt sau khi có quyền tư vấn hợp lệ. Gửi tự động TikTok và Zalo OA hiện đang tắt.'
        ]},
    {id:'automation', title:'Tự động hóa', summary:'Thiết lập điều kiện tạo công việc chăm sóc.',
        steps:[
            'Chọn Tạo quy tắc, đặt tên, chọn sự kiện kích hoạt và điều kiện, ví dụ Có Lead mới và Chưa có SĐT.',
            'Chọn Chạy thử để rà kết quả, hoặc Cần duyệt để lượt chạy xuất hiện trong lịch sử và chờ quản trị duyệt trước khi tạo việc.',
            'Theo dõi Lịch sử thực thi và bấm Duyệt tạo việc khi còn phù hợp. Các quy tắc hiện tại tạo công việc nội bộ.'
        ]},
    {id:'live-performance', title:'Hiệu quả LIVE', summary:'So sánh tương tác quan sát được giữa các phiên, ngày, tuần và tháng.',
        steps:[
            'Mở Báo cáo → Hiệu quả LIVE. Chọn kênh, khoảng ngày và nhóm thời gian.',
            'Đổi chỉ số xu hướng hoặc chọn 2–4 phiên để so sánh. Đọc số tài khoản bình luận cùng bình luận/phút.',
            'Phiên chưa đóng, quá ngắn hoặc có gián đoạn không được tính bình luận/phút. Tỷ lệ trên toàn bộ người xem cần mẫu số người xem duy nhất.'
        ]},
    {id:'conversion', title:'LIVE · Báo cáo chăm sóc', summary:'Đo từ bình luận và khách đến Lead, số liên hệ và ghi danh.',
        steps:[
            'Mở LIVE · Báo cáo chăm sóc và chọn Lọc báo cáo theo kênh, phiên, hạng bằng hoặc người phụ trách.',
            'Đọc riêng số bình luận, khách duy nhất và Lead. Một khách có thể bình luận nhiều lần hoặc tạo Lead cho một nhu cầu khác.',
            'So sánh Lead có SĐT, khách phản hồi và ghi danh để xem khách đang dừng ở bước nào.'
        ]},
    {id:'import', title:'Import / Export', summary:'Nhập Lead có xem trước và xuất dữ liệu theo quyền.',
        steps:[
            'Trong Import / Export, tải tệp mẫu rồi giữ đúng cột. Lưu CSV dưới dạng UTF-8 và giữ số điện thoại dạng văn bản trong bảng tính.',
            'Chọn tệp, xem kết quả kiểm tra và xử lý lỗi hoặc trùng trước khi bấm Xác nhận nhập.',
            'Tải bản xuất phù hợp mục đích. Khi cần lấy nhóm Lead đang lọc, mở màn hình Lead và chọn Xuất CSV theo bộ lọc.'
        ]},
    {id:'users', title:'Tài khoản', summary:'Cấp vai trò và liên kết đúng hồ sơ.',
        steps:[
            'Bấm Tạo tài khoản, nhập tên đăng nhập, tên hiển thị và mật khẩu tạm. Cấp vai trò theo nhiệm vụ.',
            'Tài khoản Học viên cần mã hồ sơ cá nhân. Tài khoản Đối tác cần đơn vị đã tạo. Gửi thông tin đăng nhập qua kênh riêng.',
            'Dùng Vô hiệu hóa khi nhân sự ngừng công việc. Nếu còn Lead hoặc lịch hẹn, rà bàn giao và hàng Cần phân công.'
        ]},
    {id:'audit', title:'Nhật ký', summary:'Xác định ai đã thao tác và lúc nào.',
        steps:[
            'Mở Nhật ký rồi dò theo thời gian, mã đối tượng và loại thao tác.',
            'Mở hồ sơ tương ứng để đối chiếu với Lịch sử nghiệp vụ khi cần kiểm tra chi tiết bàn giao, lịch hẹn hay quyền liên hệ.'
        ]},
    {id:'portal', title:'Cổng học viên và đối tác', summary:'Xem hồ sơ được cấp quyền và tiến độ đào tạo.',
        steps:[
            'Mở Hồ sơ của tôi và chọn lần ghi danh cần xem. Học viên có thể kiểm tra công đoạn, checklist, lịch học và học phí của mình.',
            'Đối tác xem hồ sơ do trung tâm bàn giao, xác nhận tiếp nhận hoặc từ chối và cập nhật các bước được giao khi hồ sơ đang mở.',
            'Nếu chưa thấy hồ sơ, đề nghị trung tâm kiểm tra liên kết tài khoản và trạng thái bàn giao.'
        ]}
];

let guideTopic = '';
let guideQuery = '';

function registerGuide() {
    menu.push(['guide','Hướng dẫn sử dụng','?',['Admin','Advisor','Coordinator','Finance','Student','Partner']]);
    screens.guide = guideScreen;
}

function openGuide(topic='') {
    guideTopic=topic;
    guideQuery='';
    return navigate('guide');
}

function canOpenGuide(entry) {
    return menu.some(([id,,,roles])=>id===(entry.route||entry.id) && roles.includes(me.role));
}

function guideFold(value) {
    return value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d');
}

async function guideScreen(token) {
    const guideGroups = [
        ['Bắt đầu', ['guide']],
        ...navigationGroups.filter(([, ids]) => !ids.includes('guide'))
    ];
    const available = topics.filter(canOpenGuide);
    const visible = guideGroups.flatMap(([, ids]) =>
        ids.flatMap(id => available.filter(topic => (topic.route || topic.id) === id)));
    const active = visible.find(t=>t.id===guideTopic);
    if(token!==loadId)return;
    const search=searchBox(guideQuery,query=>{
        guideQuery=query;
        guideTopic='';
        void navigate('guide');
    },'Tìm chức năng hoặc thao tác');
    const matching=visible.filter(entry=>{
        const terms=entry.steps || entry.sections.flatMap(section=>[section.title,...section.steps]);
        return guideFold([entry.title,entry.summary,...terms].join(' ')).includes(guideFold(guideQuery));
    });
    const sections = guideGroups.flatMap(([group, ids]) => {
        const entries = matching.filter(topic => ids.includes(topic.route || topic.id));
        return entries.length ? [panel(group, el('ul', 'guide-list', entries.map(topic =>
            el('li', '', btn(topic.title, () => openGuide(topic.id), 'guide-topic'),
                el('small', 'muted', topic.summary)))))] : [];
    });
    const previous=active?visible[visible.indexOf(active)-1]:null;
    const next=active?visible[visible.indexOf(active)+1]:null;
    const target=active?menu.find(([id])=>id===(active.route||active.id)):null;
    const stepList=steps=>el('ol','guide-steps',steps.map(step=>el('li','',step)));
    show(el('section','panel',el('div','row guide-controls',search,
        active?btn('Mục lục',()=>openGuide()):null)),
        active?panel(active.title,el('p','muted',active.summary),
            active.id==='connector'?el('div','row',link('Tải bộ kết nối Windows','/api/integrations/connector-kit')):null,
            active.sections?active.sections.map(section=>el('section','guide-section',el('h3','',section.title),stepList(section.steps)))
                :stepList(active.steps),
            active.screenshot?guideScreenshot(active):null,
            el('div','row guide-controls',
                target[0]!=='guide'?btn('Mở '+target[1],()=>navigate(target[0]),'primary'):null,
                previous?btn('Bài trước',()=>openGuide(previous.id)):null,
                next?btn('Bài tiếp theo',()=>openGuide(next.id)):null))
            :sections.length?el('div','grid guide-catalog',sections):el('p','empty','Không tìm thấy chức năng phù hợp.'));
}

function guideScreenshot(topic) {
    const image=el('img','guide-screenshot');
    image.src=topic.screenshot;
    image.alt='Màn hình điểm danh trên điện thoại với dữ liệu minh họa';
    image.loading='lazy';
    return el('figure','guide-example',image,el('figcaption','muted small','Màn hình điểm danh với dữ liệu minh họa.'));
}
