'use strict';

const topics = [
    {id:'training-flow',route:'courses',group:'Đào tạo',title:'Xếp lớp, lịch học và điểm danh',
        summary:'Hoàn tất checklist, phân giáo viên và ghi giờ lý thuyết/thực hành.',
        screenshot:'/images/huong-dan-diem-danh.png',
        steps:[
            'Mở hồ sơ học viên. Xác nhận các mục bắt buộc trong Checklist hồ sơ rồi bấm Chỉnh sửa để xác nhận lớp đã chọn dự kiến.',
            'Mở Giáo viên để bổ sung người dạy. Ở Lớp & lịch học, chọn lớp, loại buổi, giáo viên, địa điểm và thời gian.',
            'Mở Điểm danh trong dòng lịch. Dùng QR trong khung giờ cho phép hoặc nhập trạng thái thủ công. Sau buổi, xác nhận số phút thực tế.',
            'Gõ vào Lọc trong bảng để thu hẹp các dòng đang xem. Chọn Sắp xếp bảng hoặc bấm tên cột trên máy tính.'
        ]},
    {id:'exams',group:'Đào tạo',title:'Thi, thi lại và trả bằng',summary:'Tạo đợt, theo dõi kết quả và ghi ký nhận.',
        steps:[
            'Tạo đợt thi theo hạng bằng, lịch và đối tác. Ghi danh dự thi từ hồ sơ đã đủ giấy tờ hoặc từ danh sách thí sinh.',
            'Sau giờ bắt đầu, ghi kết quả. Khi chưa đạt, chọn đợt mới để tạo lượt thi lại, nhập phí thỏa thuận trước khi thu.',
            'Sau khi đạt, mở Cấp và bàn giao bằng trong hồ sơ, ghi ngày/số bằng và căn cứ người nhận đã ký.'
        ]},
    {id:'tuition-plan',route:'finance',group:'Tài chính',title:'Chia đợt học phí, hoàn tiền và biên nhận',
        summary:'Theo dõi khoản phải thu theo từng hạn và lưu chứng từ nội bộ.',
        steps:[
            'Mở hồ sơ tài chính và kiểm tra học phí thỏa thuận. Đặt các đợt theo ngày tăng dần với tổng bằng học phí.',
            'Ghi khoản thu hoặc hoàn, chọn phương thức và nhập mã chứng từ. Số thu ròng được phân bổ theo thứ tự đợt.',
            'Bấm Biên nhận ở dòng giao dịch để xem và in. Mở Đối soát quỹ để so lại tiền mặt, ngân hàng theo ngày.'
        ]},
    {id:'funnel',group:'Phân tích',title:'Phễu ghi danh',summary:'So sánh nguồn, người phụ trách và đối tác theo khoảng ngày.',
        steps:[
            'Mở Báo cáo ghi danh và chọn khoảng ngày, đối tác hoặc nguồn. Dùng cột đã đóng và hoàn thành để kiểm tra từng nhóm.',
            'Mở Chi phí & doanh thu LIVE để nhập chi phí phiên. Báo cáo quy một Lead về phiên đầu tiên có bình luận đã ghi nhận.'
        ]},
    {id:'dashboard', group:'Bắt đầu', title:'Tổng quan', summary:'Xem số liệu và chọn việc cần xử lý.',
        steps:[
            'Mở Tổng quan. Đọc các ô Lead tháng này, Đã ghi danh, Học viên đang học và Công việc chưa xong.',
            'Xem biểu đồ Nguồn Lead và Trạng thái Lead để biết khách đến từ đâu và đang ở bước nào.',
            'Nếu có việc quá hạn, mở Công việc và chọn Quá hạn. Các số liệu trên màn hình phụ thuộc quyền của tài khoản.'
        ]},
    {id:'leads', group:'Khách hàng và ghi danh', title:'Lead', summary:'Tiếp nhận nhu cầu và theo dõi đến lúc ghi danh.',
        steps:[
            'Bấm Thêm Lead. Nhập tên, số điện thoại, hạng bằng và nguồn. Nếu khách đã có hồ sơ cá nhân, mở hồ sơ đó và bấm Nhu cầu mới để giữ một hồ sơ cho cùng người.',
            'Đặt giờ hẹn khi khách đã chốt lịch. Nếu chưa chốt, tạo việc gọi lại. Quản trị có thể chọn tư vấn viên phụ trách khi tạo.',
            'Tìm theo tên hoặc số điện thoại. Mở Bộ lọc để lọc theo nguồn, hạng bằng, phân loại hoặc trạng thái liên hệ. Dùng Lưu bộ lọc để giữ cấu hình trên trình duyệt này.',
            'Mở Lead để chỉnh sửa trạng thái, xem Công việc hoặc vào Lịch sử & chăm sóc. Khi khách đủ điều kiện, bấm Ghi danh và chọn mẫu lộ trình cùng hạng bằng.',
            'Có thể chọn nhiều Lead đang mở rồi bấm Tạo việc cho Lead đã chọn. Quản trị có thể Xuất CSV theo bộ lọc.'
        ]},
    {id:'contacts', group:'Khách hàng và ghi danh', title:'Hồ sơ cá nhân', summary:'Giữ thông tin và các nhu cầu của một người trong cùng hồ sơ.',
        steps:[
            'Tìm hồ sơ theo tên hoặc số điện thoại. Đối chiếu tên và khu vực nếu nhiều người dùng chung một số.',
            'Dùng Nhu cầu mới để gắn một Lead khác vào hồ sơ. Dùng Ghi danh khi cần mở hồ sơ học viên trực tiếp.',
            'Quản trị có thể bấm Sửa để cập nhật thông tin và ghi căn cứ chia sẻ cho đối tác. Việc đồng ý chia sẻ hồ sơ và quyền nhắn tư vấn được ghi ở hai nơi riêng.'
        ]},
    {id:'students', group:'Khách hàng và ghi danh', title:'Học viên', summary:'Theo dõi ghi danh, checklist và bàn giao đào tạo.',
        steps:[
            'Tìm theo tên hoặc trạng thái, rồi mở hồ sơ để xem đối tác, lớp, lộ trình và công việc.',
            'Trong Lộ trình học viên, bấm Cập nhật ở từng công đoạn. Trong Checklist hồ sơ, thêm mục và xác nhận khi đã kiểm tra.',
            'Dùng Chỉnh sửa để xếp lớp hoặc chọn đối tác. Khi bàn giao, ghi căn cứ chia sẻ và cập nhật trạng thái bàn giao phù hợp.',
            'Khi hoàn thành hồ sơ, kiểm tra các công đoạn đã hoàn tất hoặc được bỏ qua có chủ đích. Khi hủy hồ sơ đã thu tiền, chuyển việc đối chiếu sang Tài chính.'
        ]},
    {id:'tasks', group:'Vận hành và tài chính', title:'Công việc và bàn giao CTV', summary:'Giao việc, đặt lịch và chốt kết quả.',
        steps:[
            'Mở Công việc và chọn Thêm công việc. Chọn loại việc, người xử lý và hạn phù hợp. Với cuộc hẹn, nhập giờ đã thống nhất.',
            'Dùng Quá hạn để rà việc chưa xong và Cần chốt để tìm các cuộc hẹn đã qua giờ. Chọn Chốt kết quả để lưu kết quả và bước tiếp theo.',
            'Nếu đổi giờ, dùng Dời lịch hoặc Dời hạn. Nếu đang đợi phản hồi, dùng Đang chờ và đặt hạn rà soát.',
            'Quản trị có thể mở Lead hoặc hồ sơ học viên, bấm Bàn giao CTV, xem các việc sẽ chuyển rồi chọn người mới, nhập lý do và lưu. Dùng Cần phân công để rà việc hoặc hồ sơ thiếu người phụ trách.'
        ]},
    {id:'courses', group:'Vận hành và tài chính', title:'Lớp & lịch học', summary:'Tạo lớp và lên lịch từng buổi đào tạo.',
        steps:[
            'Tạo đối tác đang hoạt động trước. Trong Lớp & lịch học, bấm Tạo lớp và chọn hạng bằng, đối tác, sức chứa cùng ngày bắt đầu.',
            'Tạo từng buổi học bằng chức năng thêm lịch. Nhập tên buổi, địa điểm, ngày giờ bắt đầu và kết thúc.',
            'Khi xếp lớp cho học viên, chọn lớp phù hợp hạng bằng và đối tác. Hệ thống kiểm tra chỗ trống khi ghi.'
        ]},
    {id:'partners', group:'Vận hành và tài chính', title:'Đối tác', summary:'Quản lý đơn vị đào tạo và thông tin phối hợp.',
        steps:[
            'Tạo đối tác với tên đơn vị và thông tin liên hệ. Đặt trạng thái hoạt động để có thể chọn khi tạo lớp hoặc ghi danh.',
            'Khi cần cấp tài khoản, quản trị vào Tài khoản, chọn vai trò Đối tác và liên kết đúng đơn vị. Hồ sơ xuất hiện cho đối tác sau khi bàn giao và có căn cứ chia sẻ.'
        ]},
    {id:'templates', group:'Vận hành và tài chính', title:'Mẫu lộ trình', summary:'Định nghĩa các công đoạn cho từng hạng bằng.',
        steps:[
            'Quản trị bấm Tạo mẫu, chọn hạng bằng và nhập mỗi công đoạn trên một dòng. Có thể ghi dạng Kiểm tra hồ sơ | 7 để đặt hạn dự kiến.',
            'Mở mẫu để xem trình tự. Khi quy trình thay đổi, tạo phiên bản mới. Hồ sơ đã ghi danh tiếp tục dùng bản lộ trình được sao chép trước đó.'
        ]},
    {id:'finance', group:'Vận hành và tài chính', title:'Tài chính', summary:'Ghi nhận học phí, phí giới thiệu và công nợ.',
        steps:[
            'Tìm học viên trong Tài chính và mở hồ sơ. Dùng Thỏa thuận phí để ghi học phí và phí giới thiệu thành hai khoản riêng.',
            'Bấm Giao dịch, chọn loại thu hoặc hoàn, bên nhận, số tiền VND, ngày và mã chứng từ. Đối chiếu chứng từ trước khi lưu.',
            'Kiểm tra số thu ròng và số còn lại sau giao dịch. Nếu hạch toán nhầm, ghi nhận nghiệp vụ hoàn hoặc điều chỉnh theo quy trình đã duyệt. Giao dịch cũ được giữ để đối soát.'
        ]},
    {id:'attribution', group:'Vận hành và tài chính', title:'Đối soát CTV (thử)', summary:'Đối chiếu lần phân công, sự kiện và giao dịch liên quan.',
        steps:[
            'Mở báo cáo, lọc theo cột mốc hoặc các điều kiện đang cần đối chiếu, rồi đọc CTV tại thời điểm sự kiện và tài khoản xác nhận.',
            'Đối chiếu mã giao dịch trước khi tổng hợp vì một khoản thu/hoàn có thể được dẫn từ nhiều sự kiện. Xác minh riêng các hồ sơ thiếu lịch sử trước mốc nâng cấp.',
            'Dùng kết quả làm dữ liệu kiểm tra. Trung tâm vẫn cần chốt quy tắc hoa hồng trước khi chi trả.'
        ]},
    {id:'calendar', group:'Vận hành và tài chính', title:'Lịch & tích hợp', summary:'Đưa lịch công việc và lịch đào tạo lên ứng dụng lịch.',
        steps:[
            'Bấm Tải lịch ICS và nhập tệp vào ứng dụng lịch đang dùng. Tiêu đề sự kiện dùng mã nội bộ.',
            'Nếu đơn vị đã cấu hình Google Calendar, quản trị có thể đăng lịch một chiều theo nút trên màn hình. Xem trạng thái tích hợp trước khi sử dụng.'
        ]},
    {id:'live', group:'TikTok LIVE và chăm sóc', title:'TikTok LIVE', summary:'Tạo kênh, xem phiên và đối chiếu bình luận đã nhận.',
        steps:[
            'Bấm Thêm kênh. Đặt ID kênh ổn định, ví dụ tiktok-khuyenmai. Điền username TikTok và tên hiển thị. Dùng lại cùng kênh khi mở các phiên sau.',
            'Bấm Cho phép nhận khi môi trường và phạm vi thu thập đã được duyệt. Khi cần, bấm Dừng nhận để khóa tiếp nhận ở DKHLX.',
            'Khi chạy thử bằng tệp, chọn Nhập tệp JSON và chọn kênh. Tệp mẫu nằm trong bộ kết nối Windows. Nhập lại cùng sự kiện để kiểm tra chống trùng.',
            'Mở phiên để xem Bình luận, Đang chờ, Lỗi và Gián đoạn. Chọn Lead trong phiên hoặc tên khách để kiểm tra dữ liệu đã gắn. Dùng Thử lại cho sự kiện lỗi sau khi đã xử lý nguyên nhân.'
        ]},
    {id:'connector', route:'integrations', group:'TikTok LIVE và chăm sóc', title:'Kết nối LIVE từ Windows', summary:'Tải launcher, thử bằng điện thoại và cấu hình nhận dữ liệu.',
        sections:[
            {title:'Cài trên máy Windows',steps:[
                'Tải và giải nén cả bộ vào một thư mục riêng. Máy tính chạy launcher cần Node.js 24. Cách nhận trực tiếp sử dụng tiktok-live-connector 2.5.0 đã cài cùng game bản đồ.',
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
    {id:'integrations', group:'TikTok LIVE và chăm sóc', title:'Ứng dụng tích hợp và credential', summary:'Cấp một credential giới hạn cho từng kênh và quản lý hiệu lực.',
        steps:[
            'Tạo kênh trong TikTok LIVE trước. Vào Ứng dụng tích hợp → Tạo ứng dụng, đặt tên, chọn đúng kênh, nhập thời hạn và bật Ghi sự kiện LIVE cho launcher.',
            'Bấm Lưu rồi Sao chép credential. Dán vào phần cấu hình kênh trên máy Windows. Trang chỉ hiện chuỗi khóa ngay sau khi tạo hoặc đổi khóa.',
            'Kiểm tra Lần cuối và Hết hạn. Nếu cần thay khóa, bấm Đổi khóa và cập nhật launcher. Nếu ngừng dùng hoặc lộ khóa, bấm Thu hồi.',
            'Nếu màn hình báo Đang tắt, môi trường chưa nhận bình luận từ connector. Nếu báo Dữ liệu thử, dùng tệp QA. Tiếp nhận thật chỉ dùng khi môi trường và kênh đã được cho phép.'
        ]},
    {id:'care', route:'leads', group:'TikTok LIVE và chăm sóc', title:'Lịch sử, điểm Lead và quyền liên hệ', summary:'Xem bình luận, phân loại, số điện thoại và căn cứ tư vấn.',
        steps:[
            'Mở một Lead rồi chọn Lịch sử & chăm sóc. Kiểm tra nguồn, hạng bằng, bình luận và thời gian tương tác gần nhất trước khi liên hệ.',
            'Dùng các bộ lọc trong Lịch sử tương tác để xem riêng LIVE, Tin nhắn, Công việc hoặc Ghi danh.',
            'Có thể bấm Điều chỉnh điểm trên Lead đang mở nếu đánh giá hiện tại chưa sát. Dùng Quyền liên hệ để ghi theo kênh, mục đích và bằng chứng.',
            'Khi khách từ chối, chọn Đã từ chối và ghi bằng chứng. Quyết định rút quyền tư vấn sẽ dừng hội thoại tương ứng và hủy các bản nháp đang chờ.'
        ]},
    {id:'inbox', group:'TikTok LIVE và chăm sóc', title:'Hộp thư', summary:'Mở hội thoại đã xác minh, rà số điện thoại và chuẩn bị nội dung tư vấn.',
        steps:[
            'Tìm khách hoặc lọc theo kênh. Quản trị dùng Liên kết hội thoại để gắn đúng Lead, ID hội thoại từ nền tảng và bằng chứng xác minh.',
            'Mở hội thoại rồi xem tin nhắn, trạng thái đã đọc và tùy chọn Nhân viên tiếp quản.',
            'Khi có số điện thoại cần kiểm tra, bấm Xác minh SĐT và ghi căn cứ. Số trùng hoặc xung đột cần xác minh riêng.',
            'Dùng Soạn nháp để chuẩn bị nội dung. Duyệt sau khi có quyền tư vấn hợp lệ. Gửi tự động TikTok và Zalo OA hiện đang tắt.'
        ]},
    {id:'automation', group:'TikTok LIVE và chăm sóc', title:'Tự động hóa', summary:'Thiết lập điều kiện tạo công việc chăm sóc.',
        steps:[
            'Chọn Tạo quy tắc, đặt tên, chọn sự kiện kích hoạt và điều kiện, ví dụ Có Lead mới và Chưa có SĐT.',
            'Chọn Chạy thử để rà kết quả, hoặc Cần duyệt để lượt chạy xuất hiện trong lịch sử và chờ quản trị duyệt trước khi tạo việc.',
            'Theo dõi Lịch sử thực thi và bấm Duyệt tạo việc khi còn phù hợp. Các quy tắc hiện tại tạo công việc nội bộ.'
        ]},
    {id:'conversion', group:'TikTok LIVE và chăm sóc', title:'Hiệu quả LIVE', summary:'Đo từ bình luận và khách đến Lead, số liên hệ và ghi danh.',
        steps:[
            'Mở Hiệu quả LIVE và chọn Lọc báo cáo theo kênh, phiên, hạng bằng hoặc người phụ trách.',
            'Đọc riêng số bình luận, khách duy nhất và Lead. Một khách có thể bình luận nhiều lần hoặc tạo Lead cho một nhu cầu khác.',
            'So sánh Lead có SĐT, khách phản hồi và ghi danh để xem khách đang dừng ở bước nào.'
        ]},
    {id:'import', group:'Quản trị', title:'Import / Export', summary:'Nhập Lead có xem trước và xuất dữ liệu theo quyền.',
        steps:[
            'Trong Import / Export, tải tệp mẫu rồi giữ đúng cột. Lưu CSV dưới dạng UTF-8 và giữ số điện thoại dạng văn bản trong bảng tính.',
            'Chọn tệp, xem kết quả kiểm tra và xử lý lỗi hoặc trùng trước khi bấm Xác nhận nhập.',
            'Tải bản xuất phù hợp mục đích. Khi cần lấy nhóm Lead đang lọc, mở màn hình Lead và chọn Xuất CSV theo bộ lọc.'
        ]},
    {id:'users', group:'Quản trị', title:'Tài khoản', summary:'Cấp vai trò và liên kết đúng hồ sơ.',
        steps:[
            'Bấm Tạo tài khoản, nhập tên đăng nhập, tên hiển thị và mật khẩu tạm. Cấp vai trò theo nhiệm vụ.',
            'Tài khoản Học viên cần mã hồ sơ cá nhân. Tài khoản Đối tác cần đơn vị đã tạo. Gửi thông tin đăng nhập qua kênh riêng.',
            'Dùng Vô hiệu hóa khi nhân sự ngừng công việc. Nếu còn Lead hoặc lịch hẹn, rà bàn giao và hàng Cần phân công.'
        ]},
    {id:'audit', group:'Quản trị', title:'Nhật ký', summary:'Xác định ai đã thao tác và lúc nào.',
        steps:[
            'Mở Nhật ký rồi dò theo thời gian, mã đối tượng và loại thao tác.',
            'Mở hồ sơ tương ứng để đối chiếu với Lịch sử nghiệp vụ khi cần kiểm tra chi tiết bàn giao, lịch hẹn hay quyền liên hệ.'
        ]},
    {id:'portal', group:'Hồ sơ của tôi', title:'Cổng học viên và đối tác', summary:'Xem hồ sơ được cấp quyền và tiến độ đào tạo.',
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
    const visible = topics.filter(canOpenGuide);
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
    const groups=[...new Set(matching.map(t=>t.group))];
    const sections=groups.map(group=>panel(group,el('ul','guide-list',matching.filter(t=>t.group===group).map(t=>
        el('li','',btn(t.title,()=>openGuide(t.id),'guide-topic'),el('small','muted',t.summary))))));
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
                btn('Mở '+target[1],()=>navigate(target[0]),'primary'),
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
