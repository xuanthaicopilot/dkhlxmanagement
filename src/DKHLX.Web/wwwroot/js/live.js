'use strict';

const careProviders = ['TikTok','Zalo OA','Website','SMS','Email','Điện thoại'];
const careGrades = ['Unqualified','Cold','Warm','Hot','ReadyToRegister','NotInterested'];

function registerCustomerChannels() {
    Object.assign(L, { Unqualified:'Chưa xác định', Cold:'Ít quan tâm', Warm:'Đang quan tâm', Hot:'Lead nóng', ReadyToRegister:'Sẵn sàng ghi danh',
        NotInterested:'Chưa có nhu cầu', Sandbox:'Dữ liệu thử', ApprovedImport:'Nhập được phép', Disabled:'Đang tắt', Granted:'Đã đồng ý', Withdrawn:'Đã từ chối',
        Consultation:'Tư vấn', Marketing:'Quảng cáo', AwaitingApproval:'Chờ duyệt', Approved:'Đã duyệt', Received:'Đã nhận', Processed:'Đã xử lý',
        DeadLetter:'Cần xử lý lỗi', DryRun:'Chạy thử', ApprovalRequired:'Cần duyệt', Automatic:'Tự động', Manual:'Thủ công', TaskCreated:'Đã tạo việc',
        LeadCreated:'Có Lead mới', LiveCommentReceived:'Có bình luận', MessageReceived:'Có tin đến', PhoneNumberCaptured:'Nhận được SĐT',
        ConsentGranted:'Khách đồng ý', ConsentWithdrawn:'Khách từ chối', MissingPhone:'Chưa có SĐT', HasPhone:'Có SĐT', Always:'Mọi trường hợp',
        LIVE:'TikTok LIVE', Care:'Chăm sóc', Activity:'Công việc', Message:'Tin nhắn', Enrollment:'Ghi danh', Automation:'Tự động hóa' });
    menu.push(['live','TikTok LIVE','◉',['Admin']],['inbox','Hộp thư','✉',['Admin','Advisor']],
        ['automation','Tự động hóa','↻',['Admin']],['integrations','Ứng dụng tích hợp','⇄',['Admin']],['conversion','Hiệu quả LIVE','▥',['Admin']]);
    Object.assign(screens, {live:liveScreen, inbox:inboxScreen, automation:automationScreen, integrations:integrationScreen, conversion:analyticsScreen});
}

function leadCheckbox(lead) {
    const box=el('input'); box.type='checkbox'; box.dataset.lead=lead.id; box.setAttribute('aria-label','Chọn '+lead.name);
    return box;
}

function leadViewTools(rows) {
    const key='dkhlx.leadView.'+me.id;
    const yesNo=[['yes','Có'],['no','Chưa']];
    const choose=(name,title,choices)=>select(name,title,choices,leadFilters[name]||'',true);
    return el('div','row care-tools',
        btn('Bộ lọc',()=>formDialog('Lọc Lead',[
            choose('phone','Điện thoại',[['yes','Có số'],['no','Chưa có số'],['review','Cần xác minh']]),
            choose('permission','Quyền tư vấn',['Granted',['Unknown','Chưa xác nhận'],'Withdrawn']),
            choose('provider','Kênh xét quyền',careProviders),choose('grade','Phân loại',careGrades),
            choose('consulted','Đã tư vấn',yesNo),choose('messaging','Tin nhắn',[['sent','Đã gửi'],['none','Chưa gửi'],['waiting','Chờ phản hồi'],['replied','Đã phản hồi']]),
            choose('returning','Khách quay lại',[['yes','Có']]),choose('enrolled','Đã ghi danh',[['yes','Có']]),
            choose('service','Hạng bằng',meta.services),f('source','Nguồn','text',leadFilters.source),f('area','Khu vực','text',leadFilters.area),
            f('session','Mã phiên LIVE','number',leadFilters.session),f('owner','Mã nhân viên','text',leadFilters.owner),
            f('from','Tạo từ','datetime-local',local(leadFilters.from)),f('to','Đến','datetime-local',local(leadFilters.to)),
            choose('sla','Theo dõi SLA',[['overdue','Quá hạn theo dõi']]),choose('sort','Sắp xếp',[['score','Điểm cao trước'],['oldest','Cũ nhất'],['name','Tên A–Z'],['followup','Ngày hẹn']])
        ],async v=>{leadFilters=Object.fromEntries(Object.entries(v).filter(([,value])=>value));leadPage=1;await navigate('leads');},'',{submitLabel:'Áp dụng',quiet:true})),
        btn('Lưu bộ lọc',()=>{localStorage.setItem(key,JSON.stringify({filters:leadFilters,status:leadState}));notice('Đã lưu bộ lọc trên trình duyệt này.');}),
        localStorage.getItem(key)?btn('Dùng bộ lọc đã lưu',async()=>{const saved=JSON.parse(localStorage.getItem(key));leadFilters=saved.filters;leadState=saved.status;leadPage=1;await navigate('leads');}):null,
        Object.keys(leadFilters).length?btn('Xóa bộ lọc',async()=>{leadFilters={};leadPage=1;await navigate('leads');}):null,
        admin()?btn('Xuất CSV theo bộ lọc',()=>officeCsv('/reports/leads.csv?'+new URLSearchParams({...leadFilters,q:leadQuery,status:leadState}),'leads.csv')):null,
        !board && rows.length?btn('Tạo việc cho Lead đã chọn',()=>{
            const selected=Array.from(content.querySelectorAll('input[data-lead]:checked'),x=>rows.find(r=>String(r.id)===x.dataset.lead));
            if(!selected.length)throw Error('Hãy chọn ít nhất một Lead.');
            const key=crypto.randomUUID();
            formDialog('Tạo việc cho '+selected.length+' Lead',[f('title','Nội dung công việc','text','',{required:true})],
                async v=>api('/leads/bulk-tasks','POST',{...v,idempotencyKey:key,items:selected.map(r=>({id:r.id,version:r.version}))}));
        }):null);
}

function morePages(page,rows,size,reload) {
    const back=btn('Trang trước',()=>reload(page-1));back.disabled=page<=1;
    const next=btn('Trang sau',()=>reload(page+1));next.disabled=rows.length<size;
    return el('div','pagination',back,el('span','muted','Trang '+page),next);
}
function copyText(text) { return navigator.clipboard.writeText(text).then(()=>notice('Đã sao chép.')); }
function channelForm() {
    formDialog('Thêm kênh TikTok',[f('channelExternalId','ID kênh ổn định','text','',{required:true}),f('username','Username','text','',{required:true}),
        f('displayName','Tên hiển thị','text','',{required:true})],async v=>{await api('/live/channels','POST',v);await navigate('live');});
}
let sessionPage=1;
let liveRefresh;
let directPoll;
function liveBadge(st) {
    const s = st?.status || 'idle';
    const uid = st?.uniqueId ? '@' + st.uniqueId : '';
    const map = {
        idle: ['', 'Chưa kết nối'],
        connecting: ['blue', `Đang kết nối ${uid}…`],
        connected: ['good', `● Đang live ${uid}`],
        disconnected: ['warn', `Mất kết nối ${uid}, đang thử lại…`],
        error: ['bad', `Lỗi: ${st?.error || 'không kết nối được'}`]
    };
    const [cls, msg] = map[s] || ['', s];
    return el('span', 'status ' + cls, msg);
}
function refreshWhileViewing(token, reload) {
    clearTimeout(liveRefresh);
    liveRefresh=setTimeout(async()=>{
        if(token!==loadId)return;
        if(document.hidden || modal.open || content.contains(document.activeElement)) {
            refreshWhileViewing(token,reload);
            return;
        }
        try { await reload(); } catch(e) { if(token===loadId)notice(e.message,true); }
    },10000);
}
function pollDirectStatus(token, badgeWrap, logWrap, initialStatus) {
    clearTimeout(directPoll);
    let lastStatus = initialStatus;
    const tick = async () => {
        if (token !== loadId) return;
        if (!document.hidden && !modal.open) {
            try {
                const st = await api('/live/direct-status');
                if (token !== loadId) return;
                badgeWrap.replaceChildren(liveBadge(st.active));
                if (logWrap) {
                    logWrap.hidden = !st.logs?.length;
                    logWrap.textContent = (st.logs || []).slice(-8).join('\n');
                }
                const nextStatus = st.active?.status || 'idle';
                if (nextStatus !== lastStatus && (nextStatus === 'connected' || lastStatus === 'connected') && !content.contains(document.activeElement)) {
                    await liveScreen(token);
                    return;
                }
                lastStatus = nextStatus;
            } catch {}
        }
        directPoll = setTimeout(tick, 2000);
    };
    directPoll = setTimeout(tick, 2000);
}
async function liveScreen(token) {
    clearTimeout(directPoll);
    const [channels,sessions,info,direct]=await Promise.all([api('/live/channels'),api('/live/sessions?page='+sessionPage),api('/integrations/status'),api('/live/direct-status')]);
    if(token!==loadId)return;
    const key = 'dkhlx.lastLiveChannel';
    const uidInput = el('input', '');
    uidInput.type = 'text';
    uidInput.placeholder = 'tên kênh TikTok (không cần @, hoặc dán link)';
    uidInput.setAttribute('aria-label', 'Tên kênh TikTok LIVE');
    uidInput.value = direct.active?.uniqueId || localStorage.getItem(key) || '';
    const connectBtn = el('button', 'primary', 'Kết nối');
    connectBtn.type = 'submit';
    connectBtn.disabled = info.mode === 'Disabled';
    const disconnectBtn = btn('Ngắt', async () => {
        const target = uidInput.value.trim() || direct.active?.uniqueId || '';
        await api('/live/disconnect', 'POST', { uniqueId: target || null });
        notice('Đã ngắt kết nối TikTok LIVE.');
        await liveScreen(token);
    });
    const badgeWrap = el('span', '', liveBadge(direct.active));
    const connectForm = el('form', 'live-connect-form', uidInput, connectBtn, disconnectBtn, badgeWrap);
    connectForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (connectBtn.disabled) return;
        const raw = uidInput.value.trim();
        if (!raw) { notice('Nhập @username hoặc link kênh TikTok LIVE.', true); return; }
        connectBtn.disabled = true;
        try {
            const res = await api('/live/connect', 'POST', { uniqueId: raw });
            localStorage.setItem(key, res.uniqueId);
            uidInput.value = res.uniqueId;
            notice(`Đang kết nối tới @${res.uniqueId}…`);
            await liveScreen(token);
        } catch (e) {
            notice(e.message, true);
        } finally {
            connectBtn.disabled = info.mode === 'Disabled';
        }
    });
    const logBox = el('div', 'live-log', (direct.logs || []).slice(-8).join('\n'));
    logBox.hidden = !direct.logs?.length;
    const channelState = c => direct.channels?.find(x => x.channelId === c.id || x.uniqueId === c.username.toLowerCase());

    show(el('div','metrics',metric('Kênh nhận sự kiện',channels.filter(c=>c.enabled).length),metric('Đang chờ xử lý',info.pending),
        metric('Sự kiện lỗi',info.failed),metric('Nguồn tiếp nhận',label(info.mode))),
        panel('Kết nối TikTok LIVE',
            connectForm,
            el('p', 'muted small', info.mode === 'Disabled'
                ? 'Nguồn tiếp nhận đang tắt (Live:Mode = Disabled). Bật Sandbox hoặc ApprovedImport trước khi kết nối.'
                : 'Đang live mới kết nối được. Hệ thống tự kết nối lại khi mất mạng / mở lại.'),
            logBox),
        panel('Kênh TikTok',el('div','row',btn('Thêm kênh',channelForm,'primary'),btn('Làm mới',()=>navigate('live')),
            btn('Hướng dẫn kết nối',()=>openGuide('connector')),
            info.mode!=='Disabled' && channels.some(x=>x.enabled)?btn('Nhập tệp JSON',()=>importFile(channels)):null),
            table([['Kênh',c=>c.displayName],['Username',c=>c.username],['Nhận gần nhất',c=>date(c.lastReceivedAt)],
                ['Trạng thái LIVE',c=>liveBadge(channelState(c))],
                ['Tiếp nhận',c=>el('div','row',
                    btn(c.enabled?'Dừng nhận':'Cho phép nhận',async()=>{
                        await api('/live/channels/'+c.id,'PUT',{enabled:!c.enabled});await navigate('live');
                    }),
                    info.mode!=='Disabled'
                        ? (['connected','connecting','disconnected'].includes(channelState(c)?.status)
                            ? btn('Ngắt',async()=>{await api('/live/disconnect','POST',{uniqueId:c.username});await liveScreen(token);})
                            : btn('Kết nối',async()=>{await api('/live/connect','POST',{uniqueId:c.username});localStorage.setItem(key,c.username);await liveScreen(token);}))
                        : null,
                    btn('Xóa kết nối',async()=>{
                        if(!confirm('Xóa kết nối @'+c.username+'? Kênh sẽ ngừng nhận sự kiện và các phiên cũ vẫn xem được.'))return;
                        await api('/live/channels/'+c.id,'DELETE');
                        const stored=localStorage.getItem(key)?.trim().toLowerCase();
                        if(stored===c.username.toLowerCase() || stored===channelState(c)?.uniqueId || stored===c.channelExternalId.toLowerCase())localStorage.removeItem(key);
                        await navigate('live');
                        notice('Đã xóa kết nối TikTok.');
                    }))]],channels)),
        panel('Phiên LIVE',table([['Phòng',s=>btn(s.externalRoomId,()=>sessionDetail(s.id))],['Kênh',s=>s.channelName],
            ['Bắt đầu',s=>date(s.startedAt)],['Kết thúc',s=>{const c=channels.find(x=>x.id===s.liveChannelId),state=c?channelState(c)?.status:null;return s.endedAt?date(s.endedAt):state==='connected'?'Đang thu bình luận':state==='disconnected'?'Gián đoạn kết nối':'Chưa ghi nhận kết thúc';}],['Thời lượng',s=>Math.max(0,Math.floor(((dt(s.endedAt)||new Date())-dt(s.startedAt))/60000))+' phút'],['Bình luận',s=>s.comments],['Khách',s=>s.contacts],['Lead mới',s=>s.newLeads]],sessions),
            morePages(sessionPage,sessions,30,async p=>{sessionPage=p;await navigate('live');})));
    pollDirectStatus(token, badgeWrap, logBox, direct.active?.status || 'idle');
    refreshWhileViewing(token,()=>liveScreen(token));
}
function importFile(channels) {
    const file=el('input');file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','Tệp sự kiện JSON');
    const [labelNode,channel]=fieldNode(select('channel','Kênh nhận',channels.filter(c=>c.enabled).map(c=>[c.id,c.displayName]),channels.find(c=>c.enabled).id));
    const feedback=el('p','error');feedback.setAttribute('role','alert');
    $('#modal-title').textContent='Nhập sự kiện LIVE';
    $('#modal-body').replaceChildren(labelNode,file,el('p','muted','Tệp JSON gồm externalRoomId, startedAt và events. Mỗi tệp tối đa 100 sự kiện.'),feedback,btn('Nhập vào hàng đợi',async()=>{
        try {
            const f=file.files[0];if(!f || f.size>512000)throw Error('Chọn tệp JSON nhỏ hơn 500 KB.');
            const data=JSON.parse(await f.text());const r=await api('/live/import','POST',{...data,clientChannelId:Number(channel.value)});
            modal.close();await sessionDetail(r.id);
            const ignored=r.result.ignored?' · Bỏ qua '+r.result.ignored:'';
            notice('Đã nhận '+r.result.accepted+' bình luận · Trùng '+r.result.duplicates+ignored);
        } catch(e){feedback.textContent=e.message;}
    },'primary'));modal.showModal();
}
async function sessionDetail(id,page=1) {
    const token=++loadId;const d=await api('/live/sessions/'+id+'?page='+page);if(token!==loadId)return;
    setActiveNavigation('live');pushRoute('live',id);
    show(panel('Phiên '+d.session.externalRoomId,el('div','row',btn('Danh sách phiên',()=>navigate('live')),btn('Làm mới',()=>sessionDetail(id,page)),
        btn('Lead trong phiên',async()=>{leadFilters={session:id};leadPage=1;await navigate('leads');})),
        kv([['Bình luận',d.comments],['Đang chờ',d.pending],['Lỗi',d.failed]]),
        d.gaps?.length?panel('Khoảng gián đoạn đã ghi nhận',table([['Từ',r=>date(r.startedAt)],['Đến',r=>date(r.endedAt)]],d.gaps)):null,
        table([['Thời điểm',r=>date(r.occurredAt)],['Khách',r=>r.leadId?btn(r.displayName||'Mở Lead',()=>openLeadCare(r.leadId)):r.displayName],
            ['Bình luận',r=>r.content],['Nhận diện nhu cầu',r=>r.reason],['Xử lý',r=>r.state==='DeadLetter'?btn('Thử lại',async()=>{await api('/live/interactions/'+r.id+'/retry','POST');await sessionDetail(id,page);}):
                r.answered?'Đã trả lời':r.state==='Processed'?btn('Đánh dấu đã trả lời',async()=>{await api('/live/interactions/'+r.id+'/answered','POST');await sessionDetail(id,page);}):label(r.state)]],d.rows),
        morePages(page,d.rows,50,p=>sessionDetail(id,p))));
    if(!d.session.endedAt || d.pending)refreshWhileViewing(token,()=>sessionDetail(id,page));
}
async function integrationScreen(token) {
    const [s,channels]=await Promise.all([api('/integrations/status'),api('/live/channels')]);if(token!==loadId)return;
    const secret=el('div','');secret.setAttribute('aria-live','polite');
    function reveal(value) { secret.replaceChildren(panel('Credential mới · chỉ hiển thị lần này',el('code','credential',value),btn('Sao chép credential',()=>copyText(value)),btn('Đóng',()=>secret.replaceChildren()))); }
    show(panel('Ứng dụng tích hợp',kv([['Chế độ tiếp nhận',label(s.mode)],['TikTok Messaging / Zalo OA','Gửi tin đang tắt']]),
        el('div','row',btn('Tạo ứng dụng',()=>{
            if(!channels.length)throw Error('Thêm kênh trong TikTok LIVE trước.');
            formDialog('Cấp quyền ứng dụng',[f('name','Tên ứng dụng','text','',{required:true}),select('channelId','Giới hạn kênh',channels.map(c=>[c.id,c.displayName]),channels[0].id,false,true),
                f('days','Thời hạn (ngày)','number',30,{min:1,max:365,required:true}),f('live','Ghi sự kiện LIVE','checkbox'),f('messages','Ghi tin nhắn đến','checkbox'),f('status','Đọc trạng thái','checkbox')],
                async v=>{const scopes=[v.live&&'live.events.write',v.messages&&'messaging.events.write',v.status&&'integration.status.read'].filter(Boolean);
                    const r=await api('/integrations/clients','POST',{...v,scopes});reveal(r.token);});
        },'primary'),btn('Làm mới',()=>navigate('integrations')),
            btn('Hướng dẫn kết nối',()=>openGuide('connector')),
            link('Tải bộ kết nối Windows','/api/integrations/connector-kit')),secret,
        table([['Ứng dụng',c=>c.name],['Scope',c=>c.scopes],['Hết hạn',c=>date(c.expiresAt)],['Lần cuối',c=>date(c.lastUsedAt)],
            ['Trạng thái',c=>c.enabled?'Có hiệu lực':'Đã tắt'],['Thao tác',c=>c.enabled?el('div','row',btn('Đổi khóa',async()=>{if(confirm('Đổi khóa và thu hồi khóa cũ?'))reveal((await api('/integrations/clients/'+c.id+'/rotate','POST')).token);}),
                btn('Thu hồi',async()=>{if(confirm('Thu hồi credential của ứng dụng này?')){await api('/integrations/clients/'+c.id+'/revoke','POST');await navigate('integrations');}})):null]],s.clients)));
}
let inboxSearch='',inboxProvider='',inboxState='',inboxPage=1;
async function inboxScreen(token) {
    const params=new URLSearchParams({page:inboxPage});if(inboxSearch)params.set('q',inboxSearch);if(inboxProvider)params.set('provider',inboxProvider);if(inboxState)params.set('state',inboxState);
    const rows=await api('/conversations?'+params);if(token!==loadId)return;
    show(panel('Hội thoại',el('div','row',searchBox(inboxSearch,async q=>{inboxSearch=q;inboxPage=1;await navigate('inbox');},'Tìm khách hàng'),
        btn('Lọc hội thoại',()=>formDialog('Lọc hội thoại',[select('provider','Kênh',careProviders,inboxProvider,true),select('state','Trạng thái',[['Unread','Chưa đọc'],['Paused','Nhân viên tiếp quản']],inboxState,true)],
            async v=>{inboxState=v.state;inboxProvider=v.provider;inboxPage=1;await navigate('inbox');})),admin()?btn('Liên kết hội thoại',()=>bindThread()):null),
        table([['Khách hàng',c=>btn(c.name,()=>messagesScreen(c.id))],['Kênh',c=>c.provider],['Tin gần nhất',c=>date(c.lastMessageAt)],['Trạng thái',c=>c.unread?'Chưa đọc':'Đã đọc']],rows),
        morePages(inboxPage,rows,50,async p=>{inboxPage=p;await navigate('inbox');})));
}
async function bindThread(leadId) {
    const channels=await api('/live/channels');if(!channels.length)throw Error('Thêm kênh ở TikTok LIVE trước.');
    formDialog('Liên kết hội thoại đã xác minh',[f('leadId','Mã Lead','number',leadId,{min:1,required:true}),select('channelId','Kênh của ứng dụng',channels.map(c=>[c.id,c.displayName]),channels[0].id,false,true),
        select('provider','Nền tảng',careProviders,'TikTok'),f('externalId','ID hội thoại từ nền tảng','text','',{required:true}),f('evidence','Bằng chứng xác minh đúng khách','textarea','',{required:true,wide:true})],
        async v=>{const r=await api('/conversations','POST',v);await messagesScreen(r.id);});
}
async function messagesScreen(id,page=1) {
    const token=++loadId;const d=await api('/conversations/'+id+'/messages?page='+page);if(token!==loadId)return;
    setActiveNavigation('inbox');
    const sendDraft=()=>{const key=crypto.randomUUID();formDialog('Soạn bản nháp',[f('content','Nội dung','textarea','Bạn muốn được tư vấn về hạng bằng và khu vực nào? Nếu thuận tiện, bạn có thể để lại số điện thoại trong tin nhắn riêng.',{required:true,wide:true})],
        async v=>{await api('/conversations/'+id+'/messages/draft','POST',{...v,idempotencyKey:key});await messagesScreen(id);},'Bản nháp chờ nhân viên duyệt. Kênh gửi hiện đang tắt.');};
    show(panel('Hội thoại '+d.provider,el('div','row',btn('Hộp thư',()=>navigate('inbox')),btn('Mở Lead',()=>openLeadCare(d.leadId)),btn('Soạn nháp',sendDraft,'primary'),
        d.unread?btn('Đánh dấu đã đọc',async()=>{await api('/conversations/'+id+'/state/read','POST');await messagesScreen(id);}):null,
        !d.paused?btn('Nhân viên tiếp quản',async()=>{await api('/conversations/'+id+'/state/takeover','POST');await messagesScreen(id);}):status('Manual')),
        table([['Thời gian',r=>date(r.at)],['Từ',r=>r.direction==='Inbound'?'Khách hàng':'Nhân viên'],['Nội dung',r=>r.content],['Trạng thái',r=>label(r.state)],
            ['Thao tác',r=>el('div','row',r.direction==='Outbound' && r.state==='Approved'?btn('Sao chép',()=>copyText(r.content)):null,
                r.state==='AwaitingApproval'?btn('Duyệt',async()=>{await api('/conversations/'+id+'/messages/'+r.id+'/approve','POST');await messagesScreen(id);}):null,
                ['Review','SelfReported'].includes(r.phoneReview)?btn('Xác minh SĐT',()=>formDialog('Xác minh số của khách',[f('phone','Số điện thoại','text','',{required:true}),f('evidence','Căn cứ xác minh','text','',{required:true})],
                    async v=>{await api('/conversations/'+id+'/messages/'+r.id+'/phone','POST',v);await messagesScreen(id);})):null)]],d.rows),morePages(page,d.rows,50,p=>messagesScreen(id,p))));
}
async function contactTimeline(contact,page=1) {
    const token=++loadId;const rows=await api('/contacts/'+contact.id+'/interactions?page='+page);
    if(token!==loadId)return;
    show(panel('Lịch sử '+contact.name,btn('Hồ sơ cá nhân',()=>navigate('contacts')),
        table([['Thời điểm',x=>date(x.at)],['Nguồn',x=>label(x.source)],['Nội dung',x=>x.detail]],rows),
        morePages(page,rows,50,p=>contactTimeline(contact,p))));
}
async function openLeadCare(id,page=1,source='') {
    const token=++loadId;const [x,c,history]=await Promise.all([api('/leads/'+id),api('/leads/'+id+'/care'),api('/leads/'+id+'/interactions?page='+page+'&source='+encodeURIComponent(source))]);
    if(token!==loadId)return;setActiveNavigation('leads');
    const profile=c.profile?.username;
    show(panel('Chăm sóc '+x.contact.name,el('div','row',btn('Chi tiết Lead',()=>leadDetail(id)),
        profile && /^[A-Za-z0-9._]{1,24}$/.test(profile)?link('Hồ sơ TikTok','https://www.tiktok.com/@'+encodeURIComponent(profile)):null,
        admin()?btn('Liên kết hội thoại',()=>bindThread(id)):null,
        btn('Quyền liên hệ',()=>formDialog('Ghi nhận quyền liên hệ',[select('channel','Kênh',careProviders,'TikTok'),select('purpose','Mục đích',['Consultation','Marketing'],'Consultation'),
            select('state','Quyết định',['Granted','Withdrawn'],'Withdrawn'),f('evidence','Bằng chứng','textarea','',{required:true,wide:true})],
            async v=>{await api('/leads/'+id+'/permission','POST',v);await openLeadCare(id);})),
        !['Lost','Converted'].includes(x.status)?btn('Điều chỉnh điểm',()=>formDialog('Phân loại Lead',[select('grade','Phân loại',careGrades,c.grade),f('score','Điểm','number',c.score,{min:0,max:100})],
            async v=>{await api('/leads/'+id+'/grade','PUT',{...v,version:x.version});await openLeadCare(id);})):null),
        kv([['Số điện thoại',x.contact.phone||'Chưa có'],['Hạng bằng',x.service||'Chưa xác định'],['Phân loại',label(c.grade)+' · '+c.score],
            ['Username',profile],['Số phiên',c.sessions],['Bình luận',c.comments],['Tương tác gần nhất',date(c.lastInteractionAt)],['Phụ trách',x.ownerName],
            ['Quyền liên hệ',c.permissions.map(p=>p.channel+' · '+label(p.purpose)+' · '+label(p.state)).join(', ')||'Chưa xác nhận']]),
        el('div','row',c.conversations.map(t=>btn(t.provider,()=>messagesScreen(t.id))))),
        panel('Lịch sử tương tác',el('div','row',...['','LIVE','Message','Activity','Care','Automation','Enrollment'].map(k=>btn(k?label(k):'Tất cả',()=>openLeadCare(id,1,k),k===source?'primary':''))),
            table([['Thời điểm',e=>date(e.at)],['Nguồn',e=>label(e.source)],['Nội dung',e=>e.detail]],history),morePages(page,history,50,p=>openLeadCare(id,p,source))));
}
async function automationScreen(token) {
    const data=await api('/automations');if(token!==loadId)return;
    const edit=(r={})=>formDialog(r.id?'Sửa quy tắc':'Tạo quy tắc',[f('name','Tên công việc','text',r.name||'',{required:true}),select('trigger','Kích hoạt',['LeadCreated','LiveCommentReceived','MessageReceived','PhoneNumberCaptured','ConsentGranted','ConsentWithdrawn'],r.trigger||'LeadCreated'),
        select('condition','Điều kiện',['Always','MissingPhone','HasPhone','Hot'],r.condition||'MissingPhone'),
        select('mode','Chế độ tạo công việc',['DryRun','Manual','ApprovalRequired','Automatic'],r.mode||'ApprovalRequired'),f('enabled','Bật quy tắc','checkbox',r.enabled||false)],
        async v=>{await api('/automations'+(r.id?'/'+r.id:''),r.id?'PUT':'POST',{...v,revision:r.revision||0});await navigate('automation');},'Quy tắc tạo nhiệm vụ nội bộ cho người phụ trách Lead.');
    show(panel('Quy tắc chăm sóc',btn('Tạo quy tắc',()=>edit(),'primary'),table([['Công việc',r=>btn(r.name,()=>edit(r))],['Kích hoạt',r=>label(r.trigger)],['Điều kiện',r=>label(r.condition)],
        ['Chế độ',r=>label(r.mode)],['Trạng thái',r=>r.enabled?'Đang bật':'Đã tắt']],data.rules)),
        panel('Lịch sử thực thi',table([['Thời điểm',r=>date(r.at)],['Lead',r=>btn('#'+r.leadId,()=>openLeadCare(r.leadId))],['Quy tắc',r=>data.rules.find(x=>x.id===r.ruleId)?.name],
            ['Kết quả',r=>r.result==='AwaitingApproval'?btn('Duyệt tạo việc',async()=>{await api('/automations/executions/'+r.id+'/approve','POST');await navigate('automation');}):label(r.result)]],data.runs)));
}
let analyticsFilters={};
async function analyticsScreen(token) {
    const d=await api('/live/analytics?'+new URLSearchParams(analyticsFilters));if(token!==loadId)return;
    show(panel('Hiệu quả thu thập và chăm sóc',btn('Lọc báo cáo',()=>formDialog('Lọc báo cáo',[f('channel','Mã kênh','number',analyticsFilters.channel),f('session','Mã phiên','number',analyticsFilters.session),
        select('service','Hạng bằng',meta.services,analyticsFilters.service||'',true),f('owner','Mã nhân viên','text',analyticsFilters.owner)],async v=>{analyticsFilters=Object.fromEntries(Object.entries(v).filter(([,value])=>value));await navigate('conversion');})),
        el('div','metrics',...[['Phiên','sessions'],['Bình luận','comments'],['Khách duy nhất','uniqueContacts'],['Khách quay lại','returning'],['Lead mới','newLeads'],['Lead nóng','hot'],
            ['Lead có SĐT','withPhone'],['Lead thiếu SĐT','withoutPhone'],['Khách có quyền tư vấn','permitted'],['Tin đã gửi','sent'],['Khách phản hồi','replies'],['SĐT thu được','phonesCaptured'],
            ['Lịch tư vấn','appointments'],['Ghi danh','converted']].map(([k,v])=>metric(k,d[v])),metric('Ghi danh / Lead',d.leads?Math.round(100*d.converted/d.leads)+'%':'—'))));
}
