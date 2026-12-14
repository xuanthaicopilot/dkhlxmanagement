'use strict';

function officeCsv(path, filename, filters=[]) {
    formDialog('Xuất dữ liệu CSV',[
        f('reason','Lý do xuất dữ liệu','textarea','',{required:true,wide:true,max:500}),
        ...filters
    ],async values=>{
        const blob=await api(path,'POST',values,'blob');
        const url=URL.createObjectURL(blob);
        const anchor=el('a');
        anchor.href=url;
        anchor.download=filename;
        anchor.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
    },'Lý do và tài khoản thực hiện được ghi vào nhật ký.',{submitLabel:'Xuất CSV',quiet:true});
}

const consentNames={InPerson:'Trực tiếp',Website:'Website',Phone:'Điện thoại',Zalo:'Zalo',Email:'Email',Paper:'Văn bản',Other:'Khác'};
function consentFields(x={}) {
    return [
        f('consent','Đã ghi nhận đồng ý chia sẻ','checkbox',x.consent??!!x.consentAt),
        select('consentChannel','Kênh ghi nhận',Object.entries(consentNames),x.consentChannel,true),
        f('consentAt','Thời điểm đồng ý (giờ VN)','datetime-local',local(x.consentAt)),
        f('consentEvidence','Căn cứ đồng ý','textarea',x.consentEvidence??'',{wide:true,max:500})
    ];
}
function bindConsentFields(form) {
    const checkbox=form.elements.consent;
    const sync=()=>{
        for(const name of ['consentChannel','consentAt','consentEvidence']){
            const control=form.elements[name];
            control.disabled=!checkbox.checked;
            control.required=checkbox.checked;
        }
    };
    checkbox.addEventListener('change',sync);
    sync();
}
const identityFields=()=>admin()&&meta.identityCheckConfigured
    ?[f('cccd','CCCD để kiểm tra trùng','password','',{inputMode:'numeric',autocomplete:'off'})]:[];

async function showPhoneMatches(form,draft) {
    if(!draft.phone?.trim())throw new Error('Nhập số điện thoại trước.');
    const result=await api('/contacts/duplicates?phone='+encodeURIComponent(draft.phone));
    showContactMatches(form,draft,result.visible,'Đã có hồ sơ cùng số điện thoại.','Chưa tìm thấy hồ sơ cùng số trong phạm vi của bạn.');
    return result.count>0;
}

async function showIdentityMatch(form,draft) {
    if(!draft.cccd?.trim())throw new Error('Nhập CCCD trước.');
    const {match}=await api('/contacts/check-identity','POST',{cccd:draft.cccd});
    showContactMatches(form,draft,match?[match]:[],'CCCD đã có trong hồ sơ.','Chưa tìm thấy hồ sơ cùng CCCD.');
    return !!match;
}

function showContactMatches(form,draft,matches,found,empty) {
    if(!form.isConnected)return;
    form.querySelector('.phone-matches')?.remove();
    const panel=el('div','notice-box phone-matches');
    if(matches.length){
        panel.append(el('strong','',found+' Chọn hồ sơ để tạo nhu cầu.'));
        panel.append(el('div','row',matches.map(c=>btn('#'+c.id+' · '+c.name+(c.area?' · '+c.area:''),
            ()=>leadForm(c,{...draft,cccd:undefined})))));
    }else panel.textContent=empty;
    form.querySelector('.form-grid').after(panel);
}

const financeMethods={Cash:'Tiền mặt',Bank:'Ngân hàng',Unclassified:'Chưa phân loại'};
const dayDisplay=value=>value?value.split('-').reverse().join('/'):'—';
let financeFilters={}, financePage=1, reconciliationFilters={};

async function officeFinance(token) {
    const query=new URLSearchParams(Object.entries(financeFilters).filter(([,value])=>value));
    query.set('page',financePage);
    const [data,partners]=await Promise.all([api('/finance?'+query),api('/finance/partners')]);
    if(token!==loadId)return;
    const t=data.totals;
    const apply=()=>formDialog('Lọc hồ sơ tài chính',[
        f('q','Tên học viên hoặc dịch vụ','text',financeFilters.q??''),
        select('partnerId','Đối tác',partners.map(p=>[p.id,p.name]),financeFilters.partnerId,true,true),
        f('from','Ngày ghi danh từ','date',financeFilters.from??''),
        f('to','Ngày ghi danh đến','date',financeFilters.to??''),
        select('sort','Sắp xếp toàn bộ kết quả',[['newest','Mới nhất'],['oldest','Cũ nhất'],['name','Tên A–Z'],['debt','Công nợ cao'],['overdue','Quá hạn cao']],financeFilters.sort??'newest')
    ],async values=>{financeFilters=values;financePage=1;await navigate('finance');},
    'Tổng hợp công nợ hiện tại của tất cả hồ sơ trong bộ lọc.',{submitLabel:'Áp dụng',quiet:true});
    const exportLedger=()=>officeCsv('/finance/payments.csv','payments.csv',[
        select('partnerId','Đối tác',partners.map(p=>[p.id,p.name]),financeFilters.partnerId,true,true),
        f('from','Ngày giao dịch từ','date'),f('to','Ngày giao dịch đến','date')
    ]);
    const totalCaption='Toàn bộ '+data.total+' hồ sơ đã lọc';
    show(el('div','metrics',metric('Học phí đã thu',money(t.tuitionPaid),totalCaption),
        metric('Học phí còn lại',money(t.tuitionRemaining),totalCaption,'warning'),
        metric('Phí giới thiệu đã thu',money(t.referralPaid),totalCaption,'green'),
        metric('Phí giới thiệu còn lại',money(t.referralRemaining),totalCaption),
        metric('Học phí quá hạn',money(t.overdueAmount),t.overdueCount+' hồ sơ','warning')),
    t.scheduleReviewCount?el('p','notice-box',t.scheduleReviewCount+' hồ sơ có lịch khác tổng phải thu. Chưa tính quá hạn cho đến khi lập lại lịch.'):null,
    t.overpaid?el('p','notice-box','Thu thừa cần đối soát: '+money(t.overpaid)+'. Không bù với nợ hồ sơ khác.'):null,
    panel('Học phí & đối soát',el('div','toolbar',
        searchBox(financeFilters.q??'',q=>{financeFilters.q=q;financePage=1;navigate('finance');},'Tìm học viên hoặc dịch vụ'),
        btn('Lọc hồ sơ',apply),btn('Đối soát theo ngày',()=>navigate('reconciliation')),btn('Xuất sổ giao dịch CSV',exportLedger)),
        financeFilters.from||financeFilters.to||financeFilters.partnerId?el('p','muted',
            'Ngày ghi danh '+dayDisplay(financeFilters.from)+' – '+dayDisplay(financeFilters.to)+' · '+
            (partners.find(p=>p.id===financeFilters.partnerId)?.name??'Tất cả đối tác')):null,
        table([['Học viên',r=>btn(r.name,()=>financeDetail(r.id),'ghost')],['Dịch vụ / hạng bằng',r=>r.serviceLabel??r.service],['Nhân viên',r=>r.employee],['Đối tác',r=>r.partner],
            ['Phải thu',r=>money(r.adjustedTotal??r.tuitionAgreed)],['Đã thu',r=>money(r.tuitionPaid)],
            ['Còn lại',r=>r.status==='Cancelled'?'Đã hủy':r.pendingQuote?'Chờ chốt phí':r.overpaid?'Thừa '+money(r.overpaid):money(r.tuitionRemaining)],
            ['Đợt còn lại',r=>r.status==='Cancelled'?'—':r.pendingQuote?'—':r.scheduleNeedsReview?'Rà soát lịch':r.installmentsRemaining??(r.tuitionRemaining?'Chưa lập':'Đã đủ')],
            ['Hạn cuối',r=>dayDisplay(r.finalDue),r=>r.finalDue],
            ['Đợt đến hạn kế tiếp',r=>dayDisplay(r.nextDue),r=>r.nextDue],['Nợ quá hạn',r=>money(r.overdueAmount)],['Tuổi nợ',r=>r.overdueDays?r.overdueDays+' ngày':'—'],
            ['Thu DKHLX',r=>money(r.tuitionDkhlx)],['Thu đối tác',r=>money(r.tuitionPartner)],
            ['Phí giới thiệu còn',r=>money(r.referralRemaining)]],data.rows),
        pager(data,p=>{financePage=p;navigate('finance');})),meta.studentFinance?profitSummary(data):null);
}

async function officeReconciliation(token) {
    const filters=new URLSearchParams(Object.entries(reconciliationFilters).filter(([,value])=>value));
    const [report,partners]=await Promise.all([api('/finance/reconciliation?'+filters),api('/finance/partners')]);
    if(token!==loadId)return;
    const rows=['DKHLX','Partner'].flatMap(recipient=>Object.entries(financeMethods).map(([method,title])=>{
        const items=report.rows.filter(r=>r.recipient===recipient&&r.method===method);
        const receipts=items.filter(r=>r.kind.endsWith('Receipt')).reduce((a,r)=>a+r.amount,0);
        const refunds=items.filter(r=>r.kind.endsWith('Refund')).reduce((a,r)=>a+r.amount,0);
        return {recipient,method,title,receipts,refunds,net:receipts-refunds};
    }));
    const compare=(row,name)=>{
        if(row.method==='Unclassified'||row.recipient!=='DKHLX')return null;
        const input=el('input','');
        input.type='number';
        input.step='1';
        input.setAttribute('aria-label',name+' '+row.title);
        const result=el('span','muted','');
        input.addEventListener('input',()=>{
            result.textContent=input.value!==''&&Number.isSafeInteger(Number(input.value))
                ?'Lệch '+money(Number(input.value)-row.net):'';
        });
        return el('div','stack',input,result);
    };
    const apply=()=>formDialog('Ngày đối soát',[
        f('day','Ngày giao dịch (giờ VN)','date',report.day,{required:true}),
        select('partnerId','Đối tác',partners.map(x=>[x.id,x.name]),reconciliationFilters.partnerId,true,true)
    ],async values=>{reconciliationFilters=values;await navigate('reconciliation');},'',{submitLabel:'Áp dụng',quiet:true});
    show(panel('Đối soát tiền mặt và ngân hàng',
        el('div','row',btn('Quay lại Tài chính',()=>navigate('finance')),btn('Chọn ngày và đối tác',apply),
            el('strong','',dayDisplay(report.day))),
        table([['Bên nhận',r=>label(r.recipient)],['Phương thức',r=>r.title],['Đã thu',r=>money(r.receipts)],
            ['Đã hoàn',r=>money(r.refunds)],['Thu ròng theo sổ',r=>money(r.net)],
            ['Biến động ròng thực tế',r=>compare(r,'Biến động ròng')]],rows),
        el('p','muted small','Nhập chênh lệch thu–chi thực tế trong ngày từ quỹ hoặc sao kê để so với sổ. Các giá trị nhập ở đây dùng để đối chiếu tại chỗ.')));
}

async function officeBackups(token) {
    const s=await api('/admin/backups/status');
    if(token!==loadId)return;
    show(panel('Sao lưu SQLite',kv([
        ['Lịch tự động',s.enabled?`Mỗi ngày lúc ${s.hourVietnam}:00 (giờ VN)`:'Chưa cấu hình'],
        ['Bản sao tự động xác minh gần nhất',s.lastVerifiedAt?date(s.lastVerifiedAt):'Chưa có'],
        ['Lỗi gần nhất',s.lastFailure??'—']
    ]),btn('Làm mới',()=>navigate('backups'))));
}

function registerOffice() {
    menu.push(['reconciliation','Đối soát quỹ','≡',['Admin','Finance']],['backups','Sao lưu','▣',['Admin']]);
    screens.finance=officeFinance;
    screens.reconciliation=officeReconciliation;
    screens.backups=officeBackups;
}
