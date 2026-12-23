'use strict';

const bugStatuses=[
    ['New','Mới tiếp nhận'],['Investigating','Đang xác minh'],['NeedsDiscussion','Cần bàn'],
    ['Fixing','Đang sửa'],['ReadyForRetest','Chờ kiểm thử lại'],['Closed','Đã đóng'],['Reopened','Mở lại']
];
const bugAreas=[
    ['dashboard','Tổng quan & công việc'],['leads','Lead & ghi danh'],['live','TikTok LIVE'],
    ['care','Hộp thư & chăm sóc'],['students','Học viên & hồ sơ'],['training','Lớp & đào tạo'],
    ['finance','Tài chính & bảng giá'],['exams','Thi & cấp bằng'],['portal','Cổng thông tin'],
    ['reports','Báo cáo'],['admin','Quản trị'],['other','Khác']
];
const bugSeverity=[
    ['P0','P0 · Ngừng việc hoặc mất/sai dữ liệu nghiêm trọng'],
    ['P1','P1 · Chặn nghiệp vụ chính'],
    ['P2','P2 · Có cách làm khác'],
    ['P3','P3 · Lỗi nhỏ']
];
const bugByRoute={
    dashboard:'dashboard',tasks:'dashboard',search:'dashboard',calendar:'dashboard',
    leads:'leads',contacts:'leads',inbox:'care',automation:'care',live:'live',
    students:'students','hoc-vien':'students','mau-ho-so':'students','lo-trinh':'students',templates:'students',
    partners:'training',courses:'training',instructors:'training',exams:'exams','sat-hach':'exams',
    finance:'finance',pricing:'finance','gia-doi-soat':'finance',reconciliation:'finance',attribution:'finance',
    portal:'portal','check-in':'portal','bao-cao':'reports',funnel:'reports','live-performance':'reports',
    conversion:'reports','live-finance':'reports',users:'admin',import:'admin',integrations:'admin',
    audit:'admin',backups:'admin','office-automation':'admin'
};
const bugText=(list,key)=>list.find(([id])=>id===key)?.[1]??key;
const bugCode=id=>'BUG-'+String(id).padStart(6,'0');
const bugBadge=key=>status(
    {New:'Pending',Investigating:'InProgress',NeedsDiscussion:'Blocked',Fixing:'InProgress',ReadyForRetest:'Sent',Closed:'Done',Reopened:'Pending'}[key],
    bugText(bugStatuses,key)
);
let bugPage=1,bugStatus='',bugPriority='';

function registerBugReports() {
    if (!$('#bug-report-dialog')) return;
    menu.push(['bug-reports','Nhật ký báo lỗi','⚑',['Admin','Advisor','Coordinator','Finance','Student','Partner']]);
    $('#bug-report-open').addEventListener('click',openBugReport);
    $('#bug-report-modal-open').addEventListener('click',openBugReport);
    $('#bug-report-close').addEventListener('click',()=>$('#bug-report-dialog').close());
    screens['bug-reports']=bugReportList;
}

function openBugReport() {
    const dialog=$('#bug-report-dialog'), body=$('#bug-report-body');
    if (dialog.open) return;
    const route=location.hash.match(/^#\/([a-z-]+)/)?.[1];
    // Do not send path, URL, IDs, form values, log contents, referring page or browser data.
    const area=bugByRoute[route]??'other';
    const operationId=crypto.randomUUID();
    const fields=[
        f('title','Tóm tắt lỗi','text','',{max:140,required:true,wide:true}),
        select('area','Chức năng',bugAreas,area),
        select('severity','Mức ảnh hưởng ước tính',bugSeverity,'P2'),
        f('steps','Bạn đã thao tác gì?','textarea','',{max:1200,required:true,wide:true,placeholder:'Ví dụ: Mở Học viên → Tài chính → Ghi nhận giao dịch → Lưu.'}),
        f('expected','Bạn mong đợi điều gì?','textarea','',{max:800,required:true}),
        f('actual','Thực tế xảy ra điều gì?','textarea','',{max:800,required:true}),
        f('caseRef','Mã ca QA (nếu có)','text','',{max:60,placeholder:'QA-001'}),
        f('evidenceRef','Mã lỗi hoặc bằng chứng (nếu có)','text','',{max:80,placeholder:'LOG:ABC123'})
    ];
    const entries=fields.map(x=>[x,...fieldNode(x)]);
    const error=el('p','error');error.setAttribute('role','alert');
    const form=el('form','');
    const save=el('button','primary','Gửi báo lỗi');save.type='submit';
    form.append(el('div','form-grid',entries.map(x=>x[1])),error,
        el('div','form-actions',btn('Hủy',()=>dialog.close()),save));
    body.replaceChildren(el('p','notice-box bug-privacy',
        'Ghi thao tác, thời điểm và mã Lead/học viên để quản trị tra đúng hồ sơ. Chỉ nêu thông tin cần để tái hiện lỗi; không dán mật khẩu, mã xác thực, CCCD hoặc dữ liệu sức khỏe.'),form);
    form.addEventListener('submit',async e=>{
        e.preventDefault();
        if(save.disabled)return;
        save.disabled=true;error.textContent='';
        try {
            const input=Object.fromEntries(entries.map(([field,,node])=>[field.name,node.value]));
            const report=await api('/bug-reports','POST',{...input,operationId});
            if(!dialog.open||!form.isConnected)return;
            const msg=el('p','notice-box','Đã ghi nhận '+bugCode(report.id)+'. Xem trạng thái trong Trợ giúp → Nhật ký báo lỗi.');
            msg.setAttribute('role','status');
            const back=btn('Về công việc',()=>dialog.close(),'primary');
            body.replaceChildren(msg,el('div','form-actions',
                !modal.open?btn('Xem báo lỗi',async()=>{dialog.close();await bugReportDetail(report.id);}):null,back));
            back.focus();
            // Re-read the visible list after a successful submission, without losing an open work form.
            if(!modal.open && /^#\/bug-reports\/?$/.test(location.hash)){
                bugPage=1;bugStatus='';bugPriority='';await navigate('bug-reports');
            }
        }catch(e){error.textContent=e.message;}
        finally{save.disabled=false;}
    });
    dialog.showModal();
}

function bugReportFilter(label,all,value,apply) {
    const [node,input]=fieldNode({name:label,title:label,type:'select',options:[['','Tất cả'],...all],value});
    input.addEventListener('change',()=>{bugPage=1;apply(input.value);navigate('bug-reports');});
    return node;
}

async function bugReportList(load) {
    const data=await api('/bug-reports?'+new URLSearchParams({page:bugPage,status:bugStatus,severity:bugPriority}));
    if(load!==loadId)return;
    show(panel(admin()?'Nhật ký báo lỗi':'Báo lỗi của tôi',
        el('p','muted bug-privacy',admin()
            ? 'Theo dõi báo lỗi từ nhân viên, học viên và đối tác. Lọc «Cần bàn» để về danh sách quyết định.'
            : 'Bạn chỉ xem được báo lỗi mình đã gửi. Quản trị viên sẽ cập nhật trạng thái.'),
        el('div','toolbar',bugReportFilter('Trạng thái',bugStatuses,bugStatus,v=>{bugStatus=v;}),
            bugReportFilter('Mức ảnh hưởng',bugSeverity,bugPriority,v=>{bugPriority=v;}),el('span','spacer'),
            btn('+ Gửi báo lỗi',openBugReport,'primary')),
        table([['Mã',x=>bugCode(x.id)],['Tóm tắt',x=>btn(x.title,()=>bugReportDetail(x.id),'ghost bug-title')],
            ['Chức năng',x=>bugText(bugAreas,x.area)],['Mức',x=>x.severity],['Trạng thái',x=>bugBadge(x.status)],
            ['Cập nhật',x=>date(x.updatedAt)]],data.rows),
        pager(data,p=>{bugPage=p;navigate('bug-reports');})));
}

function bugBlock(title,value) {
    return el('div','stack',el('h3','',title),el('p','bug-text',text(value)));
}

async function bugReportDetail(id) {
    if (typeof leadPilot !== "undefined" && leadPilot && !await leadPilot.leave()) return;
    const load=++loadId;
    if (typeof leadPilot !== 'undefined' && leadPilot?.enabled('bug-reports'))
        return leadPilot.render(load,'bug-reports',id);
    const x=await api('/bug-reports/'+id);
    if(load!==loadId)return;
    const r=x.report;
    setActiveNavigation('bug-reports');pushRoute('bug-reports',id);
    show(panel(bugCode(id),titleRow(r.title,bugText(bugAreas,r.area),
        btn('Về danh sách',()=>navigate('bug-reports')),
        x.version?btn('Cập nhật xử lý',()=>bugTriage(x),'primary'):null),
        kv([['Trạng thái',bugBadge(r.status)],['Mức ảnh hưởng',r.severity],['Gửi lúc',date(r.createdAt)],
            ['Cập nhật',date(r.updatedAt)],['Ca QA',r.caseRef],['Bằng chứng',r.evidenceRef],
            ...(x.version?[['Người gửi',x.reporter]]:[])])),
        panel('Tái hiện lỗi',el('div','stack',bugBlock('Thao tác',r.steps),bugBlock('Mong đợi',r.expected),bugBlock('Thực tế',r.actual))),
        ...(x.version?[
            panel('Xử lý nội bộ',el('div','stack',
                bugBlock('Nguyên nhân gốc',x.rootCause),bugBlock('Ảnh hưởng',x.impact),
                bugBlock('Tiến độ sửa',x.progress),bugBlock('Việc cần bàn',x.nextDecision),
                bugBlock('Mã bản sửa',x.fixRef),bugBlock('Kết quả kiểm thử lại',x.verification))),
            panel('Nhật ký cập nhật · 50 mục gần nhất',el('div','list-items',
                x.history.map(h=>el('div','stack',
                    el('div','row',el('strong','',h.actor),el('span','muted',date(h.createdAt)),bugBadge(h.status),h.severity),
                    el('p','bug-text',h.note),h.progress?el('p','bug-text',h.progress):null,
                    h.fixRef?el('span','muted',h.fixRef):null))))
        ]:[]));
}

function bugTriage(x) {
    const r=x.report;
    const next=x.nextStatuses.filter(s=>s!=='Closed'||r.status==='ReadyForRetest')
        .filter(s=>r.status!=='Closed'||s==='Reopened');
    formDialog('Xử lý '+bugCode(r.id),[
        select('status','Trạng thái',next.map(s=>[s,bugText(bugStatuses,s)]),next.includes(r.status)?r.status:next[0]),
        select('severity','Mức ảnh hưởng',bugSeverity,r.severity),
        f('rootCause','Nguyên nhân gốc','textarea',x.rootCause,{max:1200}),
        f('impact','Ảnh hưởng','textarea',x.impact,{max:1200}),
        f('progress','Tiến độ sửa','textarea',x.progress,{max:1200}),
        f('nextDecision','Phương án hoặc câu hỏi cần bàn','textarea',x.nextDecision,{max:1200}),
        f('fixRef','Mã bản sửa','text',x.fixRef,{max:80,placeholder:'GIT:abcd123'}),
        f('verification','Kết quả kiểm thử lại','textarea',x.verification,{max:1200}),
        f('note','Lý do cập nhật','textarea','',{wide:true,max:800,required:true})
    ],async values=>{
        await api('/bug-reports/'+r.id+'/triage','PUT',{...values,version:x.version});
        await bugReportDetail(r.id);
    },'Chuyển «Cần bàn» phải ghi câu hỏi. Chuyển «Chờ kiểm thử lại» cần nguyên nhân, ảnh hưởng và mã bản sửa. Chỉ đóng sau khi ghi kết quả kiểm thử lại.');
}
