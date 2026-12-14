'use strict';

const trainingNames={
    Theory:'Lý thuyết',Practice:'Thực hành',Present:'Có mặt',Absent:'Vắng',Excused:'Vắng có phép',
    Registered:'Đã đăng ký',Passed:'Đạt',Failed:'Chưa đạt',Withdrawn:'Đã rút',
    ExamReceipt:'Thu phí thi lại',ExamRefund:'Hoàn phí thi lại'
};
const trainingLabel=value=>trainingNames[value]??label(value);
const trainingOptions=values=>values.map(value=>[value,trainingLabel(value)]);

async function studentFiltersForm() {
    const partners=await api('/partners');
    formDialog('Lọc danh sách học viên',[
        select('service','Hạng bằng / dịch vụ',meta.studentFinance?[...meta.services,'Cấp mất GPLX']:meta.services,studentFilters.service,true),
        select('partnerId','Đối tác',partners.map(r=>[r.id,r.name]),studentFilters.partnerId,true,true),
        select('docs','Giấy tờ',[['missing','Còn thiếu'],['ready','Đã đủ']],studentFilters.docs,true),
        select('sort','Sắp xếp toàn bộ kết quả',[['newest','Mới nhất'],['oldest','Cũ nhất'],
            ['name','Tên A–Z'],['progress','Số công đoạn đã xong']],studentFilters.sort??'newest')
    ],async values=>{studentFilters=values;studentPage=1;await navigate('students');},'',{submitLabel:'Áp dụng',quiet:true});
}

function quickLeadForm() {
    formDialog('Nhập Lead nhanh',[
        f('name','Họ tên','text','',{required:true,autocomplete:'name'}),
        f('phone','Số điện thoại','text','',{required:true,inputMode:'tel',autocomplete:'tel'}),
        serviceField(),select('source','Nguồn',['Website','Zalo','Facebook','TikTok','Hotline','Giới thiệu','Khác'],'Hotline')
    ],async (values,form)=>{
        if(await showPhoneMatches(form,values))return false;
        const saved=await api('/leads','POST',values);
        await leadDetail(saved.id);
    },'',{submitLabel:'Tạo Lead'});
}

function registerTraining() {
    Object.assign(L,trainingNames);
    menu.push(
        ['instructors','Giáo viên','♧',['Admin','Coordinator']],
        ['exams','Thi & cấp bằng','✓',['Admin','Coordinator']],
        ['pricing','Bảng giá dịch vụ','₫',['Admin','Finance','Advisor','Coordinator']],
        ['funnel','Báo cáo ghi danh','▥',['Admin','Finance']],
        ['live-finance','Chi phí & doanh thu LIVE','▥',['Admin','Finance']],
        ['office-automation','Nhắc việc vận hành','↻',['Admin']],
        ['search','Tìm kiếm','⌕',['Admin','Advisor','Coordinator']]
    );
    Object.assign(screens,{instructors:instructorScreen,exams:examScreen,pricing:pricingScreen,funnel:funnelScreen,
        'live-finance':liveFinanceScreen,'office-automation':officeAutomationScreen,search:globalSearchScreen});
}

async function instructorScreen(token) {
    const rows=await api('/instructors');
    if(token!==loadId)return;
    show(panel('Giáo viên',btn('+ Thêm giáo viên',()=>instructorForm(),'primary'),table([
        ['Giáo viên',r=>r.name],['Chuyên môn',r=>r.specialty],
        ['Trạng thái',r=>r.active?'Đang dạy':'Ngừng phân lịch'],
        ['Thao tác',r=>btn('Sửa',()=>instructorForm(r))]
    ],rows)));
}

function instructorForm(row={active:true}) {
    formDialog(row.id?'Sửa giáo viên':'Thêm giáo viên',[
        f('name','Họ tên','text',row.name,{required:true}),f('specialty','Chuyên môn','text',row.specialty),
        f('active','Đang dạy','checkbox',row.active)
    ],async values=>{
        await api('/instructors'+(row.id?'/'+row.id:''),row.id?'PUT':'POST',values);
        await navigate('instructors');
    });
}

async function attendanceView(sessionId) {
    const token=++loadId, data=await api('/sessions/'+sessionId+'/attendance');
    if(token!==loadId)return;
    const qr=btn('Mở mã QR điểm danh',()=>openAttendanceCode(sessionId));
    const start=dt(data.startAt),end=dt(data.endAt);
    qr.disabled=new Date()<new Date(start.getTime()-900000)||new Date()>end;
    show(panel('Điểm danh',
        titleRow(data.title,date(data.startAt)+' đến '+date(data.endAt),btn('Lịch đào tạo',()=>navigate('courses')),qr),
        table([
            ['Học viên',r=>r.name],['Trạng thái',r=>r.mark?trainingLabel(r.mark.state):'Chưa ghi nhận'],
            ['Phút học',r=>r.mark?.minutes],['Phương thức',r=>r.mark?.method==='QR'?'QR':r.mark?'Nhân viên':'—'],
            ['Bảo lưu đến',r=>dayDisplay(r.leaveUntil)],['Thao tác',r=>btn('Ghi điểm danh',()=>attendanceForm(data,r))]
        ],data.roster)));
}

function attendanceForm(session,row) {
    const minutes=Math.floor((dt(session.endAt)-dt(session.startAt))/60000);
    formDialog(row.name,[
        select('state','Điểm danh',trainingOptions(['Present','Absent','Excused']),row.mark?.state??'Present'),
        f('minutes','Số phút được xác nhận','number',row.mark?.minutes??minutes,{required:true,max:minutes})
    ],async values=>{
        if(values.state!=='Present')values.minutes=0;
        await api('/sessions/'+session.id+'/attendance/'+row.id,'PUT',values);
        await attendanceView(session.id);
    });
}

async function openAttendanceCode(id) {
    const data=await api('/sessions/'+id+'/attendance-code','POST');
    const url=new URL('/',location.origin);
    url.hash='/check-in/'+data.token;
    const image=attendanceQr(url.href);
    $('#modal-title').textContent='QR điểm danh';
    $('#modal-body').replaceChildren(el('div','stack',image,
        el('p','muted','Mã có hiệu lực đến '+date(data.expiresAt)+'. Học viên đăng nhập để xác nhận.'),
        btn('Sao chép liên kết',async()=>{await navigator.clipboard.writeText(url.href);notice('Đã sao chép liên kết.');})));
    if(!modal.open)modal.showModal();
}

async function checkInPage(code) {
    ++loadId;
    setActiveNavigation('portal');
    show(panel('Điểm danh buổi học',btn('Xác nhận có mặt',async()=>{
        await api('/portal/attendance','POST',{token:code});
        history.replaceState(null,'','#/portal');
        await navigate('portal');
        notice('Đã ghi nhận có mặt. Giáo viên sẽ xác nhận số phút.');
    },'primary')));
}

async function examScreen(token) {
    const [rounds,partners]=await Promise.all([api('/exam-rounds'),api('/partners')]);
    if(token!==loadId)return;
    const name=id=>partners.find(x=>x.id===id)?.name??'Tất cả đối tác';
    show(panel('Đợt thi',btn('+ Tạo đợt thi',()=>examRoundForm(), 'primary'),table([
        ['Đợt thi',r=>btn(r.title,()=>examRoundView(r.id),'ghost')],['Hạng bằng',r=>r.service],['Đối tác',r=>name(r.partnerId)],
        ['Lịch thi',r=>date(r.startsAt),r=>r.startsAt],['Địa điểm',r=>r.location],
        ['Đã đăng ký',r=>r.registrations],['Thao tác',r=>btn('Sửa',()=>examRoundForm(r))]
    ],rounds)));
}

async function examRoundForm(row={}) {
    const partners=await api('/partners');
    formDialog(row.id?'Sửa đợt thi':'Tạo đợt thi',[
        f('title','Tên đợt thi','text',row.title,{required:true}),serviceField(row.service),
        select('partnerId','Đối tác',partners.filter(x=>x.active||x.id===row.partnerId).map(x=>[x.id,x.name]),row.partnerId,true,true),
        f('startsAt','Thời điểm thi (giờ VN)','datetime-local',local(row.startsAt)||vnNow(),{required:true}),
        f('location','Địa điểm','text',row.location,{wide:true})
    ],async values=>{
        await api('/exam-rounds'+(row.id?'/'+row.id:''),row.id?'PUT':'POST',{...values,version:row.version});
        await navigate('exams');
    });
}

async function examRoundView(id) {
    const token=++loadId;
    const [rounds,rows]=await Promise.all([api('/exam-rounds'),api('/exam-rounds/'+id+'/attempts')]);
    if(token!==loadId)return;
    const round=rounds.find(x=>x.id===id);
    if(!round)throw new Error('Không tìm thấy đợt thi.');
    setActiveNavigation('exams');pushRoute('exams',id);
    show(panel('Danh sách thí sinh',
        titleRow(round.title,date(round.startsAt)+' · '+text(round.location),btn('Danh sách đợt',()=>navigate('exams')),
            btn('+ Đăng ký thí sinh',()=>examRegistration(round), 'primary')),
        examTable(rows,true,()=>examRoundView(id))));
}

function examRegistration(round,suggestedId=null,reload=()=>examRoundView(round.id)) {
    formDialog('Đăng ký dự thi',[
        f('enrollmentId','Mã hồ sơ ghi danh','number',suggestedId??'',{required:true,min:1}),
        f('feeAgreed','Phí thi lại (VND)','number',0,{required:true})
    ],async values=>{
        await api('/exam-rounds/'+round.id+'/attempts','POST',values);
        await reload();
    },'Hồ sơ cần đủ giấy tờ bắt buộc. Phí áp dụng từ lượt thi thứ hai.');
}

function examTable(rows,editable,reload) {
    return table([
        ['Đợt thi',r=>r.round],['Hồ sơ',r=>btn(r.name,()=>studentDetail(r.enrollmentId),'ghost')],
        ['Lịch thi',r=>date(r.startsAt),r=>r.startsAt],['Lượt',r=>r.attemptNo],
        ['Kết quả',r=>trainingLabel(r.result)],['Phí thi lại',r=>money(r.feeAgreed)],
        ['Ghi chú',r=>r.notes],
        ['Thao tác',r=>editable?btn('Ghi kết quả',()=>examResultForm(r,reload)):null]
    ],rows);
}

function examResultForm(row,reload) {
    formDialog('Kết quả lượt thi '+row.attemptNo,[
        select('result','Kết quả',trainingOptions(['Passed','Failed','Absent','Withdrawn']),row.result==='Registered'?'Passed':row.result),
        f('notes','Ghi chú','textarea',row.notes,{wide:true,max:1000})
    ],async values=>{
        await api('/exam-attempts/'+row.id,'PUT',{...values,version:row.version});await reload();
    });
}

async function trainingRecord(x) {
    const data=await api('/enrollments/'+x.id+'/training');
    const license=data.license, editable=coord()&&x.status!=='Cancelled';
    const totals=['Theory','Practice'].map(format=>{
        const minutes=data.attendance.filter(r=>r.format===format&&r.state==='Present').reduce((sum,r)=>sum+r.minutes,0);
        return [trainingLabel(format),Math.floor(minutes/60)+' giờ '+(minutes%60)+' phút'];
    });
    return [
        panel('Điểm danh và giờ học',kv(totals),table([
            ['Buổi học',r=>r.title],['Loại',r=>trainingLabel(r.format)],['Ngày',r=>date(r.startAt),r=>r.startAt],
            ['Điểm danh',r=>trainingLabel(r.state)],['Phút học',r=>r.minutes]
        ],data.attendance)),
        panel('Lượt thi',editable?btn('Chọn đợt thi',async()=>{
            const rounds=(await api('/exam-rounds')).filter(r=>r.service===x.service&&(!r.partnerId||r.partnerId===x.partnerId)&&dt(r.startsAt)>=new Date());
            if(!rounds.length)throw new Error('Chưa có đợt thi phù hợp sắp diễn ra.');
            formDialog('Chọn đợt thi',[select('roundId','Đợt thi',rounds.map(r=>[r.id,r.title+' · '+date(r.startsAt)]),rounds[0].id,false,true),
                f('feeAgreed','Phí thi lại (VND)','number',0,{required:true})],async v=>{
                await api('/exam-rounds/'+v.roundId+'/attempts','POST',{enrollmentId:x.id,feeAgreed:v.feeAgreed});
                await studentDetail(x.id);
            });
        }):null,examTable(data.exams,editable,()=>studentDetail(x.id))),
        panel('Cấp và bàn giao bằng',license?kv([
            ['Số bằng',license.licenseNumber],['Ngày cấp',dayDisplay(license.issuedOn)],
            ['Ngày bàn giao',date(license.deliveredAt)],['Người ký nhận',license.receivedBy],['Căn cứ',license.evidence]
        ]):el('p','muted','Chờ kết quả thi đạt.'),
        editable&&(license||data.exams.some(r=>r.result==='Passed'))
            ?btn(license?'Cập nhật bàn giao':'Ghi nhận cấp bằng',()=>licenseForm(x,license)):null)
    ];
}

function licenseForm(x,row=null) {
    formDialog('Cấp và bàn giao bằng',[
        f('number','Số bằng','text',row?.licenseNumber,{required:true,max:60}),
        f('issuedOn','Ngày cấp','date',row?.issuedOn??vnNow().slice(0,10),{required:true}),
        f('deliveredAt','Thời điểm ký nhận (giờ VN)','datetime-local',local(row?.deliveredAt)),
        f('receivedBy','Họ tên người ký nhận','text',row?.receivedBy),
        f('evidence','Mã phiếu ký nhận hoặc căn cứ bàn giao','textarea',row?.evidence,{wide:true,max:500})
    ],async values=>{
        await api('/enrollments/'+x.id+'/license','PUT',{...values,deliveredAt:values.deliveredAt||null,version:row?.version??null});
        await studentDetail(x.id);
    });
}

function leaveForm(x) {
    formDialog('Bảo lưu hồ sơ',[
        f('until','Bảo lưu đến hết ngày','date',x.leaveUntil),
        f('reason','Lý do bảo lưu','textarea',x.leaveReason,{wide:true,max:500})
    ],async values=>{
        await api('/enrollments/'+x.id+'/leave','PUT',{...values,until:values.until||null,version:x.version});
        await studentDetail(x.id);
    },'Bỏ ngày hạn để kết thúc bảo lưu.');
}
