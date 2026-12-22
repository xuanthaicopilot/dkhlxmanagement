'use strict';

const v3Modules = new Set();
const v3EnrollmentTabs = new Map();
const v3Labels = {
    Missing: 'Còn thiếu', Received: 'Đã nhận', Verified: 'Đã xác minh', Rejected: 'Từ chối',
    Expired: 'Hết hạn', NotApplicable: 'Không áp dụng', LegacyRecorded: 'Đã ghi theo V2',
    Unverified: 'Chờ xác minh', Superseded: 'Đã thay thế', Unknown: 'Chưa xác định',
    Manual: 'Nội bộ', Partner: 'Đối tác', Live: 'TikTok LIVE', Message: 'Tin nhắn', Activity: 'Công việc',
    Care: 'Chăm sóc', Assignment: 'Phân công', Planned: 'Dự kiến', Confirmed: 'Đã xác nhận', Closed: 'Đã chốt',
    Draft: 'Bản nháp', Published: 'Đã công bố', Registered: 'Đã đăng ký', Passed: 'Đạt', Failed: 'Chưa đạt',
    Absent: 'Vắng', Withdrawn: 'Hủy đăng ký', Reviewed: 'Đã đối soát', Issued: 'Đã cấp'
};
const v3Label = value => v3Labels[value] ?? label(value);
const v3Params = values => new URLSearchParams(Object.entries(values).filter(([, value]) => value !== '' && value != null));
const v3Select = (name, title, items, selected = '', blank = false) =>
    select(name, title, items.map(item => Array.isArray(item) ? item : [item, v3Label(item)]), selected, blank);

async function loadV3Menu() {
    const features = await api('/v3/features');
    for (const module of features.modules) v3Modules.add(module);
    const add = (module, key, title, icon, handler, permitted = true) => {
        if (!v3Modules.has(module) || !permitted) return;
        menu.push([key, title, icon, [me.role]]);
        screens[key] = handler;
    };
    add('Recruitment', 'hoc-vien', 'Học viên 360', '▣', v3StudentList);
    add('Documents', 'mau-ho-so', 'Mẫu giấy tờ', '▤', v3ChecklistList, coord());
    add('Operations', 'lo-trinh', 'Lộ trình phiên bản', '⇢', v3WorkflowList, admin());
    add('Finance', 'gia-doi-soat', 'Giá và đối soát', '₫', v3FinanceView, finance());
    add('Exams', 'sat-hach', 'Sát hạch V3', '▦', v3ExamView, coord());
    add('Reporting', 'bao-cao', 'Báo cáo theo kỳ', '◫', v3ReportView);
}

let v3StudentFilter = {q: '', page: 1, sort: 'newest'};
async function v3StudentList(request) {
    const rows = await api('/v3/students?' + v3Params(v3StudentFilter));
    if (request !== loadId) return;
    const reload = changes => {
        v3StudentFilter = {...v3StudentFilter, page: 1, ...changes};
        return navigate('hoc-vien');
    };
    const [,sort] = fieldNode(v3Select('sort', 'Sắp xếp học viên', [
        ['newest', 'Mã giảm dần'], ['oldest', 'Mã tăng dần'], ...(me.role === 'Finance' ? [] : [['name', 'Theo tên']])
    ], v3StudentFilter.sort));
    sort.addEventListener('change', () => reload({sort: sort.value}));
    show(panel('Học viên 360',
        el('div', 'toolbar', searchBox(v3StudentFilter.q, q => reload({q}), 'Tìm học viên hoặc mã hồ sơ'), sort,staff()?btn('+ Thêm học viên',()=>directContact(true),'primary'):null),
        table([['Học viên', r => btn(r.name ?? ('Hồ sơ ' + r.id), () => v3StudentDetail(r.id), 'ghost')],
            ['Ghi danh', r => r.enrollments], ['Nhu cầu', r => r.leads]], rows.rows),
        pager(rows, page => reload({page}))));
}

async function v3StudentDetail(id) {
    const request = ++loadId;
    setActiveNavigation('hoc-vien');
    pushRoute('hoc-vien', id);
    show(panel('Đang tải hồ sơ…'));
    const data = await api('/v3/students/' + id);
    if (request !== loadId) return;
    const detail = el('div', 'stack');
    const tabs = el('div', 'row');
    const refresh = async render => {
        detail.replaceChildren(el('p','muted','Đang tải…'));
        await render();
    };
    const services = data.serviceHistory ?? [];
    const current = [...new Set(services.filter(x=>['Pending','Active'].includes(x.status)).map(x=>x.serviceLabel))];
    const list = () => detail.replaceChildren(...[
        panel('Dịch vụ của học viên', el('p','','Đang sử dụng: '+(current.join(' · ')||'Không có ghi danh đang mở')),
            serviceHistoryPanel(services)),
        panel('Ghi danh', table([
            ['Mã', r => r.id], ['Dịch vụ', r => r.service], ['Trạng thái', r => v3Label(r.status)],
            ['Thao tác', r => el('div','row',btn('Xem hồ sơ', () => refresh(() => v3EnrollmentDetail(r, detail, list))),finance()?btn('Tài chính',()=>financeDetail(r.id)):null)]
        ], data.enrollments)),
        data.leads.length ? panel('Nhu cầu', table([
            ['Mã', r => btn(String(r.id), () => leadDetail(r.id), 'ghost')], ['Dịch vụ', r => r.service],
            ['Nguồn', r => r.source], ['Trạng thái', r => v3Label(r.status)], ['Hẹn lại', r => date(r.followUpAt)]
        ], data.leads)) : null].filter(Boolean));
    tabs.append(btn('Ghi danh và nhu cầu', list));
    if (admin() || me.role === 'Advisor')
        tabs.append(btn('Lịch sử tương tác', () => refresh(() => v3Timeline(id, detail))));
    list();
    show(titleRow(data.name ?? ('Hồ sơ ' + id), 'Mã hồ sơ ' + id, btn('Danh sách', () => navigate('hoc-vien'))), tabs, detail);
}

async function v3Timeline(id, target, query = {}, cursor = null, previous = []) {
    const page = await api('/v3/students/' + id + '/timeline?' + v3Params({...query, cursor}));
    const rows = [...previous, ...page.rows];
    const [kindGroup, kind] = fieldNode(v3Select('source', 'Nguồn tương tác', ['Live', 'Message', 'Activity', 'Care', 'Assignment'], query.source, true));
    const [sessionGroup, session] = fieldNode(f('sessionId', 'Mã phiên LIVE', 'number', query.sessionId));
    const apply = () => v3Timeline(id, target, {source: kind.value, sessionId: session.value});
    target.replaceChildren(panel('Lịch sử tương tác',
        el('div', 'toolbar', kindGroup, sessionGroup, btn('Áp dụng', apply)),
        table([['Thời điểm', r => date(r.occurredAt)], ['Nguồn', r => v3Label(r.source)], ['Phiên', r => r.source === 'Live' ? r.contextId : null],
            ['Nội dung', r => r.content || v3Label(r.state)]], rows),
        page.next && rows.length < 300 ? btn('Tải thêm', () => v3Timeline(id, target, query, page.next, rows)) : null));
}

async function v3EnrollmentDetail(row, target, back) {
    const body = el('div', 'stack');
    const tabs = el('div', 'row', btn('Về danh sách ghi danh', back));
    const available = [
        ['Documents', 'Giấy tờ', () => v3DocumentList(row.id, body)],
        ['Operations', 'Tiến độ', () => v3ProgressList(row.id, body)],
        ['Exams', 'Sát hạch', () => v3StudentExams(row.id, body)],
        ['Finance', 'Học phí', () => v3ReceivableView(row.id, body)]
    ].filter(([module]) => v3Modules.has(module));
    for (const [module, title, load] of available) {
        tabs.append(btn(title, async () => { v3EnrollmentTabs.set(row.id, module); await load(); }));
    }
    target.replaceChildren(panel('Ghi danh ' + row.id, kv([['Dịch vụ', row.service], ['Trạng thái', v3Label(row.status)],
        ['Tiến độ', row.totalSteps == null ? null : row.completedSteps + '/' + row.totalSteps]]), tabs), body);
    const preferred = available.find(([module]) => module === v3EnrollmentTabs.get(row.id)) ?? available[0];
    if (preferred) await preferred[2]();
}

async function v3DocumentList(id, target, page = 1) {
    const result = await api('/v3/enrollments/' + id + '/documents?page=' + page);
    target.replaceChildren(panel('Giấy tờ', table([
        ['Giấy tờ', r => r.title], ['Bắt buộc', r => r.required ? 'Có' : 'Không'], ['Trạng thái', r => v3Label(r.status)],
        ['Hạn', r => r.expiresOn], ['Thao tác', r => coord() ? btn('Cập nhật', () => v3DocumentEdit(id, r, target, page)) : '—']
    ], result.rows), pager(result, next => v3DocumentList(id, target, next))));
}

function v3DocumentEdit(id, row, target, page) {
    formDialog('Xác minh ' + row.title, [
        v3Select('status', 'Trạng thái', ['Missing', 'Received', 'Verified', 'Rejected', 'Expired', ...(!row.required ? ['NotApplicable'] : [])],
            row.status === 'LegacyRecorded' ? 'Received' : row.status),
        f('expiresOn', 'Hạn sử dụng', 'date', row.expiresOn ?? ''), f('evidenceRef', 'Mã tham chiếu nội bộ', 'text', '', {placeholder: 'HS:ABC-123'}),
        v3Select('reason', 'Lý do', [['Unreadable', 'Không đọc được'], ['Incorrect', 'Sai thông tin'],
            ['Outdated', 'Hết hạn'], ['NotRequired', 'Không bắt buộc'], ['Other', 'Khác']], '', true)
    ], async values => {
        await api('/v3/enrollments/' + id + '/documents/' + row.id, 'PUT',
            {...values, expiresOn: values.expiresOn || null, version: row.version});
        await v3DocumentList(id, target, page);
    });
}

async function v3ProgressList(id, target, page = 1) {
    const data = await api('/v3/enrollments/' + id + '/progress?page=' + page);
    target.replaceChildren(panel('Tiến độ', kv([['Bước đã xử lý', data.operationalComplete + '/' + data.operationalTotal],
        ['Điều kiện pháp lý', v3Label(data.legalEligibility)]]),
    table([['Hạng mục', r => ({Theory:'Lý thuyết', Cabin:'Cabin', PracticeYard:'Thực hành sân', PracticeRoad:'Thực hành đường',
        InternalExam:'Kiểm tra nội bộ', Other:'Khác'}[r.category])], ['Nguồn', r => v3Label(r.source)], ['Số phút', r => r.minutes],
        ['Xác minh', r => v3Label(r.verification)], ['Thời điểm', r => date(r.occurredAt)]], data.rows),
    pager(data, next => v3ProgressList(id, target, next))));
}

async function v3StudentExams(id, target, page = 1) {
    const data = await api('/v3/enrollments/' + id + '/exams?page=' + page);
    target.replaceChildren(panel('Sát hạch', kv([['GPLX', v3Label(data.license)]]),
        table([['Lượt', r => r.attemptNo], ['Đợt', r => r.title], ['Thời điểm', r => date(r.startsAt)],
            ['Kết quả', r => v3Label(r.result)], ['Xác minh', r => r.verified ? 'Đã xác minh' : 'Chưa xác minh']], data.rows),
        pager(data, next => v3StudentExams(id, target, next))));
}

async function v3ReceivableView(id, target) {
    const data = await api('/v3/enrollments/' + id + '/receivable');
    target.replaceChildren(panel('Học phí', kv([['Thỏa thuận', money(data.tuitionAgreed)], ['Đã thu ròng', money(data.tuitionNet)],
        ['Điều chỉnh', money(data.adjustment)], [data.signedBalance < 0 ? 'Thu thừa' : 'Còn phải thu', money(Math.abs(data.signedBalance))],
        ['Hạn chung', data.dueOn ?? 'Chưa xác định']]),
    data.cancelled ? el('p','notice-box','Hồ sơ đã hủy. Chỉ hiển thị lịch sử thu và hoàn.') : null,
    data.scheduleNeedsReview ? el('p','notice-box','Tổng các đợt cần rà soát sau khi điều chỉnh học phí.') : null,
    table([['Đợt', r => r.number], ['Ngày đến hạn', r => r.dueOn], ['Số tiền', r => money(r.amount), r => r.amount],
        ['Đã thu', r => money(r.paid), r => r.paid], ['Còn lại', r => money(r.remaining), r => r.remaining]], data.plan),
    table([['Loại giao dịch', r => v3Label(r.kind)], ['Bên nhận', r => v3Label(r.recipient)],
        ['Số tiền', r => money(r.amount), r => r.amount]], data.entries)));
}

async function v3ChecklistList(request, page = 1) {
    const data = await api('/v3/document-templates?page=' + page);
    if (request !== loadId) return;
    const add = async () => {
        const services = await api('/v3/services');
        formDialog('Công bố mẫu giấy tờ', [
            v3Select('serviceCode', 'Dịch vụ', services.map(x => [x.code, x.name])),
            f('policyRef', 'Mã chính sách', 'text', '', {required:true, placeholder:'HS:POLICY-01'}),
            f('effectiveAt', 'Hiệu lực (giờ Việt Nam)', 'datetime-local', vnNow(), {required:true}),
            f('items', 'Các mục, mỗi dòng mã | tên | bắt buộc (1 hoặc 0)', 'textarea', '', {wide:true, required:true})
        ], async values => {
            const items = values.items.split('\n').filter(line => line.trim()).map(line => {
                const [code, title, required, ...extra] = line.split('|').map(value => value.trim());
                if (!code || !title || !['1', '0'].includes(required) || extra.length) throw new Error('Mỗi dòng cần mã, tên và 1 hoặc 0.');
                return {code, title, required: required === '1'};
            });
            await api('/v3/document-templates', 'POST', {...values, items});
            await navigate('mau-ho-so');
        }, '', {submitLabel:'Công bố'});
    };
    show(panel('Mẫu giấy tờ', admin() ? btn('Công bố phiên bản', add, 'primary') : null,
        table([['Dịch vụ', r => r.serviceCode], ['Phiên bản', r => r.revision], ['Hiệu lực', r => date(r.effectiveAt)],
            ['Giấy tờ', r => r.items.map(item => item.title).join(', ')]], data.rows),
        pager(data, next => v3ChecklistList(request, next))));
}

async function v3WorkflowList(request, page = 1) {
    const data = await api('/v3/workflows?page=' + page);
    if (request !== loadId) return;
    const publish = row => formDialog('Công bố ' + row.name, [
        f('effectiveAt','Hiệu lực (giờ Việt Nam)','datetime-local',vnNow(),{required:true})
    ], async values => {
        await api('/v3/workflows/' + row.id + '/publish','PUT',{...values,version:row.version});
        await v3WorkflowList(request, page);
    });
    show(panel('Lộ trình phiên bản', table([['Mẫu', r => r.name], ['Dịch vụ', r => r.service], ['Phiên bản', r => r.revision],
        ['Trạng thái', r => v3Label(r.state)], ['Hiệu lực', r => date(r.effectiveAt)],
        ['Thao tác', r => r.state === 'Draft' ? btn('Công bố', () => publish(r)) : '—']], data.rows),
    pager(data, next => v3WorkflowList(request, next))));
}

async function v3FinanceView(request, group = 'prices', page = 1) {
    const response = await api('/v3/finance/' + group + '?page=' + page);
    if (request !== loadId) return;
    const prices = group === 'prices';
    const reload = () => v3FinanceView(request, group, page);
    const editSettlement = (row, state = null) => formDialog(state ? v3Label(state) : 'Thêm giao dịch vào kỳ ' + row.id,
        state ? [] : [f('paymentId','Mã giao dịch','number','',{required:true,min:1})], async values => {
            await api('/v3/finance/settlements/' + row.id,'PUT',{...values,state,version:row.version});
            await reload();
        }, state === 'Closed' ? 'Kỳ đã chốt sẽ giữ nguyên các dòng giao dịch.' : '');
    const lines = async row => {
        const data = await api('/v3/finance/settlements/' + row.id + '/lines');
        $('#modal-title').textContent = 'Giao dịch kỳ ' + row.id;
        $('#modal-body').replaceChildren(table([['Mã giao dịch', x=>x.paymentId], ['Loại', x=>v3Label(x.kind)],
            ['Bên nhận', x=>v3Label(x.recipient)], ['Số tiền', x=>money(x.signedAmount), x=>x.signedAmount]], data.rows));
        if (!modal.open) modal.showModal();
    };
    const columns = prices ? [['Dịch vụ',r=>r.serviceCode],['Đối tác',r=>r.partnerId],['Hiệu lực',r=>r.startsOn],
        ['Học phí',r=>money(r.tuition),r=>r.tuition],['Phí giới thiệu',r=>money(r.referral),r=>r.referral]]
        : [['Kỳ',r=>r.id],['Đối tác',r=>r.partnerId],['Từ ngày',r=>r.from],['Đến trước ngày',r=>r.to],['Trạng thái',r=>v3Label(r.state)],
            ['Thao tác',r=>el('div','row',btn('Xem giao dịch',()=>lines(r)),
                r.state==='Draft'?btn('Thêm nguồn',()=>editSettlement(r)):null,
                admin()&&r.state==='Draft'?btn('Đối soát',()=>editSettlement(r,'Reviewed')):null,
                admin()&&r.state==='Reviewed'?btn('Chốt kỳ',()=>editSettlement(r,'Closed')):null)]];
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10);
    const create = async () => {
        const partners = await api('/finance/partners');
        const partnerOptions = partners.map(row=>[row.id,row.name]);
        if (prices) {
            const services = await api('/v3/services');
            formDialog('Công bố bảng giá', [
                v3Select('serviceCode','Dịch vụ',services.map(s=>[s.code,s.name])),
                select('partnerId','Đối tác',partnerOptions,'',true,true),f('siteId','Mã địa điểm','number','',{min:1}),
                f('startsOn','Từ ngày','date',today,{required:true}),f('endsBefore','Đến trước ngày','date'),
                f('tuition','Học phí (VND)','number',0,{required:true}),f('referral','Phí giới thiệu (VND)','number',0,{required:true}),
                f('baseCost','Giá vốn (VND)','number'),f('termsRef','Mã điều khoản','text','',{required:true})
            ], async values => {
                await api('/v3/finance/prices','POST',{...values,endsBefore:values.endsBefore||null});
                await reload();
            });
        } else {
            formDialog('Tạo kỳ đối soát', [
                select('partnerId','Đối tác',partnerOptions,'',false,true),f('from','Từ ngày','date',today,{required:true}),
                f('to','Đến trước ngày','date','',{required:true})
            ],async values=>{await api('/v3/finance/settlements','POST',values);await reload();});
        }
    };
    show(panel(prices ? 'Bảng giá' : 'Kỳ đối soát', el('div','row',
        btn('Bảng giá',()=>v3FinanceView(request,'prices')),btn('Kỳ đối soát',()=>v3FinanceView(request,'settlements')),
        !prices||admin()?btn(prices?'Công bố bảng giá':'Tạo kỳ đối soát',create,'primary'):null),
    table(columns,response.rows),pager(response,next=>v3FinanceView(request,group,next))));
}

async function v3ExamView(request, page = 1) {
    const data = await api('/v3/exam-events?page=' + page);
    if (request !== loadId) return;
    show(panel('Đợt sát hạch', table([['Đợt',r=>r.title],['Dịch vụ',r=>r.service],['Đơn vị sát hạch',r=>r.partnerId],
        ['Ngày thi',r=>date(r.startsAt)],['Chỉ tiêu',r=>r.capacity],['Trạng thái',r=>v3Label(r.state)]],data.rows),
    pager(data,next=>v3ExamView(request,next))));
}

function v3ReportView(request) {
    const end = new Date(Date.now() + 86400000 + 7 * 3600000).toISOString().slice(0,10);
    const start = end.slice(0,7) + '-01';
    const output = el('div','stack');
    show(panel('Báo cáo theo kỳ', output));
    return v3ReportLoad(request, output, {from:start === end ? new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10) : start,to:end});
}

async function v3ReportLoad(request, target, filter, page = 1) {
    const data = await api('/v3/reports/cohort?' + v3Params({...filter,page}));
    if (request !== loadId) return;
    const fields = [['from','Từ ngày','date'],['to','Đến trước ngày','date'],['source','Nguồn','text'],['service','Dịch vụ','text'],
        ['partnerId','Mã đối tác','number'],['courseId','Mã lớp','number']];
    const entries = fields.map(([key,title,type]) => [key,...fieldNode(f(key,title,type,filter[key],{required:type==='date'}))]);
    const form = el('form','toolbar',entries.map(([,entry])=>entry));
    const apply = el('button','primary','Áp dụng');
    form.append(apply);
    form.addEventListener('submit',async event=>{
        event.preventDefault();
        try { await v3ReportLoad(request,target,Object.fromEntries(entries.map(([key,,entry])=>[key,entry.value]))); }
        catch(error){notice(error.message,true);}
    });
    const download = () => formDialog('Xuất báo cáo', [f('reasonRef','Mã yêu cầu nội bộ','text','',{required:true,placeholder:'BC:YEUCAU-01'})], async ({reasonRef})=>{
        const blob = await api('/v3/reports/cohort/export','POST',{
            from:filter.from,to:filter.to,source:filter.source||null,service:filter.service||null,
            partnerId:Number(filter.partnerId)||null,courseId:Number(filter.courseId)||null,reasonRef
        },'blob');
        const url=URL.createObjectURL(blob);
        const anchor=el('a','');anchor.href=url;anchor.download='dkhlx-cohort-v3.csv';anchor.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    target.replaceChildren(...[form,el('div','metrics',metric('Lead trong kỳ',data.leads),metric('Chuyển đổi từ Lead trong kỳ',data.converted),
        metric('Ghi danh trong kỳ',data.enrolled),metric('Thi đạt đã xác minh',data.verifiedPassed + '/' + data.verifiedAttended)),
        btn('Xuất CSV',download),
        table([['Nguồn',r=>r.source],['Dịch vụ',r=>r.service],['Lead',r=>r.leads],['Đã ghi danh',r=>r.converted]],data.rows),
        pager(data,next=>v3ReportLoad(request,target,filter,next)),
        data.payments ? table([['Loại giao dịch',r=>v3Label(r.kind)],['Bên nhận',r=>v3Label(r.recipient)],
            ['Giao dịch',r=>r.transactions],['Tổng tiền',r=>money(r.amount),r=>r.amount]],data.payments) : null].filter(Boolean));
}
