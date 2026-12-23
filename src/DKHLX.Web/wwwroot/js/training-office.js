'use strict';

const financeAmount=(name,title,value)=>f(name,title,'number',value,{required:true});

async function pricingScreen(token) {
    if(!finance()){
        const rows=await api('/pricing/quotes');
        if(token!==loadId)return;
        show(panel('Giá báo dịch vụ',table([
            ['Dịch vụ',r=>r.service],['Giá chung khi ghi danh',r=>money(r.defaultQuote)],
            ['Giá báo riêng tham khảo',r=>r.advisorQuote==null?'—':money(r.advisorQuote)]
        ],rows)));
        return;
    }
    const d=await api('/pricing');
    if(token!==loadId)return;
    const rows=meta.services.map(service=>d.services.find(r=>r.service===service)??{service});
    const display=value=>value==null?'Chưa cấu hình':money(value);
    show(panel('Giá gốc và giá báo mặc định',btn('Thiết lập giá dịch vụ',()=>servicePriceForm(d)),
        el('p','muted','Giá chung áp dụng khi ghi danh mới, chưa gồm phụ phí. Đổi bảng giá không đổi hồ sơ đã ghi danh.'),
        table([['Dịch vụ',r=>r.service],['Giá gốc',r=>display(r.baseCost)],['Giá báo',r=>display(r.defaultQuote)],
            ['Thao tác',r=>btn(r.defaultQuote==null?'Thiết lập':'Sửa',()=>servicePriceForm(d,r))]],rows)),
        panel('Giá báo riêng cho CTV (tham khảo)',d.advisors.length&&d.services.length?btn('Thiết lập giá CTV',()=>advisorPriceForm(d)):null,
            table([['Dịch vụ',r=>r.service],['CTV',r=>r.displayName],['Giá báo',r=>money(r.quote)],
                ['Trạng thái',r=>r.disabled?'Đã vô hiệu hóa':'Đang hoạt động'],
                ['Thao tác',r=>r.disabled?null:btn('Sửa',()=>advisorPriceForm(d,r))]],d.quotes)));
}

function servicePriceForm(data,row={}) {
    const form=formDialog('Giá dịch vụ',[select('service','Hạng bằng / dịch vụ',meta.services,row.service??meta.services[0]),financeAmount('baseCost','Giá gốc (VND)',row.baseCost),
        financeAmount('defaultQuote','Giá báo mặc định (VND)',row.defaultQuote)],async values=>{
        const prior=data.services.find(x=>x.service===values.service);
        await api('/pricing/service','PUT',{...values,verifyExisting:true,
            expectedBaseCost:prior?.baseCost??null,expectedDefaultQuote:prior?.defaultQuote??null});await navigate('pricing');
    });
    form.elements.service.addEventListener('change',()=>{
        const price=data.services.find(x=>x.service===form.elements.service.value);
        form.elements.baseCost.value=price?.baseCost??'';form.elements.defaultQuote.value=price?.defaultQuote??'';
    });
}

function advisorPriceForm(data,row={}) {
    formDialog('Giá báo riêng cho CTV',[select('service','Dịch vụ',data.services.map(x=>x.service),row.service??data.services[0].service),
        select('advisorId','CTV',data.advisors.map(x=>[x.id,x.displayName]),row.advisorId??data.advisors[0].id),
        financeAmount('quote','Giá báo (VND)',row.quote)],async values=>{
        await api('/pricing/advisor','PUT',values);await navigate('pricing');
    });
}

function installmentTable(rows) {
    return table([['Đợt',r=>r.number],['Hạn đóng',r=>dayDisplay(r.dueOn),r=>r.dueOn],['Phải đóng',r=>money(r.amount)],
        ['Đã phân bổ',r=>money(r.paid)],['Còn lại',r=>money(r.remaining)]],rows);
}

function installmentPanel(x,details) {
    const lines=details.installments??[],due=x.adjustedTotal??x.tuitionAgreed;
    const open=lines.filter(line=>line.remaining>0);
    const mismatch=lines.length>0&&lines.reduce((a,line)=>a+line.amount,0)!==due;
    const cancelled=x.status==='Cancelled',paid=net(x.payments,'Tuition');
    const pending=x.pendingQuote||x.deal?.medical==='Pending';
    const next=lines.length?open[0]?.dueOn:x.tuitionDueOn;
    const ready=!mismatch&&!cancelled;
    const remaining=pending?'Chờ chốt phí':lines.length?open.length+'/'+lines.length:paid>=due?'Đã đủ':!x.allowsInstallments?'Thu một lần':x.tuitionDueOn?'1/1':'Chưa lập';
    return [
        panel(x.allowsInstallments?'Các đợt học phí':'Thanh toán học phí',kv([['Đợt còn lại',ready?remaining:'—'],
            ['Hạn tiếp theo',ready&&paid<due?dayDisplay(next):'—'],
            ['Hạn cuối',ready?dayDisplay(lines.at(-1)?.dueOn??x.tuitionDueOn):'—']]),
            cancelled||pending?null:progress(due>0?Math.min(100,Math.round(100*paid/due)):0),
            !x.allowsInstallments?el('p','notice-box','Không chia đợt. Thu đủ số tiền còn lại trong một lần.'+
                (lines.length?' Lịch cũ chỉ để đối chiếu, không thể chỉnh hoặc thay thế.':'')):null,
            !cancelled&&mismatch?el('p','notice-box',x.allowsInstallments?'Lịch cũ khác tổng phải thu. Đặt lại lịch trước khi theo dõi quá hạn.':'Lịch cũ khác tổng phải thu. Đối chiếu số còn phải thu ở trên.'):null,
            !x.allowsInstallments||cancelled||pending||(!due&&!lines.length)?null:btn('Đặt kế hoạch đóng tiền',()=>installmentsForm(x,details)),
            ((!cancelled&&!mismatch)||!x.allowsInstallments)&&lines.length?installmentTable(lines):null),
        panel('Phí thi lại',table([['Lượt',r=>r.attemptNo],['Đợt thi',r=>r.title],['Phải thu',r=>money(r.feeAgreed)],
            ['Đã thu ròng',r=>money(r.paid)],['Còn lại',r=>money(r.feeAgreed-r.paid)],
            ['Thao tác',r=>btn('Thu / hoàn',()=>paymentForm(x,r))]],details.examFees??[]))
    ];
}

function installmentsForm(x,details) {
    const total=x.adjustedTotal??x.tuitionAgreed;
    const rows=el('div','schedule-edit wide');
    const amount=el('div','deal-preview wide');amount.setAttribute('aria-live','polite');
    const add=btn('+ Thêm đợt',()=>append({amount:Math.max(0,total-scheduled())||''}));
    const initial=details.installments??[];
    const form=formDialog('Đặt kế hoạch đóng học phí',[],async()=>{
        const lines=read();
        if(lines.length&&scheduled()!==total)throw new Error('Tổng các đợt chưa khớp khoản phải thu.');
        if(!lines.length&&initial.length&&!await askBusinessConfirmation('Bỏ kế hoạch chia đợt? Khoản thu và hoàn đã ghi vẫn được giữ.'))return false;
        await api('/finance/'+x.id+'/installments','PUT',{lines,version:x.version});await financeDetail(x.id);
    },'Nhập đủ lịch từ đợt đầu, kể cả phần đã đóng. Ngày tăng dần, tối đa 24 đợt. Thu ròng phân bổ từ đợt đầu tiên.');
    form.querySelector('.form-grid').append(rows,add,amount);
    function read(){
        return Array.from(rows.children,row=>({dueOn:row.querySelector('input[type=date]').value,
            amount:row.querySelector('input[type=number]').valueAsNumber}));
    }
    function scheduled(){return read().reduce((a,line)=>a+(line.amount||0),0);}
    function update(){
        const sum=scheduled();
        amount.textContent=rows.children.length?'Đã xếp '+money(sum)+' / '+money(total)+(sum===total?' · Đã khớp':sum<total?
            ' · Thiếu '+money(total-sum):' · Vượt '+money(sum-total)):'Chưa chia đợt. Dùng hạn thanh toán chung nếu có.';
        add.disabled=rows.children.length>=24;
        Array.from(rows.children).forEach((row,n)=>{
            row.querySelector('label span').textContent='Hạn đợt '+(n+1);
            row.querySelector('button').setAttribute('aria-label','Bỏ đợt '+(n+1));
        });
    }
    function append(line){
        const [day]=fieldNode(f('dueOn','Ngày hạn','date',line.dueOn??'',{required:true}));
        const [value]=fieldNode(f('amount','Số tiền (₫)','number',line.amount,{min:1,inputMode:'numeric',required:true}));
        const row=el('div','schedule-line',day,value,btn('Bỏ',()=>{row.remove();update();},'ghost'));
        rows.append(row);update();
    }
    rows.addEventListener('input',update);
    if(initial.length)initial.forEach(append);else append({dueOn:x.tuitionDueOn,amount:total});
    modal.scrollTop=0;
}

function receiptView(x,p) {
    const ref='DKHLX-'+String(p.id).padStart(8,'0');
    $('#modal-title').textContent='Biên nhận nội bộ';
    $('#modal-body').replaceChildren(el('article','receipt-document',
        el('h2','','Biên nhận '+ref),
        kv([['Học viên',x.name],['Mã hồ sơ','#'+x.id],['Nội dung',label(p.kind)],['Số tiền',money(p.amount)],
            ['Ngày',date(p.paidAt)],['Nhận tại',label(p.recipient)],['Phương thức',financeMethods[p.method]],['Tham chiếu',p.reference]]),
        el('p','muted small','Biên nhận theo sổ giao dịch nội bộ.'),
        btn('In biên nhận',()=>{
            document.body.classList.add('print-receipt');
            window.addEventListener('afterprint',()=>document.body.classList.remove('print-receipt'),{once:true});
            window.print();
        },'primary receipt-actions')));
    if(!modal.open)modal.showModal();
}

const noticeNames={FollowUp:'Nhắc tư vấn',Tuition:'Nhắc học phí',Lesson:'Nhắc lịch học',Exam:'Nhắc lịch thi',
    Draft:'Bản nháp',Submitting:'Đang chuyển',Submitted:'Cổng đã nhận',NeedsReview:'Cần kiểm tra',Cancelled:'Đã hủy'};

async function openNotices(scope,id) {
    const path='/notices/'+scope+'/'+id;
    async function display(){
        const data=await api(path);
        $('#modal-title').textContent='Lịch sử nhắc khách';
        $('#modal-body').replaceChildren(el('div','stack',
            el('p','muted',data.enabled?'Mỗi lần gửi kiểm tra lại quyền tư vấn trên kênh.':'Cổng gửi chưa cấu hình. Có thể soạn nháp khi hồ sơ đã có quyền tư vấn.'),
            btn('Quyền tư vấn theo kênh',()=>formDialog('Quyền tư vấn',[
                select('channel','Kênh',data.channels,data.channels[0]),
                f('granted','Khách đã đồng ý tư vấn','checkbox',false),
                f('evidence','Căn cứ đồng ý hoặc rút quyền','textarea','',{required:true,wide:true,max:500})
            ],async vals=>{await api(path+'/permission','PUT',vals);await display();},'',{cancel:display})),
            data.permissions.length?table([['Kênh',r=>r.channel],['Quyền tư vấn',r=>label(r.state)],
                ['Cập nhật',r=>date(r.changedAt)]],data.permissions):null,
            btn('+ Soạn nhắc khách',()=>{
                formDialog('Soạn nhắc khách',[
                    select('channel','Kênh',data.channels,data.channels[0]),
                    select('template','Mẫu',Object.keys(data.templates).map(x=>[x,noticeNames[x]]),'FollowUp'),
                    f('detail','Thời gian và nội dung cụ thể','textarea','',{wide:true,required:true,max:600})
                ],async vals=>{await api('/notices','POST',{...vals,scope,recordId:id});await display();},
                '',{cancel:display});
            }),table([['Thời gian',r=>date(r.createdAt)],['Kênh',r=>r.channel],['Nội dung',r=>r.content],
                ['Trạng thái',r=>noticeNames[r.state]??r.state],['Kết quả',r=>r.result],
                ['Thao tác',r=>admin()&&data.enabled&&r.state==='Draft'?btn('Gửi',async()=>{
                    if(!await askBusinessConfirmation('Gửi nội dung đã soạn qua '+r.channel+'?'))return;
                    await api('/notices/'+r.id+'/send','POST');await display();
                }):null]],data.rows)));
        if(!modal.open)modal.showModal();
    }
    await display();
}

let funnelFilters={},liveFinanceFilters={},officeRunFilters={},officeRunPage=1;
const dateFilters=(data)=>[
    f('from','Từ ngày (giờ VN)','date',data.from,{required:true}),f('to','Đến ngày (giờ VN)','date',data.to,{required:true})
];
const queryArgs=filters=>new URLSearchParams(Object.entries(filters).filter(([,value])=>value!==''&&value!=null));

async function funnelScreen(token) {
    const [report,partners]=await Promise.all([api('/reports/funnel?'+queryArgs(funnelFilters)),api('/finance/partners')]);
    if(token!==loadId)return;
    const sum=field=>report.rows.reduce((total,r)=>total+r[field],0);
    const filter=()=>formDialog('Lọc báo cáo ghi danh',[
        ...dateFilters(report),f('source','Nguồn','text',funnelFilters.source),
        select('owner','Người phụ trách',[...new Map(report.rows.map(r=>[r.owner,r.ownerName]))],funnelFilters.owner,true),
        select('partnerId','Đối tác',partners.map(x=>[x.id,x.name]),funnelFilters.partnerId,true,true)
    ],async vals=>{funnelFilters=vals;await navigate('funnel');},'',{submitLabel:'Áp dụng',quiet:true});
    show(panel('Phễu ghi danh',
        el('div','row',btn('Bộ lọc báo cáo',filter),btn('Đặt lại',()=>{funnelFilters={};return navigate('funnel');}),
            el('strong','',dayDisplay(report.from)+' – '+dayDisplay(report.to))),
        el('div','metrics',metric('Lead',sum('leads')),metric('Hồ sơ cá nhân',report.uniqueContacts),
            metric('Ghi danh',sum('enrolled')),metric('Đã đóng',sum('paying')),metric('Hoàn thành',sum('completed'))),
        table([['Nguồn',r=>r.source],['Phụ trách',r=>r.ownerName],['Đối tác',r=>r.partner],
            ['Lead',r=>r.leads],['Ghi danh',r=>r.enrolled],['Tỷ lệ ghi danh',r=>r.leads?Math.round(100*r.enrolled/r.leads)+'%':'—'],
            ['Đã đóng',r=>r.paying],['Hoàn thành',r=>r.completed],
            ['Học phí ròng',r=>money(r.tuition)],['Doanh thu phí ròng',r=>money(r.revenue)],
            ['Giá gốc đã biết',r=>money(r.knownCost)],['Thiếu giá gốc',r=>r.unpriced]],report.rows),
        el('p','muted small','Cohort theo ngày tạo Lead, cộng ghi danh trực tiếp trong kỳ. Dòng tiền đến hết ngày lọc. Hoàn thành và phụ trách theo hồ sơ hiện tại.')));
}

async function liveFinanceScreen(token) {
    const report=await api('/reports/live-finance?'+queryArgs(liveFinanceFilters));
    if(token!==loadId)return;
    show(panel('Chi phí và doanh thu theo phiên',
        btn('Khoảng ngày',()=>formDialog('Lọc phiên LIVE',dateFilters(report),async vals=>{
            liveFinanceFilters=vals;await navigate('live-finance');
        },'',{submitLabel:'Áp dụng',quiet:true})),
        el('p','muted',dayDisplay(report.from)+' – '+dayDisplay(report.to)),
        table([['Phiên',r=>r.externalRoomId],['Kênh',r=>r.username],['Bắt đầu',r=>date(r.startedAt),r=>r.startedAt],
            ['Lead',r=>r.leads],['Ghi danh',r=>r.enrolled],['Học phí ròng',r=>money(r.tuition)],
            ['Doanh thu phí ròng',r=>money(r.revenue)],['Chi phí phiên',r=>r.cost==null?'Chờ nhập':money(r.cost)],
            ['Sau chi phí phiên',r=>r.afterSessionCost==null?'—':money(r.afterSessionCost)],
            ['Thao tác',r=>btn('Nhập chi phí',()=>formDialog('Chi phí phiên LIVE',[financeAmount('amount','Chi phí (VND)',r.cost??0)],
                async v=>{await api('/reports/live-finance/'+r.id,'PUT',v);await navigate('live-finance');}))]],report.rows),
        el('p','muted small','Một Lead được quy về phiên có bình luận đầu tiên đã ghi nhận. Học phí và doanh thu phí được hiển thị riêng.')));
}

const triggerNames={OverdueTuition:'Học phí quá hạn',MissingDocuments:'Thiếu giấy tờ',UpcomingExam:'Sắp thi'};
const runNames={TaskCreated:'Đã tạo việc',ExistingTask:'Đã có việc đang mở'};
async function officeAutomationScreen(token) {
    const data=await api('/office-automation?'+queryArgs({...officeRunFilters,page:officeRunPage}));
    if(token!==loadId)return;
    show(panel('Nhắc việc vận hành',el('p','muted',data.enabled?'Lịch tự động chạy mỗi 10 phút.':'Chế độ thao tác thủ công.'),
        el('div','row',btn('Chạy thử hoặc tạo việc',()=>formDialog('Nhắc việc cho hồ sơ',[
            select('trigger','Điều kiện',data.triggers.map(t=>[t,triggerNames[t]]),data.triggers[0]),
            f('preview','Chỉ chạy thử, không lưu','checkbox',true)
        ],async vals=>{
            if(!vals.preview&&!await askBusinessConfirmation('Tạo việc cho các hồ sơ thỏa điều kiện?'))return false;
            const result=await api('/office-automation/run','POST',vals);await navigate('office-automation');
            notice(vals.preview?'Khớp '+result.count+' hồ sơ hoặc lượt thi.':'Đã tạo '+result.created+' việc.');
        },'',{submitLabel:'Chạy',quiet:true})),
        btn('Lọc lịch sử',()=>formDialog('Lọc lịch sử chạy',[
            select('trigger','Điều kiện',data.triggers.map(t=>[t,triggerNames[t]]),officeRunFilters.trigger,true),
            select('result','Kết quả',[...Object.entries(runNames),['Error','Lỗi']],officeRunFilters.result,true)
        ],async vals=>{officeRunFilters=vals;officeRunPage=1;await navigate('office-automation');},'',{submitLabel:'Áp dụng',quiet:true}))),
        table([['Thời gian',r=>date(r.at),r=>r.at],['Điều kiện',r=>triggerNames[r.trigger]],
            ['Hồ sơ',r=>r.enrollmentId?btn('#'+r.enrollmentId,()=>studentDetail(r.enrollmentId),'ghost'):'—'],
            ['Kết quả',r=>runNames[r.result]??r.result]],data.history.rows),
        pager(data.history,page=>{officeRunPage=page;void navigate('office-automation');})));
}

let auditFilters={};
const auditNames={Create:'Tạo',Update:'Cập nhật',Convert:'Ghi danh',Append:'Ghi giao dịch',ExportCsv:'Xuất CSV',
    ExportCalendar:'Tải lịch',Contact:'Hồ sơ cá nhân',Enrollment:'Ghi danh',Payment:'Giao dịch',Session:'Buổi học',
    GrantNotice:'Ghi nhận đồng ý tư vấn',WithdrawNotice:'Rút quyền tư vấn',SubmitNotice:'Chuyển tin tới cổng gửi',
    Lead:'Lead',DocumentCheck:'Checklist',LicenseDelivery:'Bàn giao bằng',EnrollmentLeave:'Bảo lưu',
    TuitionInstallments:'Đợt học phí',ExamAttempt:'Lượt thi',ExamRound:'Đợt thi',Attendance:'Điểm danh',
    ServicePrice:'Bảng giá',AdvisorPrice:'Giá CTV',LiveSessionCost:'Chi phí LIVE',CustomerNotice:'Nhắc khách'};
const auditLabel=code=>auditNames[code]??code?.replace(/([a-z])([A-Z])/g,'$1 $2')??'—';
function auditChangeDetail(row) {
    try{
        const parsed=JSON.parse(row.detail);
        if(parsed&&Object.hasOwn(parsed,'before')&&Object.hasOwn(parsed,'after')){
            const value=x=>typeof x==='boolean'?(x?'Có':'Chưa'):x==null?'—':typeof x==='object'?JSON.stringify(x,null,2):label(x);
            const render=x=>typeof x==='object'&&!Array.isArray(x)&&x!=null
                ?kv(Object.entries(x).map(([key,val])=>[auditFieldNames[key]??key,value(val)]))
                :el('pre','',value(x));
            return el('details','',el('summary','','Xem thay đổi'),
                el('div','stack',el('strong','','Trước'),render(parsed.before),el('strong','','Sau'),render(parsed.after)));
        }
    }catch{}
    return row.detail;
}
const auditFieldNames={Status:'Trạng thái',FollowUpAt:'Giờ hẹn',CourseId:'Mã lớp',PartnerId:'Mã đối tác',
    HandoverStatus:'Bàn giao',StartAt:'Bắt đầu',EndAt:'Kết thúc',Format:'Loại buổi học',InstructorId:'Mã giáo viên',
    Complete:'Checklist hoàn tất',IssuedOn:'Ngày cấp',DeliveredAt:'Ngày giao',LeaveUntil:'Hạn bảo lưu',
    BaseCost:'Giá gốc',DefaultQuote:'Giá báo',Quote:'Giá báo CTV',Amount:'Số tiền',Result:'Kết quả',Minutes:'Số phút'};

async function officeAudit(token) {
    const d=await api('/admin/audit?'+queryArgs({...auditFilters,page:auditPage}));
    if(token!==loadId)return;
    show(panel('Nhật ký thao tác',btn('Lọc nhật ký',()=>formDialog('Bộ lọc nhật ký',[
        f('from','Từ ngày','date',auditFilters.from),f('to','Đến ngày','date',auditFilters.to),
        select('action','Hành động',['Create','Update','Convert','Append','ExportCsv','ExportCalendar'].map(x=>[x,auditLabel(x)]),auditFilters.action,true),
        f('entity','Đối tượng (mã nghiệp vụ)','text',auditFilters.entity),
        select('order','Thứ tự',[['newest','Gần nhất'],['oldest','Cũ nhất']],auditFilters.order??'newest')
    ],async vals=>{auditFilters=vals;auditPage=1;await navigate('audit');},'',{submitLabel:'Áp dụng',quiet:true})),
    table([['Thời gian',r=>date(r.at),r=>r.at],['Người thực hiện',r=>r.actorName==='system'?'Hệ thống':r.actorName],
        ['Hành động',r=>auditLabel(r.action)],['Đối tượng',r=>auditLabel(r.entity)],
        ['Mã / số dòng',r=>r.recordId],['Lý do / thay đổi',auditChangeDetail]],d.rows),
    pager(d,page=>{auditPage=page;void navigate('audit');})));
}
