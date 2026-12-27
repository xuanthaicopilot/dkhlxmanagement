'use strict';
const $=s=>document.querySelector(s), app=$('#app'), content=$('#content'), modal=$('#modal');
const L={New:'Lead mới',Consulting:'Đang tư vấn',Quoted:'Đã báo phí',Appointment:'Hẹn ghi danh',OnHold:'Tạm hoãn',Lost:'Không tiếp tục',Converted:'Đã ghi danh',Pending:'Chờ xử lý',Active:'Đang học',Completed:'Hoàn thành',Cancelled:'Đã hủy',NotSent:'Chưa bàn giao',Sent:'Chờ tiếp nhận',Accepted:'Đã tiếp nhận',Rejected:'Từ chối',InProgress:'Đang thực hiện',Done:'Hoàn thành',Skipped:'Bỏ qua',Blocked:'Vướng mắc',TuitionReceipt:'Thu học phí',TuitionRefund:'Hoàn học phí',ReferralReceipt:'Thu phí giới thiệu',ReferralRefund:'Hoàn phí giới thiệu',DKHLX:'DKHLX',Partner:'Đối tác',Admin:'Quản trị',Advisor:'Tư vấn viên',Coordinator:'Điều phối',Finance:'Tài chính',Student:'Học viên',FollowUp:'Chăm sóc',Call:'Cuộc gọi',Document:'Hồ sơ',Training:'Đào tạo',Exam:'Sát hạch',Other:'Khác'};
let me,meta={},loadId=0,ownerCache=[],partnerCache=[],courseCache=[],templateCache=[];
const admin=()=>me?.role==='Admin', staff=()=>['Admin','Advisor','Coordinator'].includes(me?.role), coord=()=>['Admin','Coordinator'].includes(me?.role), finance=()=>['Admin','Finance'].includes(me?.role), portal=()=>['Student','Partner'].includes(me?.role);
const text=x=>x===null||x===undefined||x===''?'—':String(x), label=x=>L[x]||text(x), money=x=>Number(x||0).toLocaleString('vi-VN')+' ₫';
const dt=x=>{if(!x)return null;return new Date(typeof x==='string'&&!/Z$|[+-]\d\d:\d\d$/.test(x)?x+'Z':x);};
const date=x=>x?new Intl.DateTimeFormat('vi-VN',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(dt(x)):'—';
const local=x=>{if(!x)return '';const d=dt(x);return new Date(d.getTime()+7*3600000).toISOString().slice(0,16);};
const vnNow=()=>local(new Date().toISOString());
function el(tag,cls,...children){const e=document.createElement(tag);if(cls)e.className=cls;for(const child of children.flat(Infinity)){if(child===null||child===undefined||child===false)continue;e.append(child instanceof Node?child:document.createTextNode(String(child)));}return e;}
function btn(title,fn,cls=''){const b=el('button',cls,title);b.type='button';let running=false;b.addEventListener('click',async()=>{if(b.disabled||running)return;running=true;try{await fn();}catch(e){notice(e.message,true);}finally{running=false;}});return b;}
function askBusinessConfirmation(message,{title='Xác nhận thao tác',accept='Xác nhận',cancel='Hủy'}={}){
    const dialog=$('#business-confirmation');
    if(!dialog||dialog.open||$('.dk-confirm-dialog[open]'))return Promise.resolve(false);
    const previous=document.activeElement;
    const no=$('#business-confirmation-cancel'),yes=$('#business-confirmation-accept');
    $('#business-confirmation-title').textContent=title;
    $('#business-confirmation-message').textContent=message;
    no.textContent=cancel;yes.textContent=accept;
    return new Promise(resolve=>{
        const events=new AbortController();
        const options={signal:events.signal};
        const done=accepted=>{
            events.abort();
            if(dialog.open)dialog.close();
            if(previous instanceof HTMLElement&&previous.isConnected&&!previous.matches(':disabled'))
                previous.focus({preventScroll:true});
            resolve(accepted);
        };
        no.addEventListener('click',()=>done(false),options);
        yes.addEventListener('click',()=>done(true),options);
        dialog.addEventListener('cancel',event=>{event.preventDefault();done(false);},options);
        dialog.addEventListener('close',()=>{if(!dialog.open)done(false);},options);
        try{dialog.showModal();no.focus();}
        catch{done(false);}
    });
}
function link(title,href){const a=el('a','file-link',title);a.href=href;return a;}
function notice(message,isError=false){const n=$('#notice');n.hidden=false;n.className=isError?'error':'';n.textContent=message;n.scrollIntoView({block:'nearest'});}
function clearNotice(){$('#notice').hidden=true;}
async function api(path,method='GET',body,responseType){const headers={'Accept':'application/json'};if(method!=='GET'){headers['Content-Type']='application/json';headers['X-CSRF-TOKEN']=app.dataset.csrf;}const res=await fetch('/api'+path,{method,headers,credentials:'same-origin',...(body!==undefined?{body:JSON.stringify(body)}:{})});if(res.status===401){location.assign('/Login');throw new Error('Vui lòng đăng nhập.');}if(!res.ok){let msg;try{const j=await res.json();msg=j.error||j.title;}catch{}throw new Error(msg||({403:'Không có quyền thực hiện.',404:'Không tìm thấy dữ liệu hoặc không có quyền.',409:'Dữ liệu bị xung đột. Tải lại.',429:'Thao tác quá nhanh. Thử lại sau.'}[res.status]||`Lỗi ${res.status}`));}if(responseType==='blob')return await res.blob();const s=await res.text();return s?JSON.parse(s):null;}
function panel(title,...nodes){return el('section','panel',el('div','panel-title',el('h2','',title)),...nodes);}
function status(s,title=label(s)){const c=['Converted','Completed','Accepted','Done','Active'].includes(s)?'good':['Lost','Cancelled','Rejected','Blocked'].includes(s)?'bad':['OnHold','Sent','Pending','Appointment'].includes(s)?'warn':['Consulting','InProgress','Quoted'].includes(s)?'blue':'';return el('span','status '+c,title);}
function metric(t,v,sub='',cls=''){return el('div','metric '+cls,el('span','muted',t),el('strong','',v),el('span','muted',sub));}
function kv(entries){return el('div','kv',entries.map(([k,v])=>el('div','',el('span','muted',k),v instanceof Node?v:el('strong','',text(v)))));}
function table(cols,rows){return businessTable(cols,rows);}
function progress(v){const p=el('progress','progress');p.max=100;p.value=v;return p;}
function titleRow(title,subtitle,...actions){return el('div','detail-header',el('div','stack',el('h2','',title),el('p','muted',subtitle)),el('div','row',actions));}
const leadPilot = typeof createLeadPilot === 'function' ? createLeadPilot() : null;
function show(...nodes){if(!leadPilot?.ownsContent())content.replaceChildren(...nodes);}
function options(xs,withBlank=false){return [...(withBlank?[['','— Không chọn —']]:[]),...xs.map(x=>Array.isArray(x)?x:[x,label(x)])];}
function f(name,title,type='text',value='',opts={}){return {name,title,type,value,...opts};}
function select(name,title,xs,value='',blank=false,numeric=false){return f(name,title,'select',value,{options:options(xs,blank),numeric,required:!blank});}
let datetimeHintId=0;
function fieldNode(x){
    const l=el('label',x.wide?'wide':'',el('span','',x.title));
    let n;
    if(x.type==='select'){
        n=el('select','');
        n.setAttribute('aria-label',x.title);
        for(const [v,t] of x.options){const o=el('option','',t);o.value=String(v);n.append(o);}
        n.value=String(x.value??'');
    }else if(x.type==='textarea'){
        n=el('textarea','');
        n.value=x.value??'';
        n.maxLength=x.max||3000;
    }else{
        n=el('input','');
        n.type=x.type;
        n.value=x.type==='checkbox'?'true':x.value??'';
        if(x.type==='checkbox'){n.checked=!!x.value;l.classList.add('check');}
        if(x.type==='number'){n.min=x.min??0;n.step='1';n.max=x.max??1000000000000;}
        if(x.type==='password')n.autocomplete='new-password';
        if(x.type==='text')n.maxLength=x.max||500;
    }
    n.name=x.name;
    n.required=!!x.required;
    n.disabled=!!x.disabled;
    if(x.inputMode)n.inputMode=x.inputMode;
    if(x.autocomplete)n.autocomplete=x.autocomplete;
    if(x.placeholder)n.placeholder=x.placeholder;
    l.append(n);
    if(x.type==='datetime-local'){
        const hint=el('small','muted');
        hint.id='vn-datetime-hint-'+(++datetimeHintId);
        n.setAttribute('aria-describedby',hint.id);
        const showVietnamTime=()=>{
            const match=n.value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})/);
            hint.textContent=match?`Giờ Việt Nam: ${match[4]} · ${match[3]}/${match[2]}/${match[1]}`:'Giờ Việt Nam · ngày/tháng/năm · giờ 24h';
        };
        n.addEventListener('input',showVietnamTime);
        n.addEventListener('change',showVietnamTime);
        showVietnamTime();
        l.append(hint);
    }
    return [l,n];
}
function formFieldError(field,input){
    const v=input.validity;
    const title=field.title;
    if(v.valueMissing)return `Vui lòng ${input.tagName==='SELECT'?'chọn':'nhập'}: ${title}.`;
    if(v.typeMismatch&&input.type==='email')return 'Vui lòng nhập địa chỉ email hợp lệ.';
    if(v.badInput)return `Giá trị không hợp lệ: ${title}.`;
    if(v.rangeUnderflow)return `${title} phải từ ${input.min} trở lên.`;
    if(v.rangeOverflow)return `${title} không được vượt quá ${input.max}.`;
    if(v.stepMismatch&&input.type==='number')return `${title} phải là số nguyên phù hợp.`;
    if(v.tooLong)return `${title} không được vượt quá ${input.maxLength} ký tự.`;
    return `Vui lòng kiểm tra: ${title}.`;
}
const formDismissers=new WeakMap();
const formRoutes=new WeakMap();
async function dismissBusinessModal(){
    const form=$('#modal-body form');
    const dismiss=formDismissers.get(form);
    if(dismiss&&!await dismiss())return false;
    if(modal.open&&$('#modal-body form')===form)modal.close();
    return true;
}
function formDialog(title,fields,onSubmit,tip='',opts={}) {
    $('#modal-title').textContent=title;
    const error=el('div','error');
    error.setAttribute('role','alert');
    const form=el('form','');
    const entries=fields.map(x=>[x,...fieldNode(x)]);
    form.noValidate=true;
    let invalidInput=null;
    error.id='business-form-error';
    function clearFieldError(){
        if(!invalidInput)return;
        invalidInput.removeAttribute('aria-invalid');
        invalidInput.removeAttribute('aria-errormessage');
        invalidInput=null;
        error.textContent='';
    }
    form.addEventListener('input',ev=>{if(ev.target===invalidInput)clearFieldError();});
    form.addEventListener('change',ev=>{if(ev.target===invalidInput)clearFieldError();});
    function values() {
        const result={};
        for(const [x,,n] of entries) {
            let v=n.value;
            if(x.type==='checkbox')v=n.checked;
            else if(x.numeric||x.type==='number')v=v===''?null:Number(v);
            else if(x.type==='datetime-local')v=v?new Date(v+':00+07:00').toISOString():null;
            result[x.name]=v;
        }
        return result;
    }
    const save=el('button','primary',opts.submitLabel??'Lưu');
    save.type='submit';
    const inputSnapshot=()=>JSON.stringify(entries.map(([x,,n])=>x.type==='checkbox'?n.checked:n.value));
    let initial=inputSnapshot();
    queueMicrotask(()=>{if(form.isConnected)initial=inputSnapshot();});
    formRoutes.set(form,location.href);
    formDismissers.set(form,async()=>!save.disabled&&(!opts.warnUnsaved||inputSnapshot()===initial||
        await askBusinessConfirmation('Biểu mẫu có thay đổi chưa lưu. Anh/chị có muốn bỏ các thay đổi này không?',
            {title:'Bỏ thay đổi chưa lưu?',accept:'Bỏ thay đổi',cancel:'Tiếp tục chỉnh sửa'})));
    form.append(el('div','form-grid',entries.map(x=>x[1])),error,el('div','form-actions',
        ...(opts.actions??[]).map(([name,action])=>btn(name,async()=>{
            error.textContent='';
            try{await action(values(),form);}catch(e){error.textContent=e.message;}
        })),
        btn('Hủy',opts.cancel??dismissBusinessModal),save));
    $('#modal-body').replaceChildren(...(tip?[el('p','notice-box',tip)]:[]),form);
    form.addEventListener('submit',async ev=>{
        ev.preventDefault();
        if(save.disabled)return;
        clearFieldError();
        const node=[...form.elements].find(n=>n.willValidate&&!n.validity.valid);
        if(node){
            const field=entries.find(([, , control])=>control===node)?.[0]??
                {title:node.getAttribute('aria-label')||node.labels?.[0]?.querySelector('span')?.textContent||'Trường nhập liệu'};
            invalidInput=node;
            node.setAttribute('aria-invalid','true');
            node.setAttribute('aria-errormessage',error.id);
            error.textContent=formFieldError(field,node);
            node.focus();
            return;
        }
        save.disabled=true;
        error.textContent='';
        try{
            if(await onSubmit(values(),form)===false)return;
            if(form.isConnected)modal.close();
            if(!modal.open&&!opts.quiet)notice('Đã lưu thành công.');
        }catch(e){error.textContent=e.message;}
        finally{save.disabled=false;}
    });
    if(!modal.open)modal.showModal();
    return form;
}
async function refs(){[partnerCache,courseCache,templateCache]=await Promise.all([api('/partners'),api('/courses'),api('/templates')]);if(admin())ownerCache=(await api('/admin/users')).filter(x=>!x.disabled&&['Admin','Advisor','Coordinator'].includes(x.role));}
const ownerField=(id='',leadOnly=false)=>admin()?[select('ownerId','Người phụ trách',ownerCache.filter(x=>!leadOnly||x.role!=='Coordinator').map(x=>[x.id,x.displayName]),id,true)]:[];
const partnerField=(id='')=>select('partnerId','Đối tác',partnerCache.filter(x=>x.active||x.id===id).map(x=>[x.id,x.name]),id,true,true);
const courseField=(id='',service='',partner=null)=>select('courseId','Lớp học',courseCache.filter(x=>(x.active||x.id===id)&&(!service||x.service===service)&&(partner==null||x.partnerId===Number(partner))).map(x=>[x.id,`${x.name} · ${x.partner} (${x.enrolled}/${x.capacity})`]),id,true,true);
const serviceField=(v='A1')=>select('service','Hạng bằng / dịch vụ',meta.services.includes(v)?meta.services:[[v,v||'Chưa xác định'],...meta.services],v);
const menu=[['dashboard','Tổng quan','◫',['Admin','Advisor','Coordinator']],['leads','Lead','◎',['Admin','Advisor']],['contacts','Hồ sơ cá nhân','♙',['Admin','Advisor','Coordinator']],['students','Học viên','▣',['Admin','Advisor','Coordinator']],['tasks','Công việc','✓',['Admin','Advisor','Coordinator','Finance']],['courses','Lớp & lịch học','▦',['Admin','Advisor','Coordinator']],['partners','Đối tác','◇',['Admin','Advisor','Coordinator']],['templates','Mẫu lộ trình','⇢',['Admin','Advisor','Coordinator']],['finance','Tài chính','₫',['Admin','Finance']],['attribution','Đối soát CTV','≡',['Admin','Finance']],['calendar','Lịch & tích hợp','◷',['Admin','Advisor','Coordinator']],['import','Import / Export','⇅',['Admin']],['users','Tài khoản','⚙',['Admin']],['audit','Nhật ký','≡',['Admin']],['portal','Hồ sơ của tôi','▣',['Student','Partner']]];
function unifiedWorkspace() {
    const params = new URLSearchParams(location.search);
    return params.get('workspace') !== 'legacy' && params.get('ui') !== 'razor';
}
function unifiedMenuKey(key) {
    if (!unifiedWorkspace()) return key;
    if (key === 'contacts' && menu.some(item => item[0] === 'leads' && item[3].includes(me.role))) return 'leads';
    if (key === 'hoc-vien' && menu.some(item => item[0] === 'students' && item[3].includes(me.role))) return 'students';
    return key;
}
function setActiveNavigation(key) {
    key = unifiedMenuKey(key);
    const item = menu.find(entry => entry[0] === key);
    $('#page-title').textContent = unifiedWorkspace() && ['leads','contacts'].includes(key) ? 'Khách'
        : unifiedWorkspace() && ['students','hoc-vien'].includes(key) ? 'Học viên' : item?.[1] || 'Quản lý';
    for (const button of $('#navigation').querySelectorAll('button')) {
        const active = button.dataset.view === key;
        button.classList.toggle('active', active);
        if (active) {
            button.setAttribute('aria-current', 'page');
            const section=button.closest('details.nav-extra');
            if (section) section.open=true;
        }
        else button.removeAttribute('aria-current');
    }
    $('#sidebar').classList.remove('open');
    $('#menu-toggle').setAttribute('aria-expanded', 'false');
}
async function navigate(key, useLegacy = false) {
    if (leadPilot && !await leadPilot.leave()) return;
    const id = ++loadId;
    clearNotice();
    if (!useLegacy && leadPilot?.enabled(key)) return leadPilot.render(id, key);
    setActiveNavigation(key);
    pushRoute(key);
    show(el('div','panel muted','Đang tải…'));
    try { await screens[key](id); }
    catch(e) { if(id===loadId) show(panel('Không thể tải',el('p','error',e.message),btn('Thử lại',()=>navigate(key)))); }
}
const screens={};
function paginate(data,fn){return el('div','pagination',btn('Trước',()=>fn(data.page-1),''),el('span','muted',`Trang ${data.page} / ${Math.max(1,Math.ceil(data.total/data.size))} · ${data.total} hồ sơ`),btn('Sau',()=>fn(data.page+1),''));}
function pager(data,fn){const p=paginate(data,fn);p.firstElementChild.disabled=data.page<=1;p.lastElementChild.disabled=data.page*data.size>=data.total;return p;}
function searchBox(value,fn,placeholder='Tìm tên, số điện thoại...') {
    const input = el('input','');
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.value = value;
    const submit = el('button','','Tìm');
    submit.type = 'submit';
    const form = el('form','search-form',input,submit);
    form.addEventListener('submit',event=>{
        event.preventDefault();
        fn(input.value.trim());
    });
    return form;
}
function filterSelect(values,current,fn){const s=el('select','');for(const [v,t] of [['','Tất cả trạng thái'],...values.map(v=>[v,label(v)])]){const o=el('option','',t);o.value=v;s.append(o);}s.value=current;s.addEventListener('change',()=>fn(s.value));return s;}
function bars(items){const max=Math.max(1,...items.map(x=>x.count));return items.length?el('div','',items.map(x=>{const p=el('progress','');p.max=max;p.value=x.count;return el('div','bar-row',el('span','',label(x.name)),p,el('strong','',x.count));})):el('p','empty','Chưa có dữ liệu');}
let dashboardLeadPeriod='all';
screens.dashboard=async id=>{
    const [d,today]=await Promise.all([
        api('/dashboard?leadPeriod='+encodeURIComponent(dashboardLeadPeriod)),
        api('/activities?queue=today').then(rows=>({rows}),()=>({rows:[],failed:true}))
    ]);
    if(id!==loadId)return;
    const openLeads=(state='',from=null)=>{
        leadPage=1;leadQuery='';leadState=state;leadFilters=from?{from}:{};board=false;
        return navigate('leads');
    };
    const openStudents=()=>{
        studentQ='';studentPage=1;studentFilters={};studentState='Active';
        return navigate('students');
    };
    const openTasks=(queue='')=>{taskQueue=queue;return navigate('tasks');};
    const canOpenLeads=me.role!=='Coordinator';
    const leadMetric=(open,...args)=>canOpenLeads?dashboardLink(open,...args):metric(...args);
    const periods=[['all','Toàn bộ thời gian'],['month','Tháng này'],['week','Tuần này'],['today','Hôm nay']];
    const [periodField,periodInput]=fieldNode(select('leadPeriod','Kỳ thống kê trạng thái Lead',periods,d.leadPeriod));
    periodInput.addEventListener('change',()=>{dashboardLeadPeriod=periodInput.value;return navigate('dashboard');});
    show(
        el('div','metrics',
            leadMetric(()=>openLeads('',d.leadMonthFrom),'Lead tháng này',d.leads,'Lead tạo từ đầu tháng, mọi trạng thái','emphasis'),
            leadMetric(()=>openLeads('New'),'Lead mới toàn kỳ',d.newLeads,'Chỉ Lead đang ở trạng thái Lead mới'),
            leadMetric(()=>openLeads('Converted',d.leadMonthFrom),'Đã ghi danh từ Lead tháng',d.converted,`${d.conversion}% Lead tạo tháng này đã ghi danh`,'green'),
            dashboardLink(openStudents,'Học viên đang học',d.students,'Hồ sơ đang học, không tính chờ xử lý'),
            dashboardLink(()=>openTasks(),'Công việc chưa xong',d.tasks,`Công việc chưa hoàn thành · ${d.overdueTasks} quá hạn`,'warning')
        ),
        el('div','grid',panel('Nguồn Lead tháng này',bars(d.sources)),
            panel('Trạng thái Lead',periodField,el('p','muted small','Tính theo ngày tạo Lead và trạng thái hiện tại.'),bars(d.stages))),
        panel('Việc cần làm hôm nay',el('p','muted small','Công việc đang mở đến hạn hôm nay theo giờ Việt Nam.'),
            today.failed?el('p','notice-box','Không tải được công việc hôm nay.'):
                today.rows.length?el('ul','',today.rows.slice(0,5).map(x=>el('li','',x.title,' · ',date(x.dueAt)))):
                    el('p','empty','Không có công việc đến hạn hôm nay.'),
            btn('Mở công việc hôm nay',()=>openTasks('today'),'ghost')),
        panel('Cần chú ý',el('div','row',status(d.overdueSteps?'Blocked':'Done'),
            el('strong','',`${d.overdueSteps} bước lộ trình quá hạn`)),
            el('p','muted small','Thống kê dựa trên phạm vi dữ liệu mà tài khoản được quyền truy cập.'))
    );
};
let leadQuery='',leadState=unifiedWorkspace()?'Caring':'',leadPage=1,board=false,leadFilters={};
screens.leads=async id=>{const d=await api(`/leads?q=${encodeURIComponent(leadQuery)}&status=${encodeURIComponent(leadState)}&page=${leadPage}&size=${board?100:30}&${new URLSearchParams(leadFilters)}`);if(id!==loadId)return;const toolbar=el('div','toolbar',searchBox(leadQuery,q=>{leadQuery=q;leadPage=1;navigate('leads');}),filterSelect(meta.leadStates,leadState,s=>{leadState=s;leadPage=1;navigate('leads');}),btn(board?'Danh sách':'Kanban',()=>{board=!board;leadPage=1;navigate('leads');}),el('span','spacer'),btn('Nhập Lead nhanh',quickLeadForm),btn('+ Thêm Lead',()=>leadForm(),'primary'));let data;
if(board){data=el('div','kanban',meta.leadStates.filter(s=>!leadState||leadState===s).map(s=>{const rows=d.rows.filter(r=>r.status===s);const col=el('div','kanban-col',el('div','kanban-title',el('span','',label(s)),el('span','kanban-count',rows.length)));if(!['Converted'].includes(s)){col.addEventListener('dragover',e=>{e.preventDefault();col.classList.add('over');});col.addEventListener('dragleave',()=>col.classList.remove('over'));col.addEventListener('drop',async e=>{e.preventDefault();col.classList.remove('over');try{const lid=Number(e.dataTransfer.getData('text/plain'));const row=d.rows.find(r=>r.id===lid);if(!row||row.status==='Converted'||row.status===s)return;const x=await api('/leads/'+lid);if(s==='Lost'){await editLead({...x,status:'Lost'});return;}await api('/leads/'+lid,'PUT',{status:s,service:x.service,source:x.source,notes:x.notes,ownerId:x.ownerId,followUpAt:x.followUpAt,version:x.version});await navigate('leads');notice('Đã cập nhật trạng thái.');}catch(e){notice(e.message,true);}});}for(const r of rows){const card=el('div','lead-card',btn(r.name,()=>leadDetail(r.id)),el('span','muted small',r.service+' · '+r.source),el('span','small',r.phone),el('span','muted small',date(r.followUpAt)));card.draggable=r.status!=='Converted';card.addEventListener('dragstart',e=>e.dataTransfer.setData('text/plain',String(r.id)));col.append(card);}return col;}));}else data=leadDisplayTable(d.rows);show(panel('Khách hàng tiềm năng',toolbar,typeof leadViewTools==='function'?leadViewTools(d.rows):null,board?el('p','muted small','Kanban hiển thị tối đa 100 Lead trên trang hiện tại. Kéo thả để cập nhật, mở hồ sơ để ghi danh.'):null,data,pager(d,p=>{leadPage=p;navigate('leads');})));};
async function leadForm(contact=null,draft={}) {
    await refs();
    const base=contact?[f('contactId','Mã hồ sơ','number',contact.id,{disabled:true}),
        f('name','Khách hàng','text',contact.name,{disabled:true})]:[
        f('name','Họ tên','text',draft.name??'',{required:true}),
        f('phone','Số điện thoại','text',draft.phone??'',{required:true,inputMode:'tel'}),
        f('email','Email','email',draft.email??''),f('area','Khu vực','text',draft.area??''),
        ...identityFields(),...consentFields(draft),
        ...(admin()?[f('confirmSeparateContact','Xác nhận là người khác dùng chung số','checkbox',false)]:[])
    ];
    const form=formDialog(contact?'Tạo nhu cầu mới':'Thêm Lead',[
        ...base,serviceField(draft.service),select('source','Nguồn',['Website','Zalo','Facebook','TikTok','Hotline','Giới thiệu','Khác'],draft.source??'Website'),
        f('campaign','Chiến dịch / UTM','text',draft.campaign??''),f('referralSource','Nguồn giới thiệu / mã tham chiếu','text',draft.referralSource??''),
        f('followUpAt','Giờ hẹn đã đặt (giờ VN)','datetime-local',local(draft.followUpAt)),...ownerField(draft.ownerId??'',true),
        f('notes','Nội dung tư vấn','textarea',draft.notes??'',{wide:true})
    ],async (v,form)=>{
        if(!contact&&v.cccd&&await showIdentityMatch(form,v))return false;
        if(!contact&&!v.confirmSeparateContact&&await showPhoneMatches(form,v))return false;
        await api('/leads','POST',{...v,contactId:contact?.id??null});await navigate('leads');
    },'',{warnUnsaved:true,actions:contact?[]:[
        ['Kiểm tra số điện thoại',async (values,form)=>{await showPhoneMatches(form,values);}],
        ...(identityFields().length?[['Kiểm tra CCCD',async (values,form)=>{await showIdentityMatch(form,values);}]]:[])
    ]});
    if(!contact)bindConsentFields(form);
}
async function leadDetail(id){
    if (leadPilot && !await leadPilot.leave()) return;
    const token=++loadId;
    if (leadPilot?.enabled('leads')) {
        clearNotice();
        return leadPilot.render(token,'leads',id);
    }
    const x=await api('/leads/'+id);if(token!==loadId)return;setActiveNavigation('leads');pushRoute('leads',id);show(panel('Chi tiết Lead',titleRow(x.contact.name,`Lead #${id} · ${x.service}`,btn('Quay lại',()=>navigate('leads')),btn('Nhắc khách',()=>openNotices('Lead',id)),typeof openLeadCare==='function'?btn('Lịch sử & chăm sóc',()=>openLeadCare(id)):null,admin()?btn('Bàn giao CTV',()=>assignmentDialog('Lead',id,()=>leadDetail(id))):null,x.status!=='Converted'?btn('Chỉnh sửa',()=>editLead(x)):null,!['Converted','Lost'].includes(x.status)?btn('Ghi danh',()=>enrollForm(x),'primary'):null),kv([['Điện thoại',x.contact.phone],['Email',x.contact.email],['Khu vực',x.contact.area],['Trạng thái',status(x.status)],['CTV phụ trách',x.ownerName],['Nguồn',x.source],['Nguồn giới thiệu',x.referralSource],['Lý do mất',x.lostReason],['Hẹn lại',date(x.followUpAt)],...(x.nextLinkedFollowUpAt&&x.nextLinkedFollowUpAt!==x.followUpAt?[['Việc liên hệ gần nhất chưa xong',date(x.nextLinkedFollowUpAt)]]:[]),['Đồng ý chia sẻ',x.contact.consentAt?date(x.contact.consentAt):'Chưa ghi nhận']]),el('p','notice-box',text(x.notes)),admin()&&x.archiveBlock?el('div','notice-box',
        el('p','','Không thể xóa: '+x.archiveBlock.message),
        x.archiveBlock.code==='LeadEnrolled'?el('p','','Nếu cần dừng dịch vụ, mở hồ sơ ghi danh liên quan và xử lý ở đó.'):
        x.status==='Lost'?el('p','','Lead đã ở trạng thái Không tiếp tục.'):
        x.status!=='Converted'?btn('Mở trạng thái Không tiếp tục',()=>editLead(x,'Lost')):null):null),activitiesPanel(x.activities,!['Converted','Lost'].includes(x.status)?()=>taskForm({leadId:id},()=>leadDetail(id)):null));}
async function editLead(x, proposedStatus=x.status){await refs();formDialog('Cập nhật Lead',[select('status','Trạng thái',meta.leadStates.filter(s=>s!=='Converted'),proposedStatus),serviceField(x.service),f('source','Nguồn','text',x.source,{required:true}),f('followUpAt','Giờ hẹn đã đặt (giờ VN)','datetime-local',local(x.followUpAt)),f('referralSource','Nguồn giới thiệu / mã tham chiếu','text',x.referralSource),f('lostReason','Lý do mất Lead','text',x.lostReason,{max:500}),f('notes','Ghi chú','textarea',x.notes,{wide:true})],async v=>{
    if(v.status==='Lost'&&x.status!=='Lost'){
        if(!v.lostReason.trim())throw new Error('Vui lòng nhập lý do chuyển Lead sang Không tiếp tục.');
        const who=x.contact?.name||`Lead #${x.id}`;
        if(!await askBusinessConfirmation(`Chuyển ${who} sang Không tiếp tục? Hệ thống sẽ bỏ giờ hẹn lại và Lead này không thể ghi danh ở trạng thái đó.`))return false;
    }
    await api('/leads/'+x.id,'PUT',{...v,version:x.version});await leadDetail(x.id);
},'',{warnUnsaved:true});}
let contactQ='',contactPage=1;screens.contacts=async id=>{const d=await api(`/contacts?q=${encodeURIComponent(contactQ)}&page=${contactPage}`);if(id!==loadId)return;show(panel('Hồ sơ cá nhân',admin()?btn('+ Thêm hồ sơ cá nhân',()=>directContact(),'primary'):null,searchBox(contactQ,q=>{contactQ=q;contactPage=1;navigate('contacts');}),table([['Mã',r=>r.id],['Họ tên',r=>btn(r.name,()=>contactOverview(r.id),'ghost')],['Số điện thoại',r=>r.phone],['Email',r=>r.email],['Khu vực',r=>r.area],['Đồng ý',r=>r.consentAt?date(r.consentAt):'Chưa'],['Thao tác',r=>el('div','row',me.role!=='Coordinator'?btn('Nhu cầu mới',()=>leadForm(r)):null,btn('Ghi danh',()=>directEnrollment(r)),me.role!=='Coordinator' && typeof contactTimeline==='function'?btn('Lịch sử',()=>contactTimeline(r)):null,admin()?btn('Sửa',()=>contactEdit(r)):null)]],d.rows),pager(d,p=>{contactPage=p;navigate('contacts');})));};
async function contactEdit(row) {
    const x=await api('/contacts/'+row.id);
    const form=formDialog('Cập nhật hồ sơ',[
        f('name','Họ tên','text',x.name,{required:true}),f('phone','Điện thoại','text',x.phone,{inputMode:'tel',required:!!x.phone}),
        f('email','Email','email',x.email),f('area','Khu vực','text',x.area),...identityFields(),...consentFields(x)
    ],async v=>{await api('/contacts/'+x.id,'PUT',v);await navigate('contacts');},
    'Bỏ xác nhận đồng ý sẽ thu hồi quyền xem hồ sơ của đối tác.');
    bindConsentFields(form);
}
async function enrollForm(lead=null,contact=null,draft={}) {
    await refs();
    const prices=await api('/pricing/quotes');
    const ts=templateCache.filter(t=>t.active&&(!lead||t.service===lead.service));
    if(!ts.length)throw new Error('Chưa có mẫu lộ trình phù hợp. Quản trị có thể tạo trong Mẫu lộ trình.');
    const template=ts.find(t=>t.id===draft.templateId)??ts[0];
    const operationId=crypto.randomUUID();
    const reopen=values=>enrollForm(lead,contact,values);
    const actions=[];
    if(admin())actions.push(['+ Đối tác mới',values=>partnerForm(undefined,{
        afterSave:id=>reopen({...values,partnerId:id,courseId:null}),cancel:()=>reopen(values)
    })]);
    if(coord())actions.push(['+ Lớp mới',values=>courseForm({
        service:ts.find(t=>t.id===values.templateId)?.service??template.service,partnerId:values.partnerId,active:true,capacity:20
    },{
        fixedService:true,afterSave:(id,course)=>reopen({...values,partnerId:course.partnerId,courseId:id}),cancel:()=>reopen(values)
    })]);
    const form=formDialog('Ghi danh học viên',[
        select('templateId','Mẫu lộ trình',ts.map(t=>[t.id,`${t.service} · ${t.name} v${t.version}`]),template.id,false,true),
        partnerField(draft.partnerId),{...courseField(draft.courseId,template.service,draft.partnerId),title:'Lớp dự kiến'},
        ...(lead?[]:ownerField(draft.ownerId)),...serviceAddonFields(draft),
        ...(admin()?[f('manualQuote','Nhập giá thỏa thuận khác','checkbox',!!draft.manualQuote),
            f('tuitionAgreed','Học phí thỏa thuận (VND)','number',draft.tuitionAgreed??'',{required:true}),
            f('referralAgreed','Phí giới thiệu (VND)','number',draft.referralAgreed??0)]:[])
    ],async v=>{
        const tariff=priceFor(v.templateId);
        const useGeneral=!!tariff&&!v.manualQuote;
        if(!tariff&&!admin())throw new Error('Dịch vụ chưa có bảng giá chung. Nhờ Admin/Finance cấu hình giá trước; hoặc dùng ghi danh trực tiếp để lưu hồ sơ chờ xác nhận.');
        const r=await api('/enrollments','POST',{...v,operationId,addons:addonSelection(v),leadId:lead?.id??null,contactId:contact?.id??null,
            useGeneralPrice:useGeneral,expectedGeneralQuote:useGeneral?tariff.defaultQuote:null,
            tuitionAgreed:useGeneral?0:v.tuitionAgreed??0,referralAgreed:v.referralAgreed??0});
        await studentDetail(r.id);
    },'Ghi danh ở trạng thái Chờ xử lý. Lớp dự kiến chưa giữ chỗ; chỉ xếp lớp khi đủ giấy tờ bắt buộc. '+
        'Có thể nhờ Quản trị bổ sung email và khu vực trong hồ sơ cá nhân. Chỉ bàn giao đối tác khi có căn cứ chia sẻ dữ liệu. '+
        'Nếu đã thu cọc học phí, Admin/Tài chính ghi khoản thu trong Tài chính → + Giao dịch sau khi lưu hồ sơ.',{actions,warnUnsaved:true});
    const priceFor=id=>prices.find(p=>p.service===ts.find(t=>t.id===Number(id))?.service);
    const priceNotice=el('p','notice-box wide');
    form.querySelector('.form-grid').append(priceNotice);
    const showPrice=()=>{
        showAddonSelection(form,allowsServiceAddons(ts.find(t=>t.id===Number(form.elements.templateId.value))?.service));
        const tariff=priceFor(form.elements.templateId.value);
        const manual=form.elements.manualQuote;
        if(manual){
            manual.closest('label').hidden=!tariff;
            manual.disabled=!tariff;
            const price=form.elements.tuitionAgreed;
            price.readOnly=!!tariff&&!manual.checked;
            if(price.readOnly)price.value=tariff.defaultQuote;
        }
        priceNotice.textContent=tariff?'Giá chung: '+money(tariff.defaultQuote)+(manual?.checked?' · Đang nhập giá thỏa thuận khác.':' · Áp dụng khi ghi danh.') :
            'Dịch vụ chưa có giá chung.'+(admin()?' Nhập giá chốt hoặc thiết lập bảng giá trước.':'');
    };
    const sync=()=>{
        const current=Number(form.elements.courseId.value)||null;
        const service=ts.find(t=>t.id===Number(form.elements.templateId.value))?.service;
        const partner=Number(form.elements.partnerId.value)||null;
        const [,options]=fieldNode(courseField(current,service,partner??0));
        const selected=options.value;
        form.elements.courseId.replaceChildren(...options.options);
        form.elements.courseId.value=selected;
        form.elements.courseId.disabled=partner==null;
    };
    form.elements.partnerId.addEventListener('change',sync);
    form.elements.templateId.addEventListener('change',()=>{
        if(admin()){form.elements.manualQuote.checked=false;form.elements.tuitionAgreed.value='';}
        sync();showPrice();
    });
    form.elements.manualQuote?.addEventListener('change',showPrice);
    sync();showPrice();
}
let studentQ='',studentState='',studentPage=1,studentFilters={};screens.students=async id=>{const d=await api(`/enrollments?q=${encodeURIComponent(studentQ)}&status=${encodeURIComponent(studentState)}&page=${studentPage}&${queryArgs(studentFilters)}`);if(id!==loadId)return;show(panel('Danh sách học viên',el('div','toolbar',searchBox(studentQ,q=>{studentQ=q;studentPage=1;navigate('students');}),filterSelect(meta.enrollmentStates,studentState,s=>{studentState=s;studentPage=1;navigate('students');}),btn('Lọc toàn bộ hồ sơ',studentFiltersForm),btn('Ghi danh từ hồ sơ',()=>navigate('contacts')),btn('+ Thêm học viên',()=>directContact(true),'primary')),table([['Học viên',r=>btn(r.name,()=>studentDetail(r.id),'ghost')],['Điện thoại',r=>r.phone],['Dịch vụ / hạng bằng',r=>r.serviceLabel??r.service],['Đối tác',r=>r.partner],['Lớp',r=>r.course],['Trạng thái',r=>status(r.status)],['Tiến độ',r=>`${r.done}/${r.steps}`],['Thiếu giấy tờ',r=>r.missingDocuments]],d.rows),pager(d,p=>{studentPage=p;navigate('students');})));};
function stepList(steps,edit){return el('div','',steps.map(s=>el('div','step',el('div','step-no '+(['Done','Skipped'].includes(s.status)?'done':''),s.position),el('div','',el('strong','',s.title),el('small','',`Dự kiến: ${date(s.dueAt)} · Hoàn thành: ${date(s.completedAt)}`),s.notes?el('small','',s.notes):null),el('div','row',status(s.status),edit?btn('Cập nhật',()=>edit(s)):null))));}
function documentsPanel(d,add,toggle,standard){
    const required=d.filter(x=>x.required), done=required.filter(x=>x.complete).length;
    const percent=required.length?Math.round(100*done/required.length):0;
    return panel('Checklist hồ sơ',el('div','row',add?btn('+ Thêm mục',add):null,standard&&!required.length?btn('Tạo checklist chuẩn',standard):null),
        required.length?el('div','stack',el('strong','',percent+'% giấy tờ bắt buộc ('+done+'/'+required.length+')'),progress(percent)):null,
        table([['Giấy tờ',r=>r.title],['Yêu cầu',r=>r.required?'Bắt buộc':'Bổ sung'],
            ['Trạng thái',r=>status(r.complete?'Done':'Pending')],
            ['Thao tác',r=>toggle?btn(r.complete?'Bỏ xác nhận':'Xác nhận',()=>toggle(r)):null]],d));
}
function serviceHistoryPanel(rows, currentId=null, contact=null) {
    return panel('Lịch sử dịch vụ',
        contact && (admin() || ['Advisor','Coordinator'].includes(me.role))
            ? btn('+ Thêm dịch vụ',()=>enrollForm(null,contact),'primary') : null,
        table([
        ['Hồ sơ', r => r.enrollmentId===currentId?'#'+r.enrollmentId+' (đang xem)':
            admin() || ['Advisor','Coordinator'].includes(me.role) ? btn('#'+r.enrollmentId,()=>studentDetail(r.enrollmentId),'ghost') :
            finance() ? btn('#'+r.enrollmentId,()=>financeDetail(r.enrollmentId),'ghost') : '#'+r.enrollmentId],
        ['Dịch vụ', r => r.serviceLabel+(r.isAddon?' (kèm theo)':'')], ['Trạng thái hồ sơ', r => status(r.status)], ['Ngày ghi danh', r => date(r.createdAt)]
    ], rows));
}
async function studentDetail(id){const token=++loadId;const x=await api('/enrollments/'+id);const training=await trainingRecord(x);if(token!==loadId)return;setActiveNavigation('students');pushRoute('students',id);const open=['Pending','Active'].includes(x.status);show(panel('Hồ sơ ghi danh',titleRow(x.contact.name,`HV-${String(id).padStart(6,'0')} · ${x.serviceLabel??x.service}`,btn('Danh sách',()=>navigate('students')),btn('Nhắc khách',()=>openNotices('Enrollment',id)),open?btn('Bảo lưu',()=>leaveForm(x)):null,admin()?btn('Bàn giao CTV',()=>assignmentDialog('Enrollment',id,()=>studentDetail(id))):null,open||admin()?btn('Chỉnh sửa',()=>studentEdit(x),'primary'):null,finance()?btn('Tài chính',()=>financeDetail(id)):null),kv([['Điện thoại',x.contact.phone],['Dịch vụ / hạng bằng',x.serviceLabel??x.service],['Trạng thái',status(x.status)],['CTV phụ trách',x.ownerName],['Đối tác',x.partner],['Lớp',x.course],['Lớp dự kiến',x.requestedCourseId?'#'+x.requestedCourseId:'—'],['Bảo lưu đến',dayDisplay(x.leaveUntil)],['Bàn giao',status(x.handoverStatus)],['Ngày ghi danh',date(x.createdAt)],['Mẫu quy trình',`${x.template} v${x.templateVersion}`],['Bàn giao lúc',date(x.handoverAt)]]),x.handoverEvidence?el('p','notice-box',x.handoverEvidence):null,admin()&&x.archiveBlock?el('div','notice-box',
    el('p','','Không thể xóa: '+x.archiveBlock.message),
    x.status==='Cancelled'?el('p','','Hồ sơ đã hủy; hệ thống vẫn giữ lịch sử.'):
    btn('Mở chỉnh sửa trạng thái để hủy',()=>studentEdit(x)),
    x.archiveBlock.code==='EnrollmentLedger'&&finance()?btn('Mở Tài chính để đối soát',()=>financeDetail(id)):null):null),x.serviceHistory?.length?serviceHistoryPanel(x.serviceHistory,id,x.contact):null,panel('Lộ trình học viên',el('div','row between',el('strong','',`${x.progress}% công đoạn đã xử lý`),el('span','muted small','Hoàn thành hoặc bỏ qua')),progress(x.progress),stepList(x.steps,open?s=>stepEdit(x,s):null)),documentsPanel(x.documents,open?()=>formDialog('Thêm mục hồ sơ',[f('title','Tên mục','text','',{required:true}),f('complete','Đã đầy đủ','checkbox',false)],async v=>{await api(`/enrollments/${id}/documents`,'POST',v);await studentDetail(id);}):null,open?async d=>{await api(`/enrollments/${id}/documents/${d.id}`,'PUT',{title:d.title,complete:!d.complete});await studentDetail(id);}:null,open?async()=>{await api('/enrollments/'+id+'/documents/standard','POST');await studentDetail(id);}:null),...training,activitiesPanel(x.activities,open?()=>taskForm({enrollmentId:id},()=>studentDetail(id)):null));}
async function studentEdit(x){await refs();formDialog('Cập nhật hồ sơ',[partnerField(x.partnerId),courseField(x.courseId??x.requestedCourseId,x.service),select('status','Trạng thái',meta.enrollmentStates,x.status),select('handoverStatus','Bàn giao',meta.handoverStates,x.handoverStatus),f('handoverEvidence','Căn cứ bàn giao / ghi nhận đối tác','textarea',x.handoverEvidence,{wide:true})],async v=>{await api('/enrollments/'+x.id,'PUT',{...v,version:x.version});await studentDetail(x.id);},'Bàn giao yêu cầu căn cứ đồng ý còn hiệu lực trong hồ sơ cá nhân. Đổi đối tác phải đặt lại chưa bàn giao; giao dịch đã phát sinh sẽ khóa đổi đối tác.');}
function stepEdit(x,s){formDialog(s.title,[select('status','Trạng thái',meta.stepStates,s.status),f('dueAt','Dự kiến (giờ VN)','datetime-local',local(s.dueAt)),f('notes','Ghi chú nội bộ','textarea',s.notes,{wide:true})],async v=>{await api(`/enrollments/${x.id}/steps/${s.id}`,'PUT',{...v,version:s.version});await studentDetail(x.id);});}

const workLabels = {
    Open:'Đang mở', Waiting:'Đang chờ', Overdue:'Quá hạn', Closing:'Cần chốt',
    Unassigned:'Cần phân công', Met:'Đã gặp', NoShow:'Khách không đến',
    Rescheduled:'Dời lịch', Appointment:'Cuộc hẹn đã đặt', Call:'Gọi đặt lịch',
    Document:'Xác minh checklist', Enrolled:'Ghi danh', Reschedule:'Dời hạn / lịch',
    Assign:'Giao việc', Transfer:'Bàn giao', Complete:'Chốt kết quả', Cancel:'Hủy',
    Wait:'Đưa vào chờ', Resume:'Tiếp tục', ConversionTransfer:'Chuyển khi ghi danh',
    ConversionCancel:'Đóng khi ghi danh', EnrollmentCancelled:'Hủy theo hồ sơ'
};
const workLabel = value => workLabels[value] || label(value);
const workChoices = values => values.map(value => [value,workLabel(value)]);
let taskQueue = '', attributionPage = 1, attributionFilters = {};

async function taskForm(ref = {}, reload = () => navigate('tasks')) {
    const kinds = me.role === 'Finance' ? ['Finance'] :
        ['FollowUp','Call','Appointment','Document','Training','Exam','Other',...(admin()?['Finance']:[])];
    const staffUsers = admin() ? (await api('/admin/users')).filter(u =>
        !u.disabled && ['Admin','Advisor','Coordinator','Finance'].includes(u.role)) : [];
    formDialog('Ghi nhận công việc',[
        f('title','Nội dung','text','',{required:true,wide:true}),
        select('kind','Loại',workChoices(kinds),kinds[0]),
        f('dueAt','Hạn hoặc giờ hẹn (giờ VN)','datetime-local'),
        ...(!ref.leadId&&!ref.enrollmentId?[select('recordScope','Gắn hồ sơ',[...(me.role==='Finance'?[]:[['Lead','Lead']]),['Enrollment','Học viên']],'',true),f('recordId','Mã hồ sơ','number','',{min:1})]:[]),
        ...(admin()?[select('ownerId','Người xử lý',staffUsers.map(u=>[u.id,u.displayName]),'',true)]:[]),
        f('notes','Ghi chú','textarea','',{wide:true})
    ],async values=>{
        const {recordScope,recordId,...fields}=values;
        if(!!recordScope!==!!recordId)throw new Error('Chọn loại hồ sơ và nhập mã hồ sơ.');
        await api('/activities','POST',{...fields,...ref,...(recordScope==='Lead'?{leadId:recordId}:recordScope==='Enrollment'?{enrollmentId:recordId}:{})});
        await reload();
    },'Để trống người xử lý để dùng CTV của hồ sơ. Việc chưa có người phù hợp vào hàng Cần phân công.');
}

function workActions(item, reload) {
    const actions = [btn('Lịch sử',()=>workHistory(item))];
    if (item.done) return actions;
    if (admin()) actions.unshift(btn('Giao việc',()=>workAction(item,'Assign',reload)));
    if (item.state === 'Waiting') actions.unshift(btn('Tiếp tục',()=>workAction(item,'Resume',reload)));
    if (item.kind === 'Appointment') actions.unshift(btn('Chốt kết quả',()=>workAction(item,'Complete',reload),'primary'));
    else actions.unshift(btn('Hoàn thành',()=>workAction(item,'Complete',reload),'primary'));
    actions.push(btn(item.kind === 'Appointment'?'Dời lịch':'Dời hạn',()=>workAction(item,'Reschedule',reload)));
    if (item.kind !== 'Appointment' && item.state !== 'Waiting')
        actions.push(btn('Đang chờ',()=>workAction(item,'Wait',reload)));
    if (item.kind !== 'Appointment') actions.push(btn('Hủy việc',()=>workAction(item,'Cancel',reload)));
    return actions;
}

async function workAction(item, action, reload) {
    const fields = [];
    const appointment = item.kind === 'Appointment';
    const title = action === 'Reschedule' && appointment ? 'Dời lịch' : workLabel(action);
    if (action === 'Assign') {
        const roles = item.kind === 'Finance' ? ['Finance'] :
            ['Admin','Advisor',...(['Document','Training','Exam'].includes(item.kind)?['Coordinator']:[])];
        const users = (await api('/admin/users')).filter(u=>!u.disabled&&roles.includes(u.role));
        fields.push(select('ownerId','Người xử lý',users.map(u=>[u.id,u.displayName]),item.ownerId||'',true));
    }
    if (action === 'Reschedule')
        fields.push(f('dueAt',appointment?'Giờ hẹn mới (giờ VN)':'Hạn mới (giờ VN)','datetime-local','',{required:true}));
    if (action === 'Wait')
        fields.push(f('reviewAt','Ngày rà soát (giờ VN)','datetime-local','',{required:true}));
    if (action === 'Complete') {
        if (appointment) fields.push(
            select('outcome','Kết quả',workChoices(['Met','NoShow','Cancelled']),'',true),
            f('actualAt','Giờ thực tế (giờ VN)','datetime-local'),
        );
        if (admin() && item.ownerId && item.ownerId !== me.id)
            fields.push(select('performerId','Người thực hiện',[[me.id,me.displayName],[item.ownerId,item.ownerName||'Người được giao']],item.ownerId));
    }
    const reasonRequired = ['Reschedule','Wait','Assign','Cancel'].includes(action);
    fields.push(f('reason','Lý do','textarea','',{required:reasonRequired,wide:true,max:500}));
    if (action === 'Complete' || appointment && action === 'Reschedule')
        fields.push(f('nextStep','Bước tiếp theo','textarea','',{wide:true,max:500,required:appointment && action === 'Complete'}));
    formDialog(title,fields,async values=>{
        if (action === 'Complete' && appointment && !values.outcome) throw new Error('Chọn kết quả cuộc hẹn.');
        if (action === 'Complete' && appointment && values.outcome !== 'Cancelled' && !values.actualAt)
            values.actualAt = new Date().toISOString();
        await api('/activities/'+item.id+'/action','POST',{...values,action,version:item.version});
        await reload();
    },action === 'Complete' && appointment ? 'Để trống giờ thực tế nếu bạn xác nhận sự kiện vừa diễn ra.' : '');
}

async function workHistory(item) {
    const changes = await api('/activities/'+item.id+'/history');
    $('#modal-title').textContent = 'Lịch sử công việc';
    $('#modal-body').replaceChildren(
        kv([['Nội dung',item.title],['Người đang xử lý',item.ownerName],['Kết quả',workLabel(item.outcome)],
            ['Giờ thực tế',date(item.actualAt)],['Thời điểm nhập',date(item.completedAt)],
            ['Người tạo',item.createdByName||item.createdBy],['Người thực hiện',item.performerName||item.performedBy],
            ['Người chốt',item.closerName||item.closedBy],['Lịch trước',item.previousActivityId?'#'+item.previousActivityId:''],
            ['Bước tiếp theo',item.nextStep]]),
        table([['Thao tác',r=>workLabel(r.action)],['Lúc',r=>date(r.at)],['Hạn trước',r=>date(r.previousDueAt)],
            ['Hạn sau',r=>date(r.dueAt)],['Lý do',r=>r.reason]],changes),
        el('div','form-actions',btn('Đóng',()=>modal.close())));
    if (!modal.open) modal.showModal();
}

function workCard(item, reload) {
    const state = item.outcome || (item.needsAssignment?'Unassigned':item.requiresOutcome?'Closing':item.overdue?'Overdue':item.state);
    const record = item.canOpenLead ? btn('Lead #'+item.leadId,()=>leadDetail(item.leadId),'ghost') :
        item.canOpenEnrollment ? btn('Hồ sơ #'+item.enrollmentId,
            ()=>me.role==='Finance'?financeDetail(item.enrollmentId):studentDetail(item.enrollmentId),'ghost') : null;
    return el('article','work-card',
        el('div','row between',el('h3','',item.title),el('span','work-state',workLabel(state))),
        el('p','muted small',workLabel(item.kind)+' · '+(item.ownerName||'Chưa phân công')),
        kv([['Hạn hiện hành',date(item.dueAt)],['Hạn gốc',date(item.originalDueAt)],
            ...(item.reviewAt?[['Rà soát lúc',date(item.reviewAt)]]:[])]),
        item.notes?el('p','text-wrap',item.notes):null,item.reason?el('p','muted text-wrap',item.reason):null,
        admin()&&item.archiveBlock?el('p','notice-box','Không thể xóa: '+item.archiveBlock.message+' '+
            (item.done?'Mở Lịch sử để đối chiếu.':item.kind==='Appointment'?'Dùng Chốt kết quả nếu buổi hẹn không tiếp tục.':'Dùng Hủy việc nếu không còn cần xử lý.')):null,
        el('div','row work-actions',record,...workActions(item,reload)));
}

function activitiesPanel(rows, add) {
    return panel('Lịch sử tư vấn & công việc',el('div','row',
        add?btn('+ Ghi nhận / nhắc việc',add):null,
        btn('Mở hàng công việc',()=>{taskQueue='';return navigate('tasks');},'ghost')),
        table([['Nội dung',r=>r.title],['Loại',r=>workLabel(r.kind)],['Hạn',r=>date(r.dueAt)],
            ['Trạng thái',r=>workLabel(r.outcome||r.state||(r.done?'Done':'Open'))]],rows));
}

screens.tasks = async id => {
    const [rows, records] = await Promise.all([
        api('/activities?queue='+encodeURIComponent(taskQueue)),
        admin()&&taskQueue==='unassigned'?api('/assignments/unassigned'):[]
    ]);
    if (id!==loadId) return;
    const queues=[['','Tất cả'],['today','Hôm nay'],['overdue','Quá hạn'],['closing','Cần chốt'],
        ['waiting','Đang chờ'],...(admin()?[['unassigned','Cần phân công']]:[])];
    const filters = queues.map(([value,title])=>{
        const button = btn(title,()=>{taskQueue=value;return navigate('tasks');},taskQueue===value?'primary':'');
        button.setAttribute('aria-pressed',String(taskQueue===value));
        return button;
    });
    show(panel('Công việc & lịch sử',el('div','row work-actions',...filters,btn('+ Tạo công việc',()=>taskForm())),
        records.length?el('div','stack',el('h3','','Hồ sơ cần đổi CTV'),
            table([['Hồ sơ',r=>r.name],['Loại',r=>r.scope==='Lead'?'Lead':'Ghi danh'],
                ['Thao tác',r=>btn('Bàn giao CTV',()=>assignmentDialog(r.scope,r.id,()=>navigate('tasks')))]],records)):null,
        rows.length?el('div','work-grid',rows.map(r=>workCard(r,()=>navigate('tasks')))):
            el('div','empty','Chưa có công việc trong hàng này.')));
};

async function assignmentDialog(scope,id,reload) {
    const [preview,users] = await Promise.all([api('/assignments/'+scope+'/'+id),api('/admin/users')]);
    const roles = scope==='Lead'?['Admin','Advisor']:['Admin','Advisor','Coordinator'];
    const picks = users.filter(u=>!u.disabled&&u.id!==preview.ownerId&&roles.includes(u.role));
    formDialog('Bàn giao CTV',[
        select('ownerId','CTV mới',picks.map(u=>[u.id,u.displayName]),''),
        f('reason','Lý do bàn giao','textarea','',{required:true,wide:true,max:500})
    ],async values=>{
        await api('/assignments/'+scope+'/'+id,'POST',{...values,version:preview.version,
            items:preview.items.map(({id,version})=>({id,version}))});
        await reload();
    },'CTV hiện tại: '+(preview.ownerName||'Chưa phân công')+'. Lưu để xác nhận bàn giao các việc trong danh sách.');
    $('#modal-body').prepend(el('div','stack assignment-preview',
        el('h3','','Việc sẽ bàn giao'),
        table([['Việc',r=>r.title],['Loại',r=>workLabel(r.kind)],['Hạn',r=>date(r.dueAt)]],preview.items),
        preview.retained.length?el('h3','','Việc giữ người xử lý'):null,
        preview.retained.length?table([['Việc',r=>r.title],['Người xử lý',r=>r.ownerName]],preview.retained):null,
        el('details','',el('summary','','Lịch sử giao CTV'),
            table([['Hiệu lực',r=>date(r.at)],['CTV trước',r=>r.previousName],['CTV sau',r=>r.ownerName],
                ['Lý do',r=>r.legacyBaseline?'Mốc áp dụng. Cần xác minh lịch sử trước đó.':r.reason]],preview.history))));
}

screens.attribution = async id => {
    const {from,to,...filters}=attributionFilters;
    const dateStart=value=>value?new Date(value+'T00:00:00+07:00'):null;
    const dayEnd=dateStart(to);
    const report = await api('/reports/attribution?'+queryArgs({
        ...filters,page:attributionPage,from:dateStart(from)?.toISOString(),
        to:dayEnd?new Date(dayEnd.getTime()+86400000).toISOString():null
    }));
    if (id!==loadId) return;
    const filter=async()=>{
        const prices=await api('/pricing');
        formDialog('Lọc đối soát CTV',[
            f('from','Từ ngày','date',from),f('to','Đến ngày','date',to),
            select('creditedTo','CTV',prices.advisors.map(x=>[x.id,x.displayName]),attributionFilters.creditedTo,true),
            select('sort','Sắp xếp toàn bộ kết quả',[['newest','Mới nhất'],['oldest','Cũ nhất']],attributionFilters.sort??'newest')
        ],async values=>{
            if(values.from&&values.to&&values.from>values.to)throw new Error('Khoảng ngày không hợp lệ.');
            attributionFilters=values;attributionPage=1;await navigate('attribution');
        },'',{submitLabel:'Áp dụng',quiet:true});
    };
    show(panel('Đối soát CTV',btn('Lọc theo ngày và CTV',filter),
        el('p','notice-box','Quy công dựa trên lịch sử phụ trách tại thời điểm sự kiện. Sổ thu và hoàn dùng để đối chiếu hồ sơ.'),
        table([['Sự kiện',r=>workLabel(r.attribution.kind)+' · '+date(r.attribution.occurredAt)],
            ['Hồ sơ',r=>r.relatedEnrollmentId?btn('Hồ sơ #'+r.relatedEnrollmentId,()=>financeDetail(r.relatedEnrollmentId),'ghost'):
                r.attribution.leadId&&admin()?btn('Lead #'+r.attribution.leadId,()=>leadDetail(r.attribution.leadId),'ghost'):'—'],
            ['Nguồn / giới thiệu',r=>[r.attribution.source,r.attribution.referralSource].filter(Boolean).join(' · ')],
            ['Phân công',r=>r.assignment?el('details','',el('summary','','#'+r.assignment.id+' · '+text(r.ownerName)),el('p','small',date(r.assignment.at)+' · '+r.assignment.reason)):'Cần xác minh'],
            ['Thực hiện / chốt',r=>text(r.performerName)+' / '+text(r.confirmerName)],
            ['Quy công',r=>r.creditedName||'Cần xác minh'],
            ['Sổ thu / hoàn',r=>el('ul','ledger-list',r.ledger.map(p=>
                el('li','', '#'+p.id+' · '+label(p.kind)+' · '+money(p.amount)+' · '+text(p.reference))))]],report.rows),
        pager(report,p=>{attributionPage=p;navigate('attribution');})));
};

screens.partners=async id=>{
    const rows=await api('/partners');
    if(id!==loadId)return;
    const canManage=admin();
    const columns=[
        ['Tên',r=>r.name],['Điện thoại',r=>r.phone],['Địa chỉ',r=>el('div','text-wrap',r.address)],
        ['Lớp hoạt động',r=>r.courses],['Ghi danh',r=>r.enrolled],['Chờ bàn giao',r=>r.pendingHandover],
        ['Trạng thái',r=>el('span','status '+(r.active?'good':'bad'),r.active?'Đang hoạt động':'Ngừng hoạt động')]
    ];
    if(canManage)columns.push(['Thao tác',r=>btn('Sửa',()=>partnerForm(r))]);
    show(panel('Đơn vị ghi danh / đào tạo',
        canManage?btn('+ Thêm đối tác',()=>partnerForm(),'primary'):null,table(columns,rows)));
};
function partnerForm(x={active:true},opts={}) {
    formDialog(x.id?'Chỉnh sửa đối tác':'Thêm đối tác',[
        f('name','Tên đơn vị','text',x.name,{required:true}),f('phone','Điện thoại','text',x.phone),
        f('address','Địa chỉ','text',x.address,{wide:true}),f('notes','Ghi chú nội bộ','textarea',x.notes,{wide:true}),
        f('active','Đang hoạt động','checkbox',x.active)
    ],async v=>{
        const r=await api('/partners'+(x.id?'/'+x.id:''),x.id?'PUT':'POST',v);
        if(opts.afterSave)await opts.afterSave(r?.id??x.id);else await navigate('partners');
    },'',opts);
}
screens.courses=async id=>{const [all,sessions]=await Promise.all([api('/courses'),api('/sessions')]);if(id!==loadId)return;const rows=all.filter(r=>!courseLookup||r.name===courseLookup);show(panel('Khóa / lớp đào tạo',courseLookup?btn('Hiện tất cả lớp',()=>{courseLookup='';return navigate('courses');}):null,coord()?btn('+ Tạo lớp',()=>courseForm(),'primary'):null,table([['Lớp',r=>r.name],['Hạng bằng',r=>r.service],['Đối tác',r=>r.partner],['Bắt đầu',r=>date(r.startAt)],['Sức chứa',r=>`${r.enrolled}/${r.capacity}`],['Hoạt động',r=>status(r.active?'Active':'Cancelled')],['Thao tác',r=>coord()?el('div','row',btn('Sửa',()=>courseForm(r)),btn('+ Lịch',()=>sessionForm({courseId:r.id}))):'—']],rows)),panel('Lịch đào tạo',coord()?btn('+ Tạo lịch',()=>sessionForm(),'primary'):null,courseSchedule(sessions)));};
function courseSetup(title,message,actions) {
    $('#modal-title').textContent=title;
    $('#modal-body').replaceChildren(el('p','notice-box',message),el('div','row',actions.map(([name,action])=>btn(name,action))));
    if(!modal.open)modal.showModal();
}
async function courseForm(x={active:true,capacity:20},opts={}) {
    await refs();
    const partners=partnerCache.filter(p=>p.active);
    if(!partners.length) {
        courseSetup('Thiết lập lớp học','Cần tạo một đối tác đang hoạt động trước khi mở lớp.',[
            ...(admin()?[['+ Tạo đối tác',()=>partnerForm(undefined,{afterSave:id=>courseForm({...x,partnerId:id},opts),cancel:opts.cancel})]]
                :[['Xem Đối tác',()=>{modal.close();return navigate('partners');}]]),
            ['Quay lại',opts.cancel??(()=>modal.close())]
        ]);
        return;
    }
    const partner=partners.find(p=>p.id===x.partnerId)??partners[0];
    formDialog(x.id?'Chỉnh sửa lớp':'Tạo lớp',[
        f('name','Tên lớp / mã lớp','text',x.name,{required:true}),
        {...serviceField(x.service),disabled:!!opts.fixedService},
        select('partnerId','Đối tác',partners.map(p=>[p.id,p.name]),partner.id,false,true),
        f('capacity','Số học viên tối đa','number',x.capacity,{required:true,min:1,max:10000}),
        f('startAt','Bắt đầu (giờ VN)','datetime-local',local(x.startAt)||vnNow(),{required:true}),
        f('endAt','Kết thúc dự kiến','datetime-local',local(x.endAt)),
        f('active','Đang nhận học viên','checkbox',x.active)
    ],async v=>{
        const r=await api('/courses'+(x.id?'/'+x.id:''),x.id?'PUT':'POST',v);
        if(opts.afterSave)await opts.afterSave(r?.id??x.id,v);else await navigate('courses');
    },'',opts);
}
async function sessionForm(x={}) {
    const rows=await api('/courses');
    const active=rows.filter(c=>c.active);
    const instructors=await api('/instructors');
    if(!active.length){
        courseSetup('Thiết lập lịch đào tạo','Tạo lớp đang hoạt động trước, rồi thêm buổi đào tạo cho lớp đó.',[
            ['+ Tạo lớp',()=>courseForm(undefined,{afterSave:id=>sessionForm({...x,courseId:id})})],
            ['Đóng',()=>modal.close()]
        ]);
        return;
    }
    formDialog(x.id?'Sửa lịch đào tạo':'Tạo lịch đào tạo',[
        select('courseId','Lớp',active.map(c=>[c.id,c.name]),x.courseId||active[0].id,false,true),
        f('title','Nội dung buổi học','text',x.title,{required:true}),f('location','Địa điểm','text',x.location,{wide:true}),
        select('format','Loại buổi học',trainingOptions(['Theory','Practice']),x.format??'Theory'),
        select('instructorId','Giáo viên',instructors.filter(r=>r.active||r.id===x.instructorId).map(r=>[r.id,r.name]),x.instructorId,true,true),
        f('startAt','Bắt đầu (giờ VN)','datetime-local',local(x.startAt)||vnNow(),{required:true}),
        f('endAt','Kết thúc (giờ VN)','datetime-local',local(x.endAt)||local(new Date(Date.now()+3600000).toISOString()),{required:true})
    ],async v=>{await api('/sessions'+(x.id?'/'+x.id:''),x.id?'PUT':'POST',v);await navigate('courses');});
}
screens.templates=async id=>{const rows=await api('/templates');if(id!==loadId)return;show(panel('Mẫu lộ trình',el('div','row',admin()?btn('+ Tạo mẫu',()=>templateForm(),'primary'):null,el('p','muted small','Tạo phiên bản mới không thay đổi lộ trình học viên cũ.')),table([['Tên',r=>r.name],['Dịch vụ',r=>r.service],['Phiên bản',r=>r.version],['Số bước',r=>r.steps.length],['Trạng thái',r=>status(r.active?'Active':'Cancelled',r.active?'Đang sử dụng':'Đã ngừng sử dụng')],['Thao tác',r=>el('div','row',btn('Xem',()=>templateView(r)),admin()&&r.active?btn('Phiên bản mới',()=>templateForm(r)):null)]],rows)));};
function templateView(x){$('#modal-title').textContent=`${x.name} · v${x.version}`;$('#modal-body').replaceChildren(el('div','list-items',x.steps.map(s=>el('div','',`${s.position}. ${s.title}`,el('p','muted small',s.dueDays===null?'Không có hạn tự động':`${s.dueDays} ngày từ ghi danh`)))));modal.showModal();}
function templateForm(old=null){formDialog(old?'Tạo phiên bản mới':'Tạo mẫu lộ trình',[f('name','Tên mẫu','text',old?.name,{required:true}),serviceField(old?.service),f('steps','Mỗi dòng: tên bước | số ngày dự kiến (tùy chọn)','textarea',old?.steps.map(s=>s.title+(s.dueDays!==null?' | '+s.dueDays:'')).join('\n')||'',{wide:true,required:true,max:12000})],async v=>{const steps=v.steps.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(s=>{const [title,days]=s.split('|');const n=days?.trim();if(n&&!/^\d+$/.test(n))throw new Error('Số ngày phải là số nguyên không âm.');return{title:title.trim(),dueDays:n?Number(n):null};});await api('/templates','POST',{name:v.name,service:v.service,steps,previousId:old?.id??null});await navigate('templates');},'Ví dụ: Kiểm tra hồ sơ | 7. Đây là mẫu nghiệp vụ, không phải lịch đào tạo theo quy định pháp luật.');}
function net(rows,prefix){return rows.filter(p=>p.kind.startsWith(prefix)).reduce((sum,p)=>sum+(p.kind.endsWith('Refund')?-p.amount:p.amount),0);}
async function financeDetail(id) {
    const token=++loadId;
    const x=await api('/finance/'+id);
    if(token!==loadId)return;
    setActiveNavigation('finance');pushRoute('finance',id);
    const t=net(x.payments,'Tuition'),r=net(x.payments,'Referral');
    const total=x.adjustedTotal??x.tuitionAgreed;
    const cancelled=x.status==='Cancelled',pending=x.pendingQuote||x.deal?.medical==='Pending';
    show(panel('Hồ sơ tài chính',titleRow(x.name,'HV #'+id+' · '+(x.serviceLabel??x.service)+' · '+text(x.partner),
        btn('Danh sách tài chính',()=>navigate('finance')),admin()?btn('Hồ sơ học viên',()=>studentDetail(id)):null,
        cancelled?null:btn('Thỏa thuận phí',()=>meta.studentFinance?editDeal(x):feeForm(x)),
        pending?null:btn('+ Giao dịch',()=>paymentForm(x),'primary')),
        cancelled?el('p','notice-box','Hồ sơ đã hủy. Chỉ đối soát và hoàn tiền, không tiếp tục thu.'):null,
        el('div','grid',panel('Học phí học viên',kv([['Phải thu sau điều chỉnh',cancelled?'Đã hủy':pending?'Chờ chốt phí':money(total)],['Hạn chung',cancelled?'—':dayDisplay(x.tuitionDueOn)],
            ['Thu ròng',money(t)],[cancelled?'Còn phải thu':total<t?'Thu thừa':'Còn lại',money(cancelled?0:Math.abs(total-t))]])),
        panel('Phí giới thiệu',kv([['Thỏa thuận',money(x.referralAgreed)],['Thu ròng',money(r)],['Còn lại',money(cancelled?0:x.referralAgreed-r)]])))),
        meta.studentFinance?dealBreakdown(x):el('p','notice-box','Chưa cài chi tiết chi phí học viên. Liên hệ quản trị để nâng cấp dữ liệu.'),
        ...installmentPanel(x,x),panel('Sổ giao dịch',table([
            ['Loại',p=>label(p.kind)],['Bên nhận',p=>label(p.recipient)],['Phương thức',p=>financeMethods[p.method]],
            ['Số tiền',p=>money(p.amount)],['Ngày giao dịch',p=>date(p.paidAt),p=>p.paidAt],['Tham chiếu',p=>p.reference],
            ['Ghi chú',p=>el('div','text-wrap',p.notes)],['Thao tác',p=>btn('Biên nhận',()=>receiptView(x,p))]
        ],x.payments),el('p','notice-box','Không sửa hoặc xóa giao dịch đã ghi. Nếu có sai lệch, đối chiếu mã chứng từ và dùng luồng thu/hoàn hiện có khi có căn cứ và đúng quyền.')));
}
function feeForm(x){formDialog('Thỏa thuận phí',[f('tuitionAgreed','Tổng học phí (VND)','number',x.tuitionAgreed,{required:true}),f('referralAgreed','Phí giới thiệu (VND)','number',x.referralAgreed,{required:true}),f('tuitionDueOn','Hạn thanh toán học phí','date',x.tuitionDueOn??'')],async v=>{await api(`/finance/${x.id}/fees`,'PUT',{...v,tuitionDueOn:v.tuitionDueOn||null,updateDueDate:true,version:x.version});await financeDetail(x.id);});}
function paymentForm(x,exam=null) {
    const operationId=crypto.randomUUID();
    const kinds=(exam?['ExamReceipt','ExamRefund']:meta.paymentKinds.filter(k=>!k.startsWith('Exam') &&
        (x.partnerId||!k.startsWith('Referral')))).filter(k=>x.status!=='Cancelled'||k.endsWith('Refund'));
    const remaining=Math.max(0,(x.adjustedTotal??x.tuitionAgreed)-net(x.payments,'Tuition'));
    const fullMessage='Dịch vụ này không chia đợt. Cần ghi nhận toàn bộ học phí còn lại: '+money(remaining)+'.';
    formDialog(exam?'Phí thi lại · Lượt '+exam.attemptNo:'Ghi nhận giao dịch',[
        select('kind','Loại',kinds,kinds[0]),select('recipient','Bên nhận',exam||!x.partnerId?['DKHLX']:['DKHLX','Partner'],'DKHLX'),
        select('method','Phương thức',[['Cash','Tiền mặt'],['Bank','Ngân hàng']],'',true),
        f('amount','Số tiền (VND)','number',!exam&&!x.allowsInstallments&&kinds[0]==='TuitionReceipt'?remaining:0,{required:true,min:1}),
        f('paidAt','Ngày giao dịch (giờ VN)','datetime-local',vnNow(),{required:true}),
        f('reference','Mã chứng từ / giao dịch','text','',{wide:true,required:true,max:150}),f('notes','Ghi chú','textarea','',{wide:true})
    ],async v=>{
        if(!v.method)throw new Error('Chọn phương thức thu hoặc hoàn.');
        if(v.kind==='TuitionReceipt'&&!x.allowsInstallments&&Number(v.amount)!==remaining)throw new Error(fullMessage);
        await api('/finance/payments','POST',{...v,enrollmentId:x.id,examAttemptId:exam?.id??null,operationId});
        await financeDetail(x.id);
    },!exam&&!x.allowsInstallments?fullMessage+' Đối chiếu chứng từ trước khi ghi nhận.':'Đối chiếu chứng từ trước khi ghi nhận giao dịch.');
}
screens.calendar=async id=>{const d=await api('/calendar/status');if(id!==loadId)return;show(panel('Lịch & Google Calendar',el('p','notice-box','Xuất ICS gồm lịch công việc và đào tạo từ 7 ngày trước trở đi. Tiêu đề chỉ dùng mã công việc, không gửi tên hay số điện thoại.'),el('div','row',link('Tải lịch ICS','/api/calendar/export.ics'),admin()?btn('Đẩy lên Google Calendar',async()=>{if(!await askBusinessConfirmation('Đẩy các lịch đang hoạt động lên Google Calendar đã cấu hình?'))return;const r=await api('/calendar/publish','POST');notice(`Đã đẩy ${r.published}, lỗi ${r.failed}. ${r.message}`,r.failed>0);},'primary'):null),el('p','muted',d.configured?'Đã có cấu hình OAuth (chưa xác minh kết nối).':'Chưa cấu hình OAuth; vẫn có thể tải ICS.'),el('p','muted small','Đồng bộ một chiều thủ công; không tự xóa sự kiện cũ. Không yêu cầu API AI.')));};
function parseCsv(text){const out=[];let row=[],v='',quoted=false;const src=text.replace(/^\uFEFF/,'');for(let i=0;i<src.length;i++){const c=src[i];if(quoted){if(c==='"'&&src[i+1]==='"'){v+='"';i++;}else if(c==='"')quoted=false;else v+=c;}else if(c==='"'&&v==='')quoted=true;else if(c===','){row.push(v);v='';}else if(c==='\r'||c==='\n'){if(c==='\r'&&src[i+1]==='\n')i++;row.push(v);if(row.some(x=>x.trim()))out.push(row);row=[];v='';}else v+=c;}if(quoted)throw new Error('CSV có dấu nháy chưa đóng.');row.push(v);if(row.some(x=>x.trim()))out.push(row);return out;}
screens.import=async id=>{let rows=null;const input=el('input','');input.type='file';input.accept='.csv,text/csv';const results=el('div','');const apply=btn('Xác nhận nhập',async()=>{const batch=rows;if(!batch||!await askBusinessConfirmation(`Nhập ${batch.length} Lead đã kiểm tra?`,{title:'Nhập Lead từ CSV',accept:'Nhập Lead'})||rows!==batch)return;const r=await api('/reports/import-leads','POST',{rows:batch,dryRun:false});rows=null;apply.disabled=true;results.textContent=`Đã nhập ${r.imported} Lead.`;notice('Import thành công.');},'primary');apply.disabled=true;const preview=btn('Xem trước (dry-run)',async()=>{rows=null;apply.disabled=true;const file=input.files[0];if(!file)throw new Error('Chọn CSV.');if(file.size>700000)throw new Error('Tệp quá lớn, chia nhỏ.');const a=parseCsv(await file.text());if(a.length<2)throw new Error('CSV chưa có dữ liệu.');const headers=a.shift().map(s=>s.trim());if(!['name','phone','service','source'].every(s=>headers.includes(s)))throw new Error('Thiếu cột bắt buộc: name, phone, service, source.');const candidate=a.map(values=>{const r=Object.fromEntries(headers.map((h,i)=>[h,values[i]||'']));return {name:r.name,phone:r.phone,email:r.email||'',area:r.area||'',service:r.service,source:r.source,campaign:r.campaign||'',notes:r.notes||'',consent:false};});const r=await api('/reports/import-leads','POST',{rows:candidate,dryRun:true});results.replaceChildren(el('p','notice-box',`${r.valid} hợp lệ · ${r.invalid} lỗi. Chưa ghi dữ liệu.`),table([['Dòng',x=>x.row],['Kết quả',x=>x.ok?'Hợp lệ':'Lỗi'],['Chi tiết',x=>x.message]],r.rows));if(!r.invalid){rows=candidate;apply.disabled=false;}});input.addEventListener('change',()=>{rows=null;apply.disabled=true;results.textContent='';});show(panel('Import Lead (CSV)',el('p','notice-box','Tối đa 200 dòng. Cột bắt buộc: name,phone,service,source. Cột tùy chọn: email,area,campaign,notes. Lưu CSV UTF-8. Không tự ghi nhận consent.'),input,el('div','row',preview,apply),results),panel('Xuất dữ liệu',el('div','row',btn('Lead CSV',()=>officeCsv('/reports/leads.csv','leads.csv')),btn('Học viên CSV',()=>officeCsv('/reports/enrollments.csv','enrollments.csv')),btn('Giao dịch CSV',()=>officeCsv('/finance/payments.csv','payments.csv'))),el('p','muted small','CSV mở được bằng Excel. Bảo quản dữ liệu xuất theo quy định nội bộ.')));};
let accountState='';
screens.users=async id=>{
    const rows=await api('/admin/users');
    if(id!==loadId)return;
    const filter=select('accountState','Trạng thái',[['','Tất cả tài khoản'],['active','Đang hoạt động'],['disabled','Đã vô hiệu hóa']],accountState);
    const [field,input]=fieldNode(filter);
    input.addEventListener('change',()=>{accountState=input.value;navigate('users');});
    const shown=rows.filter(r=>accountState===''||r.disabled===(accountState==='disabled'));
    show(panel('Quản lý tài khoản',
        el('div','toolbar',field,btn('+ Tạo tài khoản',()=>userForm(),'primary')),
        el('p','muted small','Vô hiệu hóa để ngừng quyền truy cập và giữ lịch sử. Không cần tạo lại tài khoản khi đổi vai trò.'),
        table([['Tài khoản',r=>r.userName],['Tên',r=>r.displayName],['Vai trò',r=>label(r.role)],
            ['Liên kết',r=>r.contactId?`Cá nhân #${r.contactId}`:r.partnerId?`Đối tác #${r.partnerId}`:'—'],
            ['Trạng thái',r=>status(r.disabled?'Cancelled':'Active',r.disabled?'Đã vô hiệu hóa':'Đang hoạt động')],
            ['Thao tác',r=>r.id===me.id?'Tài khoản hiện tại':el('div','row',
                btn('Chỉnh sửa',()=>userForm(r)),
                btn(r.disabled?'Kích hoạt lại':'Vô hiệu hóa',async()=>{
                    if(!await askBusinessConfirmation(r.disabled
                        ?`Cho phép ${r.userName} đăng nhập lại với vai trò hiện tại?`
                        :`Ngừng quyền truy cập của ${r.userName}? Hồ sơ và lịch sử vẫn được giữ.`))return;
                    await api(`/admin/users/${encodeURIComponent(r.id)}/${r.disabled?'enable':'disable'}`,'POST');
                    await navigate('users');
                    notice(r.disabled?'Đã kích hoạt lại tài khoản.':'Đã vô hiệu hóa tài khoản.');
                }),btn('Đặt mật khẩu',()=>passwordReset(r)))]],shown)));
};
async function userForm(r=null){
    const partners=await api('/partners');
    const roles=['Advisor','Coordinator','Finance','Student','Partner','Admin'];
    const fields=[
        f('username','Tên đăng nhập','text',r?.userName??'',{required:true,disabled:!!r,max:100}),
        f('displayName','Tên hiển thị','text',r?.displayName??'',{required:true,max:200}),
        ...(!r?[f('password','Mật khẩu tạm (tối thiểu 12 ký tự)','password','',{required:true,wide:true})]:[]),
        select('role','Vai trò',roles,r?(r.role??''):'Advisor',!!r&&!r.role),
        f('contactId','Mã hồ sơ cá nhân','number',r?.contactId??'',{min:1}),
        select('partnerId','Đơn vị',partners.filter(p=>p.active).map(p=>[p.id,p.name]),r?.partnerId??'',true,true)
    ];
    const form=formDialog(r?`Chỉnh sửa: ${r.userName}`:'Tạo tài khoản',fields,async v=>{
        if(!v.role)throw new Error('Chọn một vai trò.');
        if(r){
            const contactId=v.role==='Student'?v.contactId:null;
            const partnerId=v.role==='Partner'?v.partnerId:null;
            if((r.role!==v.role||r.contactId!==contactId||r.partnerId!==partnerId)
                && !await askBusinessConfirmation('Đổi quyền truy cập? Phiên đăng nhập cũ sẽ kết thúc. Hồ sơ đang phụ trách không tự chuyển người.'))return false;
            await api(`/admin/users/${encodeURIComponent(r.id)}`,'PUT',{
                displayName:v.displayName,role:v.role,contactId,partnerId,version:r.version
            });
        }else{
            await api('/admin/users','POST',v);
            accountState='';
        }
        await navigate('users');
    },r?'Giữ nguyên tên đăng nhập, mật khẩu, hồ sơ và lịch sử. Tài khoản vô hiệu hóa không tự bật lại khi lưu.'
        :'Cấp quyền theo nhu cầu. Nếu tên đăng nhập đã tồn tại, dùng tài khoản cũ thay vì tạo lại.');
    function updateLinks(){
        for(const [key,role] of [['contactId','Student'],['partnerId','Partner']]){
            const node=form.elements[key],showLink=form.elements.role.value===role;
            node.closest('label').style.display=showLink?'':'none';
            node.disabled=!showLink;
            node.required=showLink;
        }
    }
    form.elements.role.addEventListener('change',updateLinks);
    updateLinks();
}
function passwordReset(r){formDialog(`Đặt mật khẩu: ${r.displayName}`,[f('password','Mật khẩu mới','password','',{required:true,wide:true})],async v=>{await api(`/admin/users/${encodeURIComponent(r.id)}/reset-password`,'POST',v);await navigate('users');});}
let auditPage=1;
screens.portal=async id=>{const rows=await api('/portal/enrollments');if(id!==loadId)return;show(panel(me.role==='Student'?'Các lần ghi danh của tôi':'Học viên đã bàn giao',rows.length?el('div','grid',rows.map(r=>el('div','panel stack',el('div','row between',el('strong','',r.name),status(r.status)),el('p','muted',r.service+' · '+text(r.course)),el('strong','',`${r.progress}% công đoạn đã xử lý`),progress(r.progress),me.role==='Partner'?status(r.handoverStatus):null,btn('Xem chi tiết',()=>portalDetail(r.id),'primary')))):el('p','empty','Chưa có hồ sơ được liên kết hoặc bàn giao hợp lệ.')));};
async function portalDetail(id){const token=++loadId;const x=await api('/portal/enrollments/'+id);if(token!==loadId)return;pushRoute('portal',id);const isPartner=me.role==='Partner',open=['Pending','Active'].includes(x.status);const actions=[btn('Quay lại',()=>navigate('portal'))];if(isPartner&&open&&x.handoverStatus==='Sent'){actions.push(btn('Tiếp nhận',async()=>{await api(`/portal/enrollments/${id}/handover`,'PUT',{status:'Accepted',version:x.version});await portalDetail(id);},'primary'),btn('Từ chối',async()=>{if(!await askBusinessConfirmation('Từ chối hồ sơ này?'))return;await api(`/portal/enrollments/${id}/handover`,'PUT',{status:'Rejected',version:x.version});await navigate('portal');}));}show(panel('Thông tin ghi danh',titleRow(x.name,`HV #${id} · ${x.service}`,...actions),kv([['Trạng thái',status(x.status)],['Lớp',x.course],...(isPartner?[['Điện thoại',x.phone],['Bàn giao',status(x.handoverStatus)]]:[['Đối tác',x.partner]])]),el('strong','',`${x.progress}% công đoạn đã xử lý`),progress(x.progress)),panel('Lộ trình',stepList(x.steps,isPartner&&open&&x.handoverStatus==='Accepted'?s=>formDialog(s.title,[select('status','Trạng thái',['Pending','InProgress','Done','Blocked'],s.status==='Skipped'?'Done':s.status)],async v=>{await api(`/portal/enrollments/${id}/steps/${s.id}`,'PUT',{...v,version:s.version});await portalDetail(id);}):null)),documentsPanel(x.documents),panel('Lịch đào tạo',table([['Nội dung',r=>r.title],['Bắt đầu',r=>date(r.startAt)],['Kết thúc',r=>date(r.endAt)],['Địa điểm',r=>r.location],['Loại',r=>trainingLabel(r.format)],['Giáo viên',r=>r.instructor]],x.sessions)),...(!isPartner?[panel('Học phí',kv([['Thỏa thuận',money(x.tuitionAgreed)],['Đã đóng ròng',money(x.tuitionPaid)],[x.tuitionAgreed<x.tuitionPaid?'Thu thừa':'Còn lại',money(x.status==='Cancelled'?0:Math.abs(x.tuitionAgreed-x.tuitionPaid))]]),table([['Loại',p=>label(p.kind)],['Bên nhận',p=>label(p.recipient)],['Số tiền',p=>money(p.amount)],['Ngày',p=>date(p.paidAt)]],x.payments)),panel('Các đợt học phí',x.scheduleNeedsReview?el('p','notice-box','Lịch đóng đang được rà soát.'):installmentTable(x.installments??[]))]:[]));}
$('#modal-close').addEventListener('click',dismissBusinessModal);modal.addEventListener('cancel',ev=>{ev.preventDefault();dismissBusinessModal();});$('#menu-toggle').addEventListener('click',()=>{$('#menu-toggle').setAttribute('aria-expanded',String($('#sidebar').classList.toggle('open')));});$('#change-password').addEventListener('click',()=>formDialog('Đổi mật khẩu',[f('current','Mật khẩu hiện tại','password','',{required:true,wide:true}),f('new','Mật khẩu mới (ít nhất 12 ký tự)','password','',{required:true,wide:true})],async v=>{await api('/me/change-password','POST',v);location.reload();}));
if (typeof registerCustomerChannels === 'function') registerCustomerChannels();
if (typeof registerGuide === 'function') registerGuide();
if (typeof registerBugReports === 'function') registerBugReports();
if (typeof registerOffice === 'function') registerOffice();
registerTraining();
screens.audit=officeAudit;
const navigationGroups = [
    ['Công việc hằng ngày', ['dashboard', 'tasks', 'search', 'calendar']],
    ['Tuyển sinh & chăm sóc', ['leads', 'contacts', 'inbox', 'live', 'automation']],
    ['Học viên & đào tạo', ['hoc-vien', 'students', 'courses', 'instructors', 'exams', 'sat-hach']],
    ['Đối tác & quy trình', ['partners', 'mau-ho-so', 'lo-trinh', 'templates']],
    ['Tài chính', ['finance', 'gia-doi-soat', 'pricing', 'reconciliation', 'attribution']],
    ['Báo cáo', ['bao-cao', 'funnel', 'live-performance', 'conversion', 'live-finance']],
    ['Cổng thông tin', ['portal']],
    ['Quản trị', ['users', 'import', 'integrations', 'office-automation', 'audit', 'backups']],
    ['Trợ giúp', ['guide', 'bug-reports']]
];

function renderNavigation(visible) {
    const available = visible;
    if (unifiedWorkspace()) {
        visible = visible.filter(item => unifiedMenuKey(item[0]) === item[0]).map(item =>
            ['leads','contacts'].includes(item[0]) ? [item[0],'Khách',item[2],item[3]]
            : ['students','hoc-vien'].includes(item[0]) ? [item[0],'Học viên',item[2],item[3]] : item);
    }
    const remaining = new Map(visible.map(item => [item[0], item]));
    const renderGroup = (title, items) => items.length ? [
        el('span', 'nav-group', title),
        ...items.map(([id, name, icon]) => {
            const button = btn(name, () => navigate(id));
            const symbol = el('span', 'nav-icon', icon);
            symbol.setAttribute('aria-hidden', 'true');
            button.replaceChildren(symbol, el('span', '', name));
            button.dataset.view = id;
            button.setAttribute('aria-label', name);
            return button;
        })
    ] : [];
    let nodes;
    if (unifiedWorkspace()) {
        const daily = ['dashboard','tasks','search','leads','contacts','live','students','hoc-vien','finance'];
        const adminTools = ['automation','mau-ho-so','templates','pricing','reconciliation','bao-cao','users','import','integrations','audit','backups','guide'];
        const hidden = ['calendar','inbox','courses','instructors','exams','sat-hach','partners','lo-trinh','gia-doi-soat','attribution','funnel','live-performance','conversion','live-finance','office-automation','bug-reports'];
        const take = ids => {
            const rows = ids.map(id => remaining.get(id)).filter(Boolean);
            ids.forEach(id => remaining.delete(id));
            return rows;
        };
        const everyday = take(daily), less = take(adminTools), dormant = take(hidden);
        nodes = renderGroup('Hằng ngày', everyday);
        if (less.length) {
            const section = el('details','nav-extra');
            section.append(el('summary','nav-group','Ít dùng / Quản trị (' + less.length + ')'), ...renderGroup('',less).slice(1));
            nodes.push(section);
        }
        if (dormant.length) {
            const section=el('details','nav-extra');
            section.open=new URLSearchParams(location.search).get('modules')==='all';
            // The native disclosure hides buttons visually; old direct URLs remain valid.
            // Opening a module by an exact link also opens this section in setActiveNavigation.
            section.append(el('summary','nav-group','Module tạm ẩn (' + dormant.length + ')'), ...renderGroup('',dormant).slice(1));
            nodes.push(section);
        }
        nodes.push(...renderGroup('Chức năng khác',[...remaining.values()]));
    } else {
        nodes = navigationGroups.flatMap(([title, ids]) => {
            const items = ids.map(id => remaining.get(id)).filter(Boolean);
            ids.forEach(id => remaining.delete(id));
            return renderGroup(title, items);
        });
        nodes.push(...renderGroup('Chức năng khác', [...remaining.values()]));
    }
    $('#navigation').replaceChildren(...nodes);
    if (available.some(item => ['leads','contacts','students','hoc-vien'].includes(item[0]))) {
        const toggle = btn(unifiedWorkspace() ? 'Menu cũ (dự phòng)' : 'Menu Khách & Học viên', async () => {
            if (modal.open && !await dismissBusinessModal()) return;
            if (leadPilot && !await leadPilot.leave()) return;
            const url = new URL(location.href);
            if (unifiedWorkspace()) url.searchParams.set('workspace','legacy');
            else { url.searchParams.delete('workspace'); url.searchParams.delete('ui'); }
            location.assign(url.href);
        });
        toggle.setAttribute('aria-label', unifiedWorkspace() ? 'Bật lại menu cũ' : 'Bật menu Khách và Học viên');
        $('#navigation').append(toggle);
    }
}

(async function init() {
    try {
        me = await api('/me');
        if (!portal()) meta = await api('/meta');
        if (app.dataset.v3 === 'on') await loadV3Menu();
        $('#profile').textContent = me.displayName;
        $('#role-label').textContent = label(me.role);
        const visible = menu.filter(item => item[3].includes(me.role));
        renderNavigation(visible);
        if (!visible.length) {
            show(panel('Chưa có quyền truy cập'));
            return;
        }
        const [fallback] = visible[0];
        const carry = sessionStorage.getItem('dkhlx.returnRoute');
        sessionStorage.removeItem('dkhlx.returnRoute');
        const returnUi = sessionStorage.getItem('dkhlx.returnUi');
        sessionStorage.removeItem('dkhlx.returnUi');
        const mode = returnUi === 'react' || returnUi === 'razor' ? '?ui=' + returnUi : '';
        if (carry && /^#\/[a-z-]+(?:\/\d+)?$/.test(carry) && (!location.hash || location.hash === carry))
            history.replaceState(null, '', (location.search || mode) + carry);
        if (!carry && mode && !location.search &&
            (!location.hash || /^#\/check-in\/[A-Za-z0-9_-]{30,512}$/.test(location.hash)))
            history.replaceState(null, '', mode + location.hash);
        let inspectingHistory = false;
        window.addEventListener('popstate', async () => {
            if (inspectingHistory) return;
            const target = location.href;
            inspectingHistory = true;
            try {
                if (modal.open) {
                    const previous = formRoutes.get($('#modal-body form'));
                    if (!await dismissBusinessModal()) {
                        if (previous && location.href !== previous) history.pushState(null,'',previous);
                        return;
                    }
                }
                if (leadPilot && !await leadPilot.leave()) return;
                if (location.href !== target) history.replaceState(history.state, '', target);
                await openRoute(fallback);
            } finally { inspectingHistory = false; }
        });
        await openRoute(fallback);
    } catch (error) {
        show(panel('Không thể khởi động', el('p', 'error', error.message)));
    }
})();
