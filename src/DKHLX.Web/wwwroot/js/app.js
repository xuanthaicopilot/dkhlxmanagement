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
function btn(title,fn,cls=''){const b=el('button',cls,title);b.type='button';b.addEventListener('click',async()=>{if(b.disabled)return;try{await fn();}catch(e){notice(e.message,true);}});return b;}
function link(title,href){const a=el('a','file-link',title);a.href=href;return a;}
function notice(message,isError=false){const n=$('#notice');n.hidden=false;n.className=isError?'error':'';n.textContent=message;n.scrollIntoView({block:'nearest'});}
function clearNotice(){$('#notice').hidden=true;}
async function api(path,method='GET',body){const headers={'Accept':'application/json'};if(method!=='GET'){headers['Content-Type']='application/json';headers['X-CSRF-TOKEN']=app.dataset.csrf;}const res=await fetch('/api'+path,{method,headers,credentials:'same-origin',...(body!==undefined?{body:JSON.stringify(body)}:{})});if(res.status===401){location.assign('/Login');throw new Error('Vui lòng đăng nhập.');}if(!res.ok){let msg;try{const j=await res.json();msg=j.error||j.title;}catch{}throw new Error(msg||({403:'Không có quyền thực hiện.',404:'Không tìm thấy dữ liệu hoặc không có quyền.',409:'Dữ liệu bị xung đột. Tải lại.',429:'Thao tác quá nhanh. Thử lại sau.'}[res.status]||`Lỗi ${res.status}`));}const s=await res.text();return s?JSON.parse(s):null;}
function panel(title,...nodes){return el('section','panel',el('div','panel-title',el('h2','',title)),...nodes);}
function status(s){const c=['Converted','Completed','Accepted','Done','Active'].includes(s)?'good':['Lost','Cancelled','Rejected','Blocked'].includes(s)?'bad':['OnHold','Sent','Pending','Appointment'].includes(s)?'warn':['Consulting','InProgress','Quoted'].includes(s)?'blue':'';return el('span','status '+c,label(s));}
function metric(t,v,sub='',cls=''){return el('div','metric '+cls,el('span','muted',t),el('strong','',v),el('span','muted',sub));}
function kv(entries){return el('div','kv',entries.map(([k,v])=>el('div','',el('span','muted',k),v instanceof Node?v:el('strong','',text(v)))));}
function table(cols,rows){const t=el('table','',el('thead','',el('tr','',cols.map(c=>el('th','',c[0])))),el('tbody','',rows.map(r=>el('tr','',cols.map(c=>{const v=c[1](r);return el('td','',v instanceof Node?v:text(v));})))));return rows.length?el('div','table-wrap',t):el('div','empty','Chưa có dữ liệu phù hợp.');}
function progress(v){const p=el('progress','progress');p.max=100;p.value=v;return p;}
function titleRow(title,subtitle,...actions){return el('div','detail-header',el('div','stack',el('h2','',title),el('p','muted',subtitle)),el('div','row',actions));}
function show(...nodes){content.replaceChildren(...nodes);}
function options(xs,withBlank=false){return [...(withBlank?[['','— Không chọn —']]:[]),...xs.map(x=>Array.isArray(x)?x:[x,label(x)])];}
function f(name,title,type='text',value='',opts={}){return {name,title,type,value,...opts};}
function select(name,title,xs,value='',blank=false,numeric=false){return f(name,title,'select',value,{options:options(xs,blank),numeric,required:!blank});}
function fieldNode(x){const l=el('label',x.wide?'wide':'',el('span','',x.title));let n;if(x.type==='select'){n=el('select','');for(const [v,t] of x.options){const o=el('option','',t);o.value=String(v);n.append(o);}n.value=String(x.value??'');}else if(x.type==='textarea'){n=el('textarea','');n.value=x.value??'';n.maxLength=x.max||3000;}else{n=el('input','');n.type=x.type;n.value=x.type==='checkbox'?'true':x.value??'';if(x.type==='checkbox'){n.checked=!!x.value;l.classList.add('check');}if(x.type==='number'){n.min=x.min??0;n.step='1';n.max=x.max??1000000000000;}if(x.type==='password')n.autocomplete='new-password';if(x.type==='text')n.maxLength=x.max||500;}n.name=x.name;n.required=!!x.required;n.disabled=!!x.disabled;if(x.placeholder)n.placeholder=x.placeholder;l.append(n);return [l,n];}
function formDialog(title,fields,onSubmit,tip=''){ $('#modal-title').textContent=title;const error=el('div','error');error.setAttribute('role','alert');const form=el('form','');const entries=fields.map(x=>[x,...fieldNode(x)]);const grid=el('div','form-grid',entries.map(x=>x[1]));const save=el('button','primary','Lưu');save.type='submit';form.append(grid,error,el('div','form-actions',btn('Hủy',()=>modal.close()),save));if(tip)$('#modal-body').replaceChildren(el('p','notice-box',tip),form);else $('#modal-body').replaceChildren(form);form.addEventListener('submit',async ev=>{ev.preventDefault();if(save.disabled)return;save.disabled=true;error.textContent='';try{const values={};for(const [x,,n] of entries){let v=n.value;if(x.type==='checkbox')v=n.checked;else if(x.numeric||x.type==='number')v=v===''?null:Number(v);else if(x.type==='datetime-local')v=v?new Date(v+':00+07:00').toISOString():null;values[x.name]=v;}await onSubmit(values);modal.close();notice('Đã lưu thành công.');}catch(e){error.textContent=e.message;}finally{save.disabled=false;}});if(!modal.open)modal.showModal();}
async function refs(){[partnerCache,courseCache,templateCache]=await Promise.all([api('/partners'),api('/courses'),api('/templates')]);if(admin())ownerCache=(await api('/admin/users')).filter(x=>!x.disabled&&['Admin','Advisor','Coordinator'].includes(x.role));}
const ownerField=(id='',leadOnly=false)=>admin()?[select('ownerId','Người phụ trách',ownerCache.filter(x=>!leadOnly||x.role!=='Coordinator').map(x=>[x.id,x.displayName]),id,true)]:[];
const partnerField=(id='')=>select('partnerId','Đối tác',partnerCache.filter(x=>x.active||x.id===id).map(x=>[x.id,x.name]),id,true,true);
const courseField=(id='',service='')=>select('courseId','Lớp học',courseCache.filter(x=>(x.active||x.id===id)&&(!service||x.service===service)).map(x=>[x.id,`${x.name} · ${x.partner} (${x.enrolled}/${x.capacity})`]),id,true,true);
const serviceField=(v='A1')=>select('service','Hạng bằng / dịch vụ',meta.services.includes(v)?meta.services:[[v,v||'Chưa xác định'],...meta.services],v);
const menu=[['dashboard','Tổng quan','◫',['Admin','Advisor','Coordinator']],['leads','Lead','◎',['Admin','Advisor']],['contacts','Hồ sơ cá nhân','♙',['Admin','Advisor','Coordinator']],['students','Học viên','▣',['Admin','Advisor','Coordinator']],['tasks','Công việc','✓',['Admin','Advisor','Coordinator','Finance']],['courses','Lớp & lịch học','▦',['Admin','Advisor','Coordinator']],['partners','Đối tác','◇',['Admin','Advisor','Coordinator']],['templates','Mẫu lộ trình','⇢',['Admin','Advisor','Coordinator']],['finance','Tài chính','₫',['Admin','Finance']],['attribution','Đối soát CTV (thử)','≡',['Admin','Finance']],['calendar','Lịch & tích hợp','◷',['Admin','Advisor','Coordinator']],['import','Import / Export','⇅',['Admin']],['users','Tài khoản','⚙',['Admin']],['audit','Nhật ký','≡',['Admin']],['portal','Hồ sơ của tôi','▣',['Student','Partner']]];
function setActiveNavigation(key) {
    const item = menu.find(entry => entry[0] === key);
    $('#page-title').textContent = item?.[1] || 'Quản lý';
    for (const button of $('#navigation').querySelectorAll('button')) {
        button.classList.toggle('active', button.dataset.view === key);
    }
    $('#sidebar').classList.remove('open');
    $('#menu-toggle').setAttribute('aria-expanded', 'false');
}
async function navigate(key){const id=++loadId;clearNotice();setActiveNavigation(key);show(el('div','panel muted','Đang tải…'));try{await screens[key](id);}catch(e){if(id===loadId)show(panel('Không thể tải',el('p','error',e.message),btn('Thử lại',()=>navigate(key))));}}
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
screens.dashboard=async id=>{const d=await api('/dashboard');if(id!==loadId)return;show(el('div','metrics',metric('Lead tháng này',d.leads,`${d.newLeads} Lead mới toàn kỳ`,'emphasis'),metric('Đã ghi danh từ Lead tháng',d.converted,`${d.conversion}% chuyển đổi`,'green'),metric('Học viên đang học',d.students,'Hồ sơ trạng thái Active'),metric('Công việc chưa xong',d.tasks,`${d.overdueTasks} quá hạn`,'warning')),el('div','grid',panel('Nguồn Lead tháng này',bars(d.sources)),panel('Trạng thái Lead',bars(d.stages))),panel('Cần chú ý',el('div','row',status(d.overdueSteps?'Blocked':'Done'),el('strong','',`${d.overdueSteps} bước lộ trình quá hạn`)),el('p','muted small','Thống kê dựa trên phạm vi dữ liệu mà tài khoản được quyền truy cập.')));};
let leadQuery='',leadState='',leadPage=1,board=false,leadFilters={};
screens.leads=async id=>{const d=await api(`/leads?q=${encodeURIComponent(leadQuery)}&status=${encodeURIComponent(leadState)}&page=${leadPage}&size=${board?100:30}&${new URLSearchParams(leadFilters)}`);if(id!==loadId)return;const toolbar=el('div','toolbar',searchBox(leadQuery,q=>{leadQuery=q;leadPage=1;navigate('leads');}),filterSelect(meta.leadStates,leadState,s=>{leadState=s;leadPage=1;navigate('leads');}),btn(board?'Danh sách':'Kanban',()=>{board=!board;leadPage=1;navigate('leads');}),el('span','spacer'),btn('+ Thêm Lead',()=>leadForm(),'primary'));let data;
if(board){data=el('div','kanban',meta.leadStates.filter(s=>!leadState||leadState===s).map(s=>{const rows=d.rows.filter(r=>r.status===s);const col=el('div','kanban-col',el('div','kanban-title',label(s),rows.length));if(!['Converted'].includes(s)){col.addEventListener('dragover',e=>{e.preventDefault();col.classList.add('over');});col.addEventListener('dragleave',()=>col.classList.remove('over'));col.addEventListener('drop',async e=>{e.preventDefault();col.classList.remove('over');try{const lid=Number(e.dataTransfer.getData('text/plain'));const row=d.rows.find(r=>r.id===lid);if(!row||row.status==='Converted'||row.status===s)return;const x=await api('/leads/'+lid);await api('/leads/'+lid,'PUT',{status:s,service:x.service,source:x.source,notes:x.notes,ownerId:x.ownerId,followUpAt:x.followUpAt,version:x.version});await navigate('leads');notice('Đã cập nhật trạng thái.');}catch(e){notice(e.message,true);}});}for(const r of rows){const card=el('div','lead-card',btn(r.name,()=>leadDetail(r.id)),el('span','muted small',r.service+' · '+r.source),el('span','small',r.phone),el('span','muted small',date(r.followUpAt)));card.draggable=r.status!=='Converted';card.addEventListener('dragstart',e=>e.dataTransfer.setData('text/plain',String(r.id)));col.append(card);}return col;}));}else data=table([...(typeof leadCheckbox==='function'?[['Chọn',leadCheckbox]]:[]),['Khách hàng',r=>btn(r.name,()=>leadDetail(r.id),'ghost')],['Điện thoại',r=>r.phone],['Nhu cầu',r=>r.service||'Chưa xác định'],['Phân loại',r=>label(r.grade)],['Nguồn',r=>r.source],['Trạng thái',r=>status(r.status)],['Hẹn lại',r=>date(r.followUpAt)]],d.rows);show(panel('Khách hàng tiềm năng',toolbar,typeof leadViewTools==='function'?leadViewTools(d.rows):null,board?el('p','muted small','Kanban hiển thị tối đa 100 Lead trên trang hiện tại. Kéo thả để cập nhật, mở hồ sơ để ghi danh.'):null,data,pager(d,p=>{leadPage=p;navigate('leads');})));};
async function leadForm(contact=null){await refs();formDialog(contact?'Tạo nhu cầu mới':'Thêm Lead',...(function(){const base=contact?[f('contactId','Mã hồ sơ','number',contact.id,{disabled:true}),f('name','Khách hàng','text',contact.name,{disabled:true})]:[f('name','Họ tên','text','',{required:true}),f('phone','Số điện thoại','text','',{required:true}),f('email','Email','email'),f('area','Khu vực'),f('consent','Đã ghi nhận căn cứ đồng ý','checkbox',false),f('consentEvidence','Căn cứ / phiên bản thông báo','text','',{wide:true}),...(admin()?[f('confirmSeparateContact','Xác nhận là người khác dùng chung số','checkbox',false)]:[])];return [[...base,serviceField(),select('source','Nguồn',['Website','Zalo','Facebook','TikTok','Hotline','Giới thiệu','Khác'],'Website'),f('campaign','Chiến dịch / UTM'),f('referralSource','Nguồn giới thiệu / mã tham chiếu'),f('followUpAt','Giờ hẹn đã đặt (giờ VN)','datetime-local'),...ownerField('',true),f('notes','Nội dung tư vấn','textarea','',{wide:true})],async v=>{await api('/leads','POST',{...v,contactId:contact?.id??null});await navigate('leads');},'Nếu số điện thoại đã tồn tại, tìm tại Hồ sơ cá nhân rồi tạo nhu cầu mới. Chỉ admin được xác nhận hồ sơ khác dùng chung số.'];})());}
async function leadDetail(id){const token=++loadId;const x=await api('/leads/'+id);if(token!==loadId)return;setActiveNavigation('leads');show(panel('Chi tiết Lead',titleRow(x.contact.name,`Lead #${id} · ${x.service}`,btn('Quay lại',()=>navigate('leads')),typeof openLeadCare==='function'?btn('Lịch sử & chăm sóc',()=>openLeadCare(id)):null,admin()?btn('Bàn giao CTV',()=>assignmentDialog('Lead',id,()=>leadDetail(id))):null,x.status!=='Converted'?btn('Chỉnh sửa',()=>editLead(x)):null,!['Converted','Lost'].includes(x.status)?btn('Ghi danh',()=>enrollForm(x),'primary'):null),kv([['Điện thoại',x.contact.phone],['Email',x.contact.email],['Khu vực',x.contact.area],['Trạng thái',status(x.status)],['CTV phụ trách',x.ownerName],['Nguồn',x.source],['Nguồn giới thiệu',x.referralSource],['Hẹn lại',date(x.followUpAt)],['Đồng ý chia sẻ',x.contact.consentAt?date(x.contact.consentAt):'Chưa ghi nhận']]),el('p','notice-box',text(x.notes))),activitiesPanel(x.activities,!['Converted','Lost'].includes(x.status)?()=>taskForm({leadId:id},()=>leadDetail(id)):null));}
async function editLead(x){await refs();formDialog('Cập nhật Lead',[select('status','Trạng thái',meta.leadStates.filter(s=>s!=='Converted'),x.status),serviceField(x.service),f('source','Nguồn','text',x.source,{required:true}),f('followUpAt','Giờ hẹn đã đặt (giờ VN)','datetime-local',local(x.followUpAt)),f('referralSource','Nguồn giới thiệu / mã tham chiếu','text',x.referralSource),f('notes','Ghi chú','textarea',x.notes,{wide:true})],async v=>{await api('/leads/'+x.id,'PUT',{...v,version:x.version});await leadDetail(x.id);});}
let contactQ='',contactPage=1;screens.contacts=async id=>{const d=await api(`/contacts?q=${encodeURIComponent(contactQ)}&page=${contactPage}`);if(id!==loadId)return;show(panel('Hồ sơ cá nhân',searchBox(contactQ,q=>{contactQ=q;contactPage=1;navigate('contacts');}),table([['Mã',r=>r.id],['Họ tên',r=>r.name],['Số điện thoại',r=>r.phone],['Email',r=>r.email],['Khu vực',r=>r.area],['Đồng ý',r=>r.consentAt?date(r.consentAt):'Chưa'],['Thao tác',r=>el('div','row',me.role!=='Coordinator'?btn('Nhu cầu mới',()=>leadForm(r)):null,btn('Ghi danh',()=>enrollForm(null,r)),me.role!=='Coordinator' && typeof contactTimeline==='function'?btn('Lịch sử',()=>contactTimeline(r)):null,admin()?btn('Sửa',()=>contactEdit(r)):null)]],d.rows),pager(d,p=>{contactPage=p;navigate('contacts');})));};
function contactEdit(x){formDialog('Cập nhật hồ sơ',[f('name','Họ tên','text',x.name,{required:true}),f('phone','Điện thoại','text',x.phone,{required:!!x.phone}),f('email','Email','email',x.email),f('area','Khu vực','text',x.area),f('consent','Đồng ý / căn cứ còn hiệu lực','checkbox',!!x.consentAt),f('consentEvidence','Căn cứ cập nhật (bắt buộc nếu đồng ý)','textarea','',{wide:true})],async v=>{await api('/contacts/'+x.id,'PUT',v);await navigate('contacts');},'Bỏ chọn đồng ý sẽ chặn đối tác truy cập hồ sơ. Không lưu CCCD hay dữ liệu sức khỏe.');}
async function enrollForm(lead=null,contact=null){await refs();const ts=templateCache.filter(t=>t.active&&(!lead||t.service===lead.service));if(!ts.length)throw new Error('Chưa có mẫu lộ trình phù hợp.');formDialog('Ghi danh học viên',[select('templateId','Mẫu lộ trình',ts.map(t=>[t.id,`${t.service} · ${t.name} v${t.version}`]),ts[0].id,false,true),partnerField(),courseField('',lead?.service),...(lead?[]:ownerField()),...(admin()?[f('tuitionAgreed','Học phí thỏa thuận (VND)','number',0),f('referralAgreed','Phí giới thiệu (VND)','number',0)]:[])],async v=>{const r=await api('/enrollments','POST',{...v,leadId:lead?.id??null,contactId:contact?.id??null,tuitionAgreed:v.tuitionAgreed||0,referralAgreed:v.referralAgreed||0});await studentDetail(r.id);},'Mẫu lộ trình được sao chép riêng. Lớp phải cùng đối tác và hạng bằng; có thể xếp lớp sau.');}
let studentQ='',studentState='',studentPage=1;screens.students=async id=>{const d=await api(`/enrollments?q=${encodeURIComponent(studentQ)}&status=${encodeURIComponent(studentState)}&page=${studentPage}`);if(id!==loadId)return;show(panel('Danh sách học viên',el('div','toolbar',searchBox(studentQ,q=>{studentQ=q;studentPage=1;navigate('students');}),filterSelect(meta.enrollmentStates,studentState,s=>{studentState=s;studentPage=1;navigate('students');}),btn('Ghi danh từ hồ sơ',()=>navigate('contacts'),'primary')),table([['Học viên',r=>btn(r.name,()=>studentDetail(r.id),'ghost')],['Điện thoại',r=>r.phone],['Hạng bằng',r=>r.service],['Đối tác',r=>r.partner],['Lớp',r=>r.course],['Trạng thái',r=>status(r.status)],['Tiến độ',r=>`${r.done}/${r.steps}`]],d.rows),pager(d,p=>{studentPage=p;navigate('students');})));};
function stepList(steps,edit){return el('div','',steps.map(s=>el('div','step',el('div','step-no '+(['Done','Skipped'].includes(s.status)?'done':''),s.position),el('div','',el('strong','',s.title),el('small','',`Dự kiến: ${date(s.dueAt)} · Hoàn thành: ${date(s.completedAt)}`),s.notes?el('small','',s.notes):null),el('div','row',status(s.status),edit?btn('Cập nhật',()=>edit(s)):null))));}
function documentsPanel(d,add,toggle){return panel('Checklist hồ sơ',add?el('div','row',btn('+ Thêm mục',add)):null,d.length?el('div','list-items',d.map(x=>el('div','row between',el('span','',x.title),el('div','row',status(x.complete?'Done':'Pending'),toggle?btn(x.complete?'Bỏ xác nhận':'Xác nhận',()=>toggle(x)):null)))):el('p','empty','Chưa có mục hồ sơ.'));}
async function studentDetail(id){const token=++loadId;const x=await api('/enrollments/'+id);if(token!==loadId)return;setActiveNavigation('students');const open=['Pending','Active'].includes(x.status);show(panel('Hồ sơ ghi danh',titleRow(x.contact.name,`HV-${String(id).padStart(6,'0')} · ${x.service}`,btn('Danh sách',()=>navigate('students')),admin()?btn('Bàn giao CTV',()=>assignmentDialog('Enrollment',id,()=>studentDetail(id))):null,open||admin()?btn('Chỉnh sửa',()=>studentEdit(x),'primary'):null,finance()?btn('Tài chính',()=>financeDetail(id)):null),kv([['Điện thoại',x.contact.phone],['Hạng bằng',x.service],['Trạng thái',status(x.status)],['CTV phụ trách',x.ownerName],['Đối tác',x.partner],['Lớp',x.course],['Bàn giao',status(x.handoverStatus)],['Ngày ghi danh',date(x.createdAt)],['Mẫu quy trình',`${x.template} v${x.templateVersion}`],['Bàn giao lúc',date(x.handoverAt)]]),x.handoverEvidence?el('p','notice-box',x.handoverEvidence):null),panel('Lộ trình học viên',el('div','row between',el('strong','',`${x.progress}% công đoạn đã xử lý`),el('span','muted small','Hoàn thành hoặc bỏ qua')),progress(x.progress),stepList(x.steps,open?s=>stepEdit(x,s):null)),documentsPanel(x.documents,open?()=>formDialog('Thêm mục hồ sơ',[f('title','Tên mục','text','',{required:true}),f('complete','Đã đầy đủ','checkbox',false)],async v=>{await api(`/enrollments/${id}/documents`,'POST',v);await studentDetail(id);}):null,open?async d=>{await api(`/enrollments/${id}/documents/${d.id}`,'PUT',{title:d.title,complete:!d.complete});await studentDetail(id);}:null),activitiesPanel(x.activities,open?()=>taskForm({enrollmentId:id},()=>studentDetail(id)):null));}
async function studentEdit(x){await refs();formDialog('Cập nhật hồ sơ',[partnerField(x.partnerId),courseField(x.courseId,x.service),select('status','Trạng thái',meta.enrollmentStates,x.status),select('handoverStatus','Bàn giao',meta.handoverStates,x.handoverStatus),f('handoverEvidence','Căn cứ bàn giao / ghi nhận đối tác','textarea',x.handoverEvidence,{wide:true})],async v=>{await api('/enrollments/'+x.id,'PUT',{...v,version:x.version});await studentDetail(x.id);},'Bàn giao yêu cầu căn cứ đồng ý còn hiệu lực trong hồ sơ cá nhân. Đổi đối tác phải đặt lại chưa bàn giao; giao dịch đã phát sinh sẽ khóa đổi đối tác.');}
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
let taskQueue = '', attributionPage = 1;

async function taskForm(ref = {}, reload = () => navigate('tasks')) {
    const kinds = me.role === 'Finance' ? ['Finance'] :
        ['FollowUp','Call','Appointment','Document','Training','Exam','Other',...(admin()?['Finance']:[])];
    const staffUsers = admin() ? (await api('/admin/users')).filter(u =>
        !u.disabled && ['Admin','Advisor','Coordinator','Finance'].includes(u.role)) : [];
    formDialog('Ghi nhận công việc',[
        f('title','Nội dung','text','',{required:true,wide:true}),
        select('kind','Loại',workChoices(kinds),kinds[0]),
        f('dueAt','Hạn hoặc giờ hẹn (giờ VN)','datetime-local'),
        ...(admin()?[select('ownerId','Người xử lý',staffUsers.map(u=>[u.id,u.displayName]),'',true)]:[]),
        f('notes','Ghi chú','textarea','',{wide:true})
    ],async values=>{
        await api('/activities','POST',{...values,...ref});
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
    const report = await api('/reports/attribution?page='+attributionPage);
    if (id!==loadId) return;
    show(panel('Đối soát CTV (thử)',el('p','notice-box','Quy công dự kiến theo lịch sử phụ trách tại thời điểm sự kiện. Chưa tính tiền hoa hồng.'),
        table([['Sự kiện',r=>workLabel(r.attribution.kind)+' · '+date(r.attribution.occurredAt)],
            ['Hồ sơ',r=>r.relatedEnrollmentId?btn('Hồ sơ #'+r.relatedEnrollmentId,()=>financeDetail(r.relatedEnrollmentId),'ghost'):
                r.attribution.leadId&&admin()?btn('Lead #'+r.attribution.leadId,()=>leadDetail(r.attribution.leadId),'ghost'):'—'],
            ['Nguồn / giới thiệu',r=>[r.attribution.source,r.attribution.referralSource].filter(Boolean).join(' · ')],
            ['Phân công',r=>r.assignment?el('details','',el('summary','','#'+r.assignment.id+' · '+text(r.ownerName)),el('p','small',date(r.assignment.at)+' · '+r.assignment.reason)):'Cần xác minh'],
            ['Thực hiện / chốt',r=>text(r.performerName)+' / '+text(r.confirmerName)],
            ['Quy công thử',r=>r.creditedName||'Cần xác minh'],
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
        ['Trạng thái',r=>el('span','status '+(r.active?'good':'bad'),r.active?'Đang hoạt động':'Ngừng hoạt động')]
    ];
    if(canManage)columns.push(['Thao tác',r=>btn('Sửa',()=>partnerForm(r))]);
    show(panel('Đơn vị ghi danh / đào tạo',
        canManage?btn('+ Thêm đối tác',()=>partnerForm(),'primary'):null,table(columns,rows)));
};
function partnerForm(x={active:true}){formDialog(x.id?'Chỉnh sửa đối tác':'Thêm đối tác',[f('name','Tên đơn vị','text',x.name,{required:true}),f('phone','Điện thoại','text',x.phone),f('address','Địa chỉ','text',x.address,{wide:true}),f('notes','Ghi chú nội bộ','textarea',x.notes,{wide:true}),f('active','Đang hoạt động','checkbox',x.active)],async v=>{await api('/partners'+(x.id?'/'+x.id:''),x.id?'PUT':'POST',v);await navigate('partners');});}
screens.courses=async id=>{const [rows,sessions]=await Promise.all([api('/courses'),api('/sessions')]);if(id!==loadId)return;show(panel('Khóa / lớp đào tạo',coord()?btn('+ Tạo lớp',()=>courseForm(),'primary'):null,table([['Lớp',r=>r.name],['Hạng bằng',r=>r.service],['Đối tác',r=>r.partner],['Bắt đầu',r=>date(r.startAt)],['Sức chứa',r=>`${r.enrolled}/${r.capacity}`],['Hoạt động',r=>status(r.active?'Active':'Cancelled')],['Thao tác',r=>coord()?el('div','row',btn('Sửa',()=>courseForm(r)),btn('+ Lịch',()=>sessionForm({courseId:r.id}))):'—']],rows)),panel('Lịch đào tạo',coord()?btn('+ Tạo lịch',()=>sessionForm(),'primary'):null,table([['Lớp',r=>r.course],['Nội dung',r=>r.title],['Bắt đầu',r=>date(r.startAt)],['Kết thúc',r=>date(r.endAt)],['Địa điểm',r=>r.location],['Thao tác',r=>coord()?btn('Sửa',()=>sessionForm(r)):'—']],sessions)));};
async function courseForm(x={active:true,capacity:20}){await refs();if(!partnerCache.some(p=>p.active))throw new Error('Tạo đối tác đang hoạt động trước.');formDialog(x.id?'Chỉnh sửa lớp':'Tạo lớp',[f('name','Tên lớp / mã lớp','text',x.name,{required:true}),serviceField(x.service),select('partnerId','Đối tác',partnerCache.filter(p=>p.active).map(p=>[p.id,p.name]),x.partnerId||partnerCache.find(p=>p.active).id,false,true),f('capacity','Số học viên tối đa','number',x.capacity,{required:true,min:1,max:10000}),f('startAt','Bắt đầu (giờ VN)','datetime-local',local(x.startAt)||vnNow(),{required:true}),f('endAt','Kết thúc dự kiến','datetime-local',local(x.endAt)),f('active','Đang nhận học viên','checkbox',x.active)],async v=>{await api('/courses'+(x.id?'/'+x.id:''),x.id?'PUT':'POST',v);await navigate('courses');});}
async function sessionForm(x={}){const rows=await api('/courses');const active=rows.filter(c=>c.active);if(!active.length)throw new Error('Chưa có lớp đang hoạt động.');formDialog(x.id?'Sửa lịch đào tạo':'Tạo lịch đào tạo',[select('courseId','Lớp',active.map(c=>[c.id,c.name]),x.courseId||active[0].id,false,true),f('title','Nội dung buổi học','text',x.title,{required:true}),f('location','Địa điểm','text',x.location,{wide:true}),f('startAt','Bắt đầu (giờ VN)','datetime-local',local(x.startAt)||vnNow(),{required:true}),f('endAt','Kết thúc (giờ VN)','datetime-local',local(x.endAt)||local(new Date(Date.now()+3600000).toISOString()),{required:true})],async v=>{await api('/sessions'+(x.id?'/'+x.id:''),x.id?'PUT':'POST',v);await navigate('courses');});}
screens.templates=async id=>{const rows=await api('/templates');if(id!==loadId)return;show(panel('Mẫu lộ trình',el('div','row',admin()?btn('+ Tạo mẫu',()=>templateForm(),'primary'):null,el('p','muted small','Tạo phiên bản mới không thay đổi lộ trình học viên cũ.')),table([['Tên',r=>r.name],['Dịch vụ',r=>r.service],['Phiên bản',r=>r.version],['Số bước',r=>r.steps.length],['Trạng thái',r=>status(r.active?'Active':'Cancelled')],['Thao tác',r=>el('div','row',btn('Xem',()=>templateView(r)),admin()&&r.active?btn('Phiên bản mới',()=>templateForm(r)):null)]],rows)));};
function templateView(x){$('#modal-title').textContent=`${x.name} · v${x.version}`;$('#modal-body').replaceChildren(el('div','list-items',x.steps.map(s=>el('div','',`${s.position}. ${s.title}`,el('p','muted small',s.dueDays===null?'Không có hạn tự động':`${s.dueDays} ngày từ ghi danh`)))));modal.showModal();}
function templateForm(old=null){formDialog(old?'Tạo phiên bản mới':'Tạo mẫu lộ trình',[f('name','Tên mẫu','text',old?.name,{required:true}),serviceField(old?.service),f('steps','Mỗi dòng: tên bước | số ngày dự kiến (tùy chọn)','textarea',old?.steps.map(s=>s.title+(s.dueDays!==null?' | '+s.dueDays:'')).join('\n')||'',{wide:true,required:true,max:12000})],async v=>{const steps=v.steps.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(s=>{const [title,days]=s.split('|');const n=days?.trim();if(n&&!/^\d+$/.test(n))throw new Error('Số ngày phải là số nguyên không âm.');return{title:title.trim(),dueDays:n?Number(n):null};});await api('/templates','POST',{name:v.name,service:v.service,steps,previousId:old?.id??null});await navigate('templates');},'Ví dụ: Kiểm tra hồ sơ | 7. Đây là mẫu nghiệp vụ, không phải lịch đào tạo theo quy định pháp luật.');}
let financeQ='',financePage=1;screens.finance=async id=>{const d=await api(`/finance?q=${encodeURIComponent(financeQ)}&page=${financePage}`);if(id!==loadId)return;const rows=d.rows;show(el('div','metrics',metric('Học phí đã thu',money(rows.reduce((a,x)=>a+x.tuitionPaid,0)),'Trang hiện tại'),metric('Học phí còn lại',money(rows.reduce((a,x)=>a+x.tuitionRemaining,0)),'Trang hiện tại','warning'),metric('Phí giới thiệu đã thu',money(rows.reduce((a,x)=>a+x.referralPaid,0)),'Trang hiện tại','green'),metric('Phí giới thiệu còn lại',money(rows.reduce((a,x)=>a+x.referralRemaining,0)),'Trang hiện tại')),panel('Học phí & đối soát',el('div','toolbar',searchBox(financeQ,q=>{financeQ=q;financePage=1;navigate('finance');}),link('Xuất sổ giao dịch CSV','/api/finance/payments.csv')),table([['Học viên',r=>btn(r.name,()=>financeDetail(r.id),'ghost')],['Hạng bằng',r=>r.service],['Đối tác',r=>r.partner],['Học phí',r=>money(r.tuitionAgreed)],['Đã thu',r=>money(r.tuitionPaid)],['Còn lại',r=>money(r.tuitionRemaining)],['Thu DKHLX',r=>money(r.tuitionDkhlx)],['Thu đối tác',r=>money(r.tuitionPartner)],['Phí giới thiệu còn',r=>money(r.referralRemaining)]],rows),pager(d,p=>{financePage=p;navigate('finance');}),el('p','notice-box','Học phí thu hộ hoặc đóng trực tiếp cho đối tác không mặc định là doanh thu DKHLX. Phí giới thiệu được theo dõi riêng.')));};
function net(rows,prefix){return rows.filter(p=>p.kind.startsWith(prefix)).reduce((sum,p)=>sum+(p.kind.endsWith('Refund')?-p.amount:p.amount),0);}
async function financeDetail(id){const token=++loadId;const x=await api('/finance/'+id);if(token!==loadId)return;setActiveNavigation('finance');const t=net(x.payments,'Tuition'),r=net(x.payments,'Referral');show(panel('Hồ sơ tài chính',titleRow(x.name,`HV #${id} · ${x.service} · ${text(x.partner)}`,btn('Danh sách tài chính',()=>navigate('finance')),btn('Thỏa thuận phí',()=>feeForm(x)),btn('+ Giao dịch',()=>paymentForm(x),'primary')),el('div','grid',panel('Học phí học viên',kv([['Thỏa thuận',money(x.tuitionAgreed)],['Thu ròng',money(t)],['Còn lại',money(x.tuitionAgreed-t)]])),panel('Phí giới thiệu',kv([['Thỏa thuận',money(x.referralAgreed)],['Thu ròng',money(r)],['Còn lại',money(x.referralAgreed-r)]])))),panel('Sổ giao dịch (không chỉnh sửa/xóa)',table([['Loại',p=>label(p.kind)],['Bên nhận',p=>label(p.recipient)],['Số tiền',p=>money(p.amount)],['Ngày giao dịch',p=>date(p.paidAt)],['Tham chiếu',p=>p.reference],['Ghi chú',p=>el('div','text-wrap',p.notes)]],x.payments),el('p','notice-box','Nếu giao dịch sai, ghi nhận nghiệp vụ hoàn/đảo tương ứng theo quy trình được duyệt. Không tự động xác nhận chuyển khoản ngân hàng.')));}
function feeForm(x){formDialog('Thỏa thuận phí',[f('tuitionAgreed','Tổng học phí (VND)','number',x.tuitionAgreed,{required:true}),f('referralAgreed','Phí giới thiệu (VND)','number',x.referralAgreed,{required:true})],async v=>{await api(`/finance/${x.id}/fees`,'PUT',{...v,version:x.version});await financeDetail(x.id);});}
function paymentForm(x){const operationId=crypto.randomUUID();formDialog('Ghi nhận giao dịch',[select('kind','Loại',meta.paymentKinds,'TuitionReceipt'),select('recipient','Bên nhận',['DKHLX','Partner'],'DKHLX'),f('amount','Số tiền (VND)','number',0,{required:true,min:1}),f('paidAt','Ngày giao dịch (giờ VN)','datetime-local',vnNow(),{required:true}),f('reference','Mã chứng từ / giao dịch','text','',{wide:true}),f('notes','Ghi chú','textarea','',{wide:true})],async v=>{await api('/finance/payments','POST',{...v,enrollmentId:x.id,operationId});await financeDetail(x.id);},'Đối chiếu chứng từ trước khi ghi nhận. Khoản thu không vượt thỏa thuận và khoản hoàn không vượt số thu ròng.');}
screens.calendar=async id=>{const d=await api('/calendar/status');if(id!==loadId)return;show(panel('Lịch & Google Calendar',el('p','notice-box','Xuất ICS gồm lịch công việc và đào tạo từ 7 ngày trước trở đi. Tiêu đề chỉ dùng mã công việc, không gửi tên hay số điện thoại.'),el('div','row',link('Tải lịch ICS','/api/calendar/export.ics'),admin()?btn('Đẩy lên Google Calendar',async()=>{if(!confirm('Đẩy các lịch đang hoạt động lên Google Calendar đã cấu hình?'))return;const r=await api('/calendar/publish','POST');notice(`Đã đẩy ${r.published}, lỗi ${r.failed}. ${r.message}`,r.failed>0);},'primary'):null),el('p','muted',d.configured?'Đã có cấu hình OAuth (chưa xác minh kết nối).':'Chưa cấu hình OAuth; vẫn có thể tải ICS.'),el('p','muted small','Đồng bộ một chiều thủ công; không tự xóa sự kiện cũ. Không yêu cầu API AI.')));};
function parseCsv(text){const out=[];let row=[],v='',quoted=false;const src=text.replace(/^\uFEFF/,'');for(let i=0;i<src.length;i++){const c=src[i];if(quoted){if(c==='"'&&src[i+1]==='"'){v+='"';i++;}else if(c==='"')quoted=false;else v+=c;}else if(c==='"'&&v==='')quoted=true;else if(c===','){row.push(v);v='';}else if(c==='\r'||c==='\n'){if(c==='\r'&&src[i+1]==='\n')i++;row.push(v);if(row.some(x=>x.trim()))out.push(row);row=[];v='';}else v+=c;}if(quoted)throw new Error('CSV có dấu nháy chưa đóng.');row.push(v);if(row.some(x=>x.trim()))out.push(row);return out;}
screens.import=async id=>{let rows=null;const input=el('input','');input.type='file';input.accept='.csv,text/csv';const results=el('div','');const apply=btn('Xác nhận nhập',async()=>{if(!rows||!confirm(`Nhập ${rows.length} Lead đã kiểm tra?`))return;const r=await api('/reports/import-leads','POST',{rows,dryRun:false});rows=null;apply.disabled=true;results.textContent=`Đã nhập ${r.imported} Lead.`;notice('Import thành công.');},'primary');apply.disabled=true;const preview=btn('Xem trước (dry-run)',async()=>{rows=null;apply.disabled=true;const file=input.files[0];if(!file)throw new Error('Chọn CSV.');if(file.size>700000)throw new Error('Tệp quá lớn, chia nhỏ.');const a=parseCsv(await file.text());if(a.length<2)throw new Error('CSV chưa có dữ liệu.');const headers=a.shift().map(s=>s.trim());if(!['name','phone','service','source'].every(s=>headers.includes(s)))throw new Error('Thiếu cột bắt buộc: name, phone, service, source.');const candidate=a.map(values=>{const r=Object.fromEntries(headers.map((h,i)=>[h,values[i]||'']));return {name:r.name,phone:r.phone,email:r.email||'',area:r.area||'',service:r.service,source:r.source,campaign:r.campaign||'',notes:r.notes||'',consent:false};});const r=await api('/reports/import-leads','POST',{rows:candidate,dryRun:true});results.replaceChildren(el('p','notice-box',`${r.valid} hợp lệ · ${r.invalid} lỗi. Chưa ghi dữ liệu.`),table([['Dòng',x=>x.row],['Kết quả',x=>x.ok?'Hợp lệ':'Lỗi'],['Chi tiết',x=>x.message]],r.rows));if(!r.invalid){rows=candidate;apply.disabled=false;}});input.addEventListener('change',()=>{rows=null;apply.disabled=true;results.textContent='';});show(panel('Import Lead (CSV)',el('p','notice-box','Tối đa 200 dòng. Cột bắt buộc: name,phone,service,source. Cột tùy chọn: email,area,campaign,notes. Lưu CSV UTF-8. Không tự ghi nhận consent.'),input,el('div','row',preview,apply),results),panel('Xuất dữ liệu',el('div','row',link('Lead CSV','/api/reports/leads.csv'),link('Học viên CSV','/api/reports/enrollments.csv'),link('Giao dịch CSV','/api/finance/payments.csv')),el('p','muted small','CSV mở được bằng Excel. Bảo quản dữ liệu xuất theo quy định nội bộ.')));};
screens.users=async id=>{const rows=await api('/admin/users');if(id!==loadId)return;show(panel('Quản lý tài khoản',btn('+ Tạo tài khoản',()=>userForm(),'primary'),table([['Tài khoản',r=>r.userName],['Tên',r=>r.displayName],['Vai trò',r=>label(r.role)],['Liên kết',r=>r.contactId?`Cá nhân #${r.contactId}`:r.partnerId?`Đối tác #${r.partnerId}`:'—'],['Trạng thái',r=>status(r.disabled?'Cancelled':'Active')],['Thao tác',r=>r.id===me.id?'Tài khoản hiện tại':el('div','row',btn(r.disabled?'Mở khóa':'Vô hiệu hóa',async()=>{if(!confirm('Xác nhận thay đổi trạng thái tài khoản?'))return;await api(`/admin/users/${encodeURIComponent(r.id)}/${r.disabled?'enable':'disable'}`,'POST');await navigate('users');}),btn('Đặt mật khẩu',()=>passwordReset(r)))]],rows)));};
async function userForm(){await refs();formDialog('Tạo tài khoản',[f('username','Tên đăng nhập','text','',{required:true}),f('displayName','Tên hiển thị','text','',{required:true}),f('password','Mật khẩu tạm (tối thiểu 12 ký tự)','password','',{required:true,wide:true}),select('role','Vai trò',['Advisor','Coordinator','Finance','Student','Partner','Admin'],'Advisor'),f('contactId','Mã hồ sơ cá nhân (chỉ Student)','number','',{min:1}),select('partnerId','Đơn vị (chỉ Partner)',partnerCache.filter(p=>p.active).map(p=>[p.id,p.name]),'',true,true)],async v=>{await api('/admin/users','POST',v);await navigate('users');},'Tài khoản Student liên kết mã ở Hồ sơ cá nhân. Partner liên kết đơn vị. Cấp quyền theo nhu cầu và gửi mật khẩu qua kênh an toàn.');}
function passwordReset(r){formDialog(`Đặt mật khẩu: ${r.displayName}`,[f('password','Mật khẩu mới','password','',{required:true,wide:true})],async v=>{await api(`/admin/users/${encodeURIComponent(r.id)}/reset-password`,'POST',v);await navigate('users');});}
let auditPage=1;screens.audit=async id=>{const d=await api('/admin/audit?page='+auditPage);if(id!==loadId)return;show(panel('Nhật ký thao tác',table([['Thời gian',r=>date(r.at)],['Người thực hiện',r=>r.actorId],['Hành động',r=>r.action],['Đối tượng',r=>r.entity],['Mã',r=>r.recordId]],d.rows),pager(d,p=>{auditPage=p;navigate('audit');})));};
screens.portal=async id=>{const rows=await api('/portal/enrollments');if(id!==loadId)return;show(panel(me.role==='Student'?'Các lần ghi danh của tôi':'Học viên đã bàn giao',rows.length?el('div','grid',rows.map(r=>el('div','panel stack',el('div','row between',el('strong','',r.name),status(r.status)),el('p','muted',r.service+' · '+text(r.course)),el('strong','',`${r.progress}% công đoạn đã xử lý`),progress(r.progress),me.role==='Partner'?status(r.handoverStatus):null,btn('Xem chi tiết',()=>portalDetail(r.id),'primary')))):el('p','empty','Chưa có hồ sơ được liên kết hoặc bàn giao hợp lệ.')));};
async function portalDetail(id){const token=++loadId;const x=await api('/portal/enrollments/'+id);if(token!==loadId)return;const isPartner=me.role==='Partner',open=['Pending','Active'].includes(x.status);const actions=[btn('Quay lại',()=>navigate('portal'))];if(isPartner&&open&&x.handoverStatus==='Sent'){actions.push(btn('Tiếp nhận',async()=>{await api(`/portal/enrollments/${id}/handover`,'PUT',{status:'Accepted',version:x.version});await portalDetail(id);},'primary'),btn('Từ chối',async()=>{if(!confirm('Từ chối hồ sơ này?'))return;await api(`/portal/enrollments/${id}/handover`,'PUT',{status:'Rejected',version:x.version});await navigate('portal');}));}show(panel('Thông tin ghi danh',titleRow(x.name,`HV #${id} · ${x.service}`,...actions),kv([['Trạng thái',status(x.status)],['Lớp',x.course],...(isPartner?[['Điện thoại',x.phone],['Bàn giao',status(x.handoverStatus)]]:[['Đối tác',x.partner]])]),el('strong','',`${x.progress}% công đoạn đã xử lý`),progress(x.progress)),panel('Lộ trình',stepList(x.steps,isPartner&&open&&x.handoverStatus==='Accepted'?s=>formDialog(s.title,[select('status','Trạng thái',['Pending','InProgress','Done','Blocked'],s.status==='Skipped'?'Done':s.status)],async v=>{await api(`/portal/enrollments/${id}/steps/${s.id}`,'PUT',{...v,version:s.version});await portalDetail(id);}):null)),documentsPanel(x.documents),panel('Lịch đào tạo',table([['Nội dung',r=>r.title],['Bắt đầu',r=>date(r.startAt)],['Kết thúc',r=>date(r.endAt)],['Địa điểm',r=>r.location]],x.sessions)),...(!isPartner?[panel('Học phí',kv([['Thỏa thuận',money(x.tuitionAgreed)],['Đã đóng ròng',money(x.tuitionPaid)],['Còn lại',money(x.tuitionAgreed-x.tuitionPaid)]]),table([['Loại',p=>label(p.kind)],['Bên nhận',p=>label(p.recipient)],['Số tiền',p=>money(p.amount)],['Ngày',p=>date(p.paidAt)]],x.payments))]:[]));}
$('#modal-close').addEventListener('click',()=>modal.close());$('#menu-toggle').addEventListener('click',()=>{$('#menu-toggle').setAttribute('aria-expanded',String($('#sidebar').classList.toggle('open')));});$('#change-password').addEventListener('click',()=>formDialog('Đổi mật khẩu',[f('current','Mật khẩu hiện tại','password','',{required:true,wide:true}),f('new','Mật khẩu mới (ít nhất 12 ký tự)','password','',{required:true,wide:true})],async v=>{await api('/me/change-password','POST',v);location.reload();}));
if (typeof registerCustomerChannels === 'function') registerCustomerChannels();
if (typeof registerGuide === 'function') registerGuide();
(async function init(){try{me=await api('/me');if(!portal())meta=await api('/meta');$('#profile').textContent=me.displayName;$('#role-label').textContent=label(me.role);const visible=menu.filter(x=>x[3].includes(me.role));$('#navigation').replaceChildren(el('span','nav-group',portal()?'Cổng thông tin':'Không gian quản lý'),...visible.map(x=>{const b=btn(x[1],()=>navigate(x[0]));b.replaceChildren(el('span','nav-icon',x[2]),el('span','',x[1]));b.dataset.view=x[0];b.setAttribute('aria-label',x[1]);return b;}));if(visible.length)await navigate(visible[0][0]);else show(panel('Chưa có quyền truy cập'));}catch(e){show(panel('Không thể khởi động',el('p','error',e.message)));}})();
