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
        ['automation','Tự động hóa','↻',['Admin']],['integrations','Ứng dụng tích hợp','⇄',['Admin']],['live-performance','Hiệu quả LIVE','▥',['Admin']],['conversion','LIVE · Báo cáo chăm sóc','▥',['Admin']]);
    Object.assign(screens, {live:liveScreen, inbox:inboxScreen, automation:automationScreen, integrations:integrationScreen, 'live-performance':livePerformanceScreen, conversion:analyticsScreen});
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
        admin() && me.legalKbEnabled?btn('Kho tri thức GPLX',()=>legalKbDesk()):null,
        me.careCopilotEnabled?btn('Hàng đợi chăm sóc',()=>careQueue()):null,
        me.leadScoringEnabled?btn('Lead Intelligence',()=>leadIntelligenceCenter()):null,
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
        (leadState||leadQuery||Object.keys(leadFilters).length)?btn('Xóa bộ lọc',async()=>{
            leadFilters={};leadState='';leadQuery='';leadPage=1;await navigate('leads');
        }):null,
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
        f('displayName','Tên hiển thị','text','',{required:true})],async v=>{
            const result=await api('/live/channels','POST',v);
            await navigate('live');
            if(result?.eulerAlert)notice(result.eulerAlert.ready?result.eulerAlert.message:
                'Đã lưu kênh. Chưa đồng bộ Euler: '+result.eulerAlert.message,!result.eulerAlert.ready);
            else notice('Đã lưu kênh.');
        },'',{quiet:true});
}
function editChannelForm(channel) {
    formDialog('Sửa kênh TikTok',[
        f('displayName','Tên hiển thị','text',channel.displayName,{required:true}),
        f('username','Username','text',channel.username,{required:true})
    ],async v=>{await api('/live/channels/'+channel.id+'/details','PUT',v);await navigate('live');},
        'Giữ nguyên ID kênh và lịch sử. Kênh đã có lịch sử chỉ đổi được tên hiển thị; tài khoản khác cần tạo kênh mới.');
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
    const eulerResult=info.eulerReceiptEnabled ? el('div','muted small','Chưa kiểm tra tín hiệu.') : null;
    if(eulerResult)eulerResult.setAttribute('role','status');
    const checkEuler=async ()=>{
        try {
            const {configured,receipt,rejection}=await api('/admin/live/euler-receipt');
            const reasons={
                secret_not_configured:'Chưa cài Webhook Secret cho ứng dụng.',
                signature_missing_or_malformed:'Yêu cầu thiếu chữ ký Euler hoặc sai định dạng.',
                signature_mismatch:'Chữ ký không khớp Webhook Secret đang dùng.',
                body_too_large:'Nội dung vượt quá giới hạn 64 KB.',
                content_type:'Định dạng gửi không phải JSON.',
                body_timeout:'Hết thời gian đọc yêu cầu.',
                json_shape:'Chữ ký hợp lệ nhưng nội dung không phải đối tượng JSON hợp lệ.',
                busy:'Đang xử lý tín hiệu khác; có thể thử lại.'
            };
            const result=!configured?'Chưa cấu hình Webhook Secret.':receipt
                ? 'Đã xác thực chữ ký lúc '+date(receipt.receivedAt)+'. Trường nhận được: '+(receipt.fields.join(', ')||'(không có)')
                : 'Chưa nhận tín hiệu có chữ ký hợp lệ.';
            const actions={
                capture_only:'Chỉ nhận tín hiệu.', intake_disabled:'Chế độ thu bình luận đang tắt.',
                test_ignored:'Đã bỏ qua tín hiệu Test, không kết nối.',
                room_unconfirmed:'TikTok chưa xác nhận đúng kênh, phòng và trạng thái; không đổi phiên thu.',
                event_unrecognized:'Không đủ dữ liệu nhận dạng chuyển trạng thái LIVE.',
                channel_not_allowed:'Kênh chưa nằm trong danh sách cho phép tự kết nối.',
                channel_not_enabled:'Kênh chưa được bật tiếp nhận trong DKHLX.',
                stop_room_missing:'Tín hiệu kết thúc thiếu mã phòng; không ngắt nhầm phiên.',
                stop_requested:'Đã gửi lệnh dừng đúng phiên.',
                stop_no_match:'Không có phiên auto tương ứng để ngắt.',
                already_ended:'Phiên này đã kết thúc, không kết nối lại.',
                already_active:'Không tạo kết nối trùng.',
                start_requested:'Đã gửi lệnh kết nối; kiểm tra trạng thái kênh.'
            };
            eulerResult.replaceChildren(el('p','',result));
            if(receipt?.action && actions[receipt.action])eulerResult.append(el('p','',actions[receipt.action]));
            if(rejection && (!receipt || Date.parse(rejection.receivedAt)>Date.parse(receipt.receivedAt)))
                eulerResult.append(el('p','','Lần bị từ chối gần nhất ('+date(rejection.receivedAt)+'): '+(reasons[rejection.code]||'Không hợp lệ')));
        } catch(e) { eulerResult.textContent='Không đọc được biên nhận: '+e.message; }
    };


    show(el('div','metrics',metric('Kênh nhận sự kiện',channels.filter(c=>c.enabled).length),metric('Đang chờ xử lý',info.pending),
        metric('Sự kiện lỗi',info.failed),metric('Nguồn tiếp nhận',label(info.mode))),
        panel('Kết nối TikTok LIVE',
            connectForm,
            el('p', 'muted small', info.mode === 'Disabled'
                ? 'Nguồn tiếp nhận đang tắt (Live:Mode = Disabled). Bật Sandbox hoặc ApprovedImport trước khi kết nối.'
                : 'Đang live mới kết nối được. Hệ thống tự kết nối lại khi mất mạng / mở lại.'),
            logBox),
        ...(eulerResult?[panel(info.eulerAutoEnabled?'Euler Stream · Tự kết nối LIVE':'Euler Stream · Chỉ nhận tín hiệu',
            el('p','muted small',info.eulerAutoEnabled?'Chỉ tự kết nối các kênh được cho phép.':'Chỉ kiểm tra webhook. Không tự kết nối LIVE, không lưu bình luận hay tạo lead.'),
            btn('Kiểm tra tín hiệu Euler',checkEuler),eulerResult)]:[]),
        panel('Kênh TikTok',el('div','row',btn('Thêm kênh',channelForm,'primary'),btn('Làm mới',()=>navigate('live')),

            btn('Hướng dẫn kết nối',()=>openGuide('connector')),
            info.mode!=='Disabled' && channels.some(x=>x.enabled)?btn('Nhập tệp JSON',()=>importFile(channels)):null),
            info.eulerAutoEnabled?el('p','muted small',info.eulerAlertManage?
                'DKHLX tạo Alert khi thêm kênh. Tự kết nối vẫn mặc định tắt; chỉ bật sau khi Alert đồng bộ.':
                'Kênh mới mặc định tắt tự kết nối. Mỗi kênh cần có Alert của riêng nó trên Euler, dùng chung URL webhook.'):null,
            table([['Kênh',c=>c.displayName],['Username',c=>c.username],['Nhận gần nhất',c=>date(c.lastReceivedAt)],
                ['Trạng thái LIVE',c=>liveBadge(channelState(c))],
                ['Tự kết nối',c=>!c.eulerPolicyAvailable?'Cấu hình không đọc được':
                    c.eulerAuto?(!info.eulerAutoEnabled?'Đã chọn · máy chủ đang tắt':c.enabled?'Đã bật':'Tạm dừng tiếp nhận'):'Đang tắt'],
                ...(info.eulerAlertManage?[['Alert Euler',c=>c.eulerAlert?.message||'Chưa đồng bộ']]:[]),
                ['Tiếp nhận',c=>el('div','row',
                    info.eulerAlertManage && !c.eulerAlert?.ready?btn('Đồng bộ Alert',async()=>{
                        const result=await api('/live/channels/'+c.id+'/euler-alert','POST',{});
                        await navigate('live');notice(result.message,!result.ready);
                    }):null,
                    btn('Sửa kênh',()=>editChannelForm(c)),
                    c.eulerPolicyAvailable && (c.eulerAuto || (info.eulerAutoEnabled && c.enabled))?
                        btn(c.eulerAuto?'Tắt tự kết nối':'Bật tự kết nối',async()=>{
                            await api('/live/channels/'+c.id+'/euler','PUT',{enabled:!c.eulerAuto});
                            await navigate('live');
                        }):null,
                    btn(c.enabled?'Dừng nhận':'Cho phép nhận',async()=>{
                        await api('/live/channels/'+c.id,'PUT',{enabled:!c.enabled});await navigate('live');
                    }),
                    info.mode!=='Disabled'
                        ? (['connected','connecting','disconnected'].includes(channelState(c)?.status)
                            ? btn('Ngắt',async()=>{await api('/live/disconnect','POST',{uniqueId:c.username});await liveScreen(token);})
                            : btn('Kết nối',async()=>{await api('/live/connect','POST',{uniqueId:c.username});localStorage.setItem(key,c.username);await liveScreen(token);}))
                        : null,
                    btn('Xóa kết nối',async()=>{
                        const effect=c.eulerAlert?.owned?' Alert do DKHLX tạo cũng sẽ bị xóa khỏi Euler.':' Alert không do DKHLX tạo sẽ giữ nguyên.';
                        if(!await askBusinessConfirmation('Xóa kết nối @'+c.username+'? Các phiên cũ vẫn xem được.'+effect))return;
                        await api('/live/channels/'+c.id,'DELETE');
                        const stored=localStorage.getItem(key)?.trim().toLowerCase();
                        if(stored===c.username.toLowerCase() || stored===channelState(c)?.uniqueId || stored===c.channelExternalId.toLowerCase())localStorage.removeItem(key);
                        await navigate('live');
                        notice('Đã xóa kết nối TikTok.');
                    }))]],channels)),
        panel('Phiên LIVE',btn('Xem hiệu quả LIVE',()=>navigate('live-performance')),table([['Phòng',s=>btn(s.externalRoomId,()=>sessionDetail(s.id))],['Kênh',s=>s.channelName],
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
async function liveReplayPanel(session, path) {
    const response = await fetch('/api' + path);
    if (response.status === 404) return null;
    if (!response.ok) return panel('Bản ghi âm', el('p', 'muted', 'Chưa thể tải danh sách bản ghi.'));
    const rows = await response.json();
    const recordings = table([
        ['Vị trí trong phiên (giây)', row => row.offsetMs / 1000],
        ['Thời lượng (giây)', row => row.durationMs / 1000],
        ['Phát', row => {
            const player = el('audio');
            player.controls = true;
            player.preload = 'none';
            player.src = '/api' + path + '/' + row.id;
            return player;
        }]
    ], rows);
    if (!session.endedAt) return panel('Bản ghi âm', recordings,btn('Xác nhận phiên đã kết thúc',()=>{
        const room=el('input'), time=el('input'), evidence=el('textarea'), feedback=el('p','error');
        time.type='datetime-local'; time.step='1'; feedback.setAttribute('role','alert');
        $('#modal-title').textContent='Xác nhận kết thúc LIVE';
        $('#modal-body').replaceChildren(el('p','muted','Chỉ xác nhận sau khi dừng collector và kiểm tra phiên TikTok đã kết thúc.'),
            el('label','',document.createTextNode('Nhập lại Room ID: '+session.externalRoomId),room),
            el('label','',document.createTextNode('Thời điểm kết thúc (giờ địa phương trên máy)'),time),
            el('label','',document.createTextNode('Căn cứ xác nhận'),evidence), feedback, btn('Ghi nhận kết thúc',async()=>{
                try {
                    if(!time.value || !evidence.value.trim() || room.value.trim()!==session.externalRoomId)
                        throw Error('Nhập đúng Room ID, thời điểm kết thúc và căn cứ.');
                    await api('/live/sessions/'+session.id+'/confirm-end','POST',{roomId:room.value.trim(),
                        endedAt:new Date(time.value).toISOString(),evidence:evidence.value.trim()});
                    modal.close(); await sessionDetail(session.id);
                } catch(e){feedback.textContent=e.message;}
            },'primary')); modal.showModal();
    }));
    const file = el('input');
    file.type = 'file';
    file.accept = '.wav,.mp4,.m4a,audio/wav,video/mp4,audio/mp4';
    const offset = el('input');
    offset.type = 'number';
    offset.min = '0';
    offset.step = '0.001';
    offset.value = '0';
    const upload = btn('Nhập bản ghi', async () => {
        if (!file.files.length || !offset.validity.valid || offset.value === '')
            throw new Error('Chọn tệp bản ghi và nhập vị trí bắt đầu.');
        const recording=file.files[0];
        const mime=recording.name.toLowerCase().endsWith('.mp4')?'video/mp4':
            recording.name.toLowerCase().endsWith('.m4a')?'audio/mp4':'audio/wav';
        upload.disabled = true;
        try {
            const result = await fetch('/api' + path + '?offsetMs=' + Math.round(offset.valueAsNumber * 1000), {
                method: 'POST',
                headers: { 'Content-Type': mime, 'X-CSRF-TOKEN': app.dataset.csrf },
                body: recording
            });
            if (!result.ok) {
                const issue = await result.json().catch(() => ({}));
                throw new Error(issue.error || ({
                    413: 'Tệp phải nhỏ hơn hoặc bằng 128 MiB.',
                    429: 'Đang nhập bản ghi khác. Vui lòng thử lại.',
                    507: 'Kho bản ghi đã đạt giới hạn dung lượng.'
                })[result.status] || 'Không thể nhập bản ghi.');
            }
            await sessionDetail(session.id);
        } finally {
            upload.disabled = false;
        }
    });
    return panel('Bản ghi âm', recordings,
        el('div', 'row', el('label', '', 'Tệp WAV, MP4 hoặc M4A', file),
            el('label', '', 'Vị trí bắt đầu trong phiên (giây)', offset), upload));
}
async function sessionIntelligenceReport(id) {
    const token=++loadId;
    const d=await api('/live/sessions/'+id+'/intelligence-report');if(token!==loadId)return;
    show(panel('Dữ liệu hậu kỳ theo phiên',btn('Về phiên LIVE',()=>sessionDetail(id)),
        kv([['Thời lượng phiên (giây)',d.sessionDurationMs===null?'Chưa kết thúc':d.sessionDurationMs/1000],
            ['Audio đã thu (giây)',d.audioCoveredMs/1000],['Audio đã xử lý (giây)',d.processedAudioMs/1000],
            ['Bình luận quan sát được',d.comments],['Tài khoản nguồn duy nhất',d.uniqueCustomers],['Lead duy nhất',d.uniqueLeads],
            ['Bình luận có lời tư vấn đã xác nhận',d.review.confirmedCommentCount],
            ['Lead có bình luận đầu tiên ở phiên này',d.attributedLeads],
            ['Lead đã ghi danh từ nhóm này',d.enrolledLeads],
            ['Tỷ lệ ghi danh theo phiên đầu tiên',d.conversionRate===null?'Chưa có dữ liệu':
                new Intl.NumberFormat('vi-VN',{style:'percent',maximumFractionDigits:1}).format(d.conversionRate)],
            ['Lead có kết quả Muse',d.review.analyzedLeadCount],['Lead chờ duyệt Muse',d.review.pendingReviewLeadCount]]),
        table([['Trạng thái xử lý',r=>r.status],['Số bản ghi',r=>r.count]],d.jobStatuses)));
}
// A completed session is processed in bounded pages, with no writes or third-party requests.
async function analyzeLiveSession(sessionId) {
    const token=++loadId;
    const rows=new Map();
    let snapshot=null, scoringModel=null, after=null, total=null, unlinked=0, newer=false, done=false, running=false, resetRequired=false, error='', view='ALL', page=0;
    const size=30;
    const states={ANALYZED:'Đã phân tích',REVIEW:'Cần xác minh',ERROR:'Lỗi cần thử lại'};
    const reasons={CONTACT_REVIEW:'Kiểm tra quyền liên hệ',CLOSED_LEAD:'Lead đã đóng',NO_CLEAR_SIGNAL:'Chưa thấy nhu cầu rõ',
        VERIFY_SERVICE:'Cần xác minh nhu cầu hoặc dịch vụ',NO_PROCESSED_COMMENT:'Chưa có bình luận đủ điều kiện',
        TOO_MANY_COMMENTS:'Quá 200 bình luận, cần đối chiếu thủ công',LEAD_UNAVAILABLE:'Lead không còn khả dụng',
        EVIDENCE_CHANGED:'Dẫn chứng đã thay đổi',LOCATION_UNKNOWN:'Chưa rõ khu vực',TRAVEL_CONFIRMATION_REQUIRED:'Cần xác minh khả năng di chuyển',
        OUT_OF_SERVICE_AREA:'Ngoài khu vực phục vụ',SERVICE_UNSUPPORTED:'Cần xác minh dịch vụ',RETRY:'Tạm lỗi khi phân tích'};
    const labels={DO_NOT_CONTACT:'Yêu cầu ngừng liên hệ',PRICE_QUESTION:'Hỏi chi phí',DOCUMENT_QUESTION:'Hỏi hồ sơ',
        SCHEDULE_QUESTION:'Hỏi lịch/thời gian',SERVICE_INTEREST:'Quan tâm dịch vụ',LICENSE_LOSS:'Mất/cấp lại bằng',LICENSE_EXCHANGE:'Cấp đổi bằng'};
    function render() {
        const found=[...rows.values()].filter(r=>view==='ALL'||(view==='CHECK'?r.status!=='ANALYZED':r.status===view))
            .sort((a,b)=>(b.proposedScore??-1)-(a.proposedScore??-1)||a.leadId-b.leadId);
        const summary=el('p','',error?('Chưa hoàn thành: '+error): running?'Đang phân tích…':done?'Đã xử lý hết lead trong lượt này.':'Chưa chạy.');
        summary.setAttribute('role','status');
        const switchView=(key)=>{view=key;page=0;render();};
        show(panel('Phân tích toàn bộ lead trong phiên',el('div','row',
            btn('Về phiên LIVE',()=>sessionDetail(sessionId)),
            !running&&!done&&!resetRequired&&error?btn('Tiếp tục từ lô lỗi',run):null,
            done||resetRequired?btn('Phân tích lại',()=>analyzeLiveSession(sessionId)):null),
            el('p','muted','Nhãn và điểm ở đây là đề xuất từ bình luận, không phải điểm đã lưu. Không gửi tin và không dùng Muse. Để tab mở trong lúc chạy.'),
            summary,
            kv([['Đã xét',rows.size+' / '+(total??'…')],['Đã phân tích',[...rows.values()].filter(r=>r.status==='ANALYZED').length],
                ['Cần xác minh',[...rows.values()].filter(r=>r.status==='REVIEW').length],
                ['Lỗi',[...rows.values()].filter(r=>r.status==='ERROR').length],['Bình luận chưa gắn lead',unlinked]]),
            newer?el('p','','Có bình luận mới sau khi bắt đầu. Chọn Phân tích lại để tính cả dữ liệu mới.'):null,
            el('div','row',btn('Tất cả',()=>switchView('ALL')),btn('Cần xử lý',()=>switchView('CHECK')),btn('Chỉ lỗi',()=>switchView('ERROR'))),
            table([['Lead',r=>btn('#'+r.leadId,()=>{++loadId;return openLeadCare(r.leadId);})],
                ['Trạng thái',r=>states[r.status]],['Lý do',r=>reasons[r.reason]||'—'],
                ['Nhãn đề xuất',r=>r.tags.map(t=>(labels[t]||t)+(r.tagEvidence?.[t]?' (#'+r.tagEvidence[t]+')':'')).join(', ')||'—'],
                ['Dẫn chứng',r=>r.evidenceId?'#'+r.evidenceId:'—'],['Điểm dự kiến',r=>r.proposedScore??'—']],found.slice(page*size,(page+1)*size)),
            el('div','row',page>0?btn('Trang trước',()=>{page--;render();}):null,
                found.length>size?el('span','', 'Trang '+(page+1)+' / '+Math.ceil(found.length/size)):null,
                (page+1)*size<found.length?btn('Trang sau',()=>{page++;render();}):null)));
    }
    async function run() {
        if(running||done||token!==loadId)return;
        running=true;error='';render();
        try {
            while(token===loadId) {
                const qs=snapshot===null?'':'?snapshot='+encodeURIComponent(snapshot)+'&after='+after+'&model='+encodeURIComponent(scoringModel);
                const d=await api('/live/sessions/'+sessionId+'/analysis'+qs);
                if(token!==loadId)return;
                if(total!==null&&d.total!==total) {
                    error='Liên kết lead đã thay đổi. Hãy phân tích lại.';resetRequired=true;
                    break;
                }
                snapshot=d.snapshot; scoringModel=d.model; total=d.total; unlinked=d.unlinkedComments; newer=d.newerComments;
                for(const r of d.rows)rows.set(r.leadId,r);
                if(d.next===null) {
                    done=rows.size===total;
                    if(!done){error='Tổng lead thay đổi trong lúc chạy. Hãy phân tích lại.';resetRequired=true;}
                    break;
                }
                if(after!==null&&d.next<=after)throw new Error('Không thể tiếp tục lô kế tiếp.');
                after=d.next;render();
            }
        } catch(e) {error=e.message;resetRequired=/Cấu hình điểm đã đổi|Dữ liệu phiên đã đổi/.test(error);}
        finally {running=false;if(token===loadId)render();}
    }
    await run();
}

async function transcriptScreen(sessionId, replayId, matching, after=0) {
    const token=++loadId;
    const path='/live/sessions/'+sessionId+'/transcription/'+replayId;
    const rows=await api(path+'/segments?after='+after);
    if(token!==loadId)return;
    show(panel('Transcript bản ghi '+replayId, btn('Về phiên LIVE',()=>sessionDetail(sessionId)),
        table([['Từ (giây)',r=>r.startMs/1000],['Đến (giây)',r=>r.endMs/1000],['Lời người LIVE',r=>r.text],
            ['Hội thoại',r=>matching?btn('Đối chiếu bình luận',()=>matchLiveTurn(sessionId,replayId,r.id)):null]],rows),
        rows.length===100?btn('Trang tiếp theo',()=>transcriptScreen(sessionId,replayId,matching,rows.at(-1).id)):null));
}
async function matchLiveTurn(sessionId,replayId,turnId) {
    const token=++loadId;
    const path='/live/sessions/'+sessionId+'/conversation/'+turnId;
    const d=await api(path);if(token!==loadId)return;
    const choose=(id,old=null)=>formDialog('Duyệt liên kết bình luận',[
        select('status','Quyết định',[['CONFIRMED','Xác nhận'],['REJECTED','Bỏ liên kết']],old?.status||'CONFIRMED'),
        f('reason','Căn cứ','textarea',old?.reason||'',{required:true,max:500})],
        async values=>{await api(path+'/'+id,'PUT',{...values,revision:old?.revision||null});await matchLiveTurn(sessionId,replayId,turnId);});
    const rows=Array.from(new Map([...d.proposals,...d.nearby].map(row=>[row.id,row])).values());
    show(panel('Đối chiếu lời tư vấn',btn('Về transcript',()=>transcriptScreen(sessionId,replayId,true)),
        el('audio'),el('p','',d.text),
        table([['Bình luận',r=>r.content],['Thời điểm',r=>date(r.occurredAt)],
            ['Duyệt',r=>{const old=d.reviews.find(x=>x.commentId===r.id);return btn(old?.status||'Duyệt',()=>choose(r.id,old));}]],rows),
        d.reviews.length?table([['Mã bình luận',r=>r.commentId],['Quyết định',r=>r.status],['Căn cứ',r=>r.reason],
            ['Sửa',r=>btn('Sửa',()=>choose(r.commentId,r))]],d.reviews):null));
    const player=content.querySelector('audio');
    player.controls=true;
    player.preload='none';
    const replays=await fetch('/api/live/sessions/'+sessionId+'/replays');
    if(!replays.ok||token!==loadId)return;
    const replay=(await replays.json()).find(r=>r.id===replayId);
    if(replay&&token===loadId)player.src='/api/live/sessions/'+sessionId+'/replays/'+replayId+'#t='+
        Math.max(0,(d.offsetMs-replay.offsetMs)/1000)+','+Math.max(0,(d.endMs-replay.offsetMs)/1000);
}
async function liveJobPanel(sessionId,replays,matching) {
    const path='/live/sessions/'+sessionId+'/transcription';
    let d;
    try{d=await api(path);}catch(e){return panel('Xử lý bản ghi',el('p','muted',e.message));}
    const workerMessages={STARTING:'Đang kiểm tra mô hình nhận dạng.',
        DEPENDENCIES_MISSING:'Thiếu chương trình hoặc tệp mô hình nhận dạng.',
        PAUSED_FOR_MEMORY:'Hàng đợi đang chờ bộ nhớ trống.',
        MODEL_CHECKSUM_MISMATCH:'Mã kiểm tra của mô hình không khớp.',
        MODEL_NOT_READABLE:'Không đọc được mô hình nhận dạng.'};
    return panel('Xử lý bản ghi',d.workerStatus!=='READY'?el('p','muted',workerMessages[d.workerStatus]||'Bộ nhận dạng chưa sẵn sàng.'):null,
        table([['Bản ghi',r=>r.replayId],['Trạng thái',r=>r.status],['Đã xử lý (giây)',r=>r.nextOffsetMs/1000],
            ['Lỗi',r=>r.errorCode],['Thao tác',r=>el('div','row',
                r.status==='COMPLETED'?btn('Xem transcript',()=>transcriptScreen(sessionId,r.replayId,matching)):null,
                ['RUNNING','QUEUED'].includes(r.status)?btn('Dừng',async()=>{await api(path+'/'+r.replayId+'/cancel','POST');await sessionDetail(sessionId);}):null,
                ['CANCELLED','DEAD_LETTER'].includes(r.status)?btn('Tiếp tục',async()=>{await api(path+'/'+r.replayId+'/resume','POST');await sessionDetail(sessionId);}):null)]],d.jobs),
        d.configured?el('div','row',replays.filter(r=>!d.jobs.some(j=>j.replayId===r.id)).map(r=>btn('Chuyển giọng nói #'+r.id,
            async()=>{await api(path+'/'+r.id,'POST');await sessionDetail(sessionId);} ))):null);
}
function liveMuseControls(sessionId) {
    const path='/live/sessions/'+sessionId+'/muse';
    const parse=text=>{try{return JSON.parse(text);}catch{throw new Error('JSON không hợp lệ.');}};
    const review=async batchId=>{
        const d=await api(path+'/'+encodeURIComponent(batchId));
        show(panel('Kết quả Muse',btn('Về phiên LIVE',()=>sessionDetail(sessionId)),
            el('p','',d.received+'/'+d.expected+' khách có kết quả'),
            table([['Lead',r=>btn('#'+r.leadId,()=>openLeadCare(r.leadId))],['Nhãn',r=>r.data.tags.join(', ')],
                ['Bình luận',r=>r.data.evidenceIds.join(', ')],['Trạng thái',r=>r.status],
                ['Duyệt',r=>r.status==='PENDING'?el('div','row',...['APPROVED','REJECTED'].map((status,i)=>
                    btn(i?'Từ chối':'Phê duyệt',async()=>{await api(path+'/'+encodeURIComponent(batchId)+'/'+r.leadId+'/review','PUT',{status});await review(batchId);} ))):null]],d.results)));
    };
    return el('div','row',
        btn('Tạo gói Muse',()=>formDialog('Tạo gói Muse',[f('ids','Mã Lead, cách nhau bằng dấu phẩy','text','',{required:true})],
            async v=>{
                const leadIds=v.ids.split(',').map(id=>Number(id.trim()));
                if(leadIds.some(id=>!Number.isSafeInteger(id)||id<=0))throw new Error('Mã Lead phải là số nguyên dương.');
                const data=await api(path,'POST',{leadIds});
                const output=el('textarea');
                output.value=JSON.stringify(data,null,2);
                output.readOnly=true;
                output.rows=14;
                output.setAttribute('aria-label','Gói JSON Muse');
                $('#modal-title').textContent='Gói Muse '+data.batchId;
                $('#modal-body').replaceChildren(el('p','muted','Kiểm tra và ẩn dữ liệu cá nhân còn lại trước khi chia sẻ.'),
                    output,btn('Sao chép JSON',()=>copyText(output.value)),btn('Đóng',()=>modal.close()));
            })),
        btn('Nhập kết quả Muse',()=>formDialog('Nhập kết quả Muse',[
            f('batch','Mã batch','text','',{required:true,max:32}),f('payload','JSON kết quả','textarea','',{required:true,max:100000})],
            async v=>{
                const target=path+'/'+encodeURIComponent(v.batch);
                const input=parse(v.payload);
                const preview=await api(target+'/preview','POST',input);
                formDialog('Xác nhận nhập kết quả',[],async()=>{await api(target,'POST',input);await review(v.batch);},
                    preview.results.length+' kết quả hợp lệ. '+preview.missing.length+' khách vắng mặt trong lần nhập này.');
            })),
        btn('Duyệt batch Muse',()=>formDialog('Mở batch Muse',[f('batch','Mã batch','text','',{required:true,max:32})],v=>review(v.batch))));
}
const postLiveStates={PROPOSED:'Điểm đề xuất',REVIEW:'Cần xác minh',APPLIED:'Đã lưu điểm',RETRY:'Chờ thử lại',
    ERROR:'Lỗi phân tích',PENDING:'Đang chờ',FAILED:'Lỗi phân tích',PROCESSING:'Đang xử lý'};
const postLiveFields={service:'Dịch vụ',intent:'Ý định',licenseClass:'Hạng bằng',license_class:'Hạng bằng',
    preferredArea:'Khu vực',area:'Khu vực',daysUntilService:'Số ngày đến khi cần',timing:'Thời điểm',
    readiness:'Mức chuẩn bị',travel:'Khả năng đi lại',license:'Hạng bằng',location:'Khu vực'};
const postLiveReasons={NO_PROCESSED_COMMENT:'Thiếu bình luận đã xử lý',NO_EVIDENCE:'Thiếu dẫn chứng',
    SERVICE_MISMATCH:'Nhu cầu khác dịch vụ gắn trên lead',AMBIGUOUS:'Chưa rõ nhu cầu',PROVIDER_UNAVAILABLE:'Chưa kết nối được model',
    UNCLEAR_NEED:'Nhu cầu chưa đủ rõ',VERIFY_SERVICE:'Cần xác minh đúng dịch vụ hoặc hạng bằng',
    VERIFY_TIMING:'Cần xác minh ngày cần dịch vụ',INVALID_EVIDENCE:'Dẫn chứng AI không khớp',
    PROVIDER_FAILURE:'Model chưa trả được kết quả hợp lệ',EXISTING_SCORE_PRESERVED:'Giữ nguyên lịch sử điểm',
    VERIFY_SPEAKER:'Bình luận có thể thuộc chủ kênh; kiểm tra người nói',
    VERIFY_BEFORE_APPLY:'Chưa đủ dẫn chứng để tự lưu điểm',
    CONTACT_REVIEW:'Kiểm tra yêu cầu không liên hệ; AI không thay quyền liên hệ',
    CLOSED_LEAD:'Lead đã đóng',EVIDENCE_LIMIT:'Thiếu dẫn chứng hoặc vượt giới hạn xét',
    NO_VALID_SCORE:'Chưa đủ dữ kiện để tính điểm',
    EXISTING_HUMAN_SCORE:'Giữ điểm nhân viên',STALE_EVIDENCE:'Dẫn chứng đã thay đổi'};
const postLiveValues={training:'Học lái xe',exchange:'Cấp đổi GPLX',loss:'Cấp lại do mất GPLX',
    asking:'Hỏi thông tin',considering:'Đang cân nhắc',requesting:'Muốn được tư vấn',registering:'Muốn đăng ký',
    preparing:'Đang chuẩn bị',ready:'Sẵn sàng',documents_ready:'Đã chuẩn bị giấy tờ',unclear:'Chưa rõ'};
function postLiveFacts(row){
    if(!row.facts?.length)return 'Chưa có dữ kiện đủ rõ.';
    return el('ul','',...row.facts.map(f=>el('li','',
        el('strong','',(postLiveFields[f.field]||f.field)+': '),(postLiveValues[f.value]||f.value)+' · bình luận #'+f.commentId,
        f.quote?el('div','muted small',f.quote):null)));
}
function postLiveRows(rows,byLead){
    return table([[byLead?'Phiên LIVE':'Lead',r=>byLead?
        (admin()?btn('Phiên #'+r.sessionId,()=>sessionDetail(r.sessionId)):'#'+r.sessionId):
        btn('Lead #'+r.leadId,()=>leadIntelligenceScreen(r.leadId))],
        ['Kết quả',r=>el('div','',postLiveStates[r.status]||'Chưa xác định',
            r.reason?el('div','muted small',postLiveReasons[r.reason]||r.reason):null)],
        ['Điểm',r=>r.score==null?'—':r.score+(r.status==='APPLIED'?' đã lưu':' dự kiến')],
        ['Dữ kiện và dẫn chứng',postLiveFacts],
        ['Cập nhật',r=>date(r.updatedAtUtc)]],rows);
}
function postLiveSessionPanel(id,token){
    const box=el('div','',el('p','muted','Đang đọc trạng thái…'));
    box.setAttribute('aria-live','polite');
    const reload=async(after=null)=>{
        try{
            const result=await api('/live/sessions/'+id+'/post-live-ai'+(after?'?after='+after:''));
            if(token!==loadId || !box.isConnected)return;
            const notes={needs_migration:'SQLite chưa có bảng phân tích AI sau LIVE.',
                live_not_ended:'Phiên chưa kết thúc; AI chưa đọc bình luận.',
                needs_start:'Chưa cấu hình ngày bắt đầu xử lý.',
                needs_model:'Chưa cấu hình model AI cục bộ hợp lệ.',
                before_start:'Phiên nằm trước mốc bắt đầu xử lý tự động.',
                waiting_comments:'Đang chờ hệ thống xử lý hết bình luận của phiên.',
                no_linked_leads:'Chưa có lead gắn với bình luận đã xử lý.',
                call_limit_reached:'Đã chạm giới hạn lượt gọi model hôm nay (tính theo ngày UTC). Kết quả đã có vẫn giữ nguyên.'};
            const count=k=>(result.counts||[]).find(c=>c.status===k)?.count||0;
            const seen=(result.counts||[]).reduce((sum,c)=>sum+c.count,0);
            box.replaceChildren(el('p','muted',notes[result.state]||
                (!seen?'Chưa có kết quả. Worker tự chạy, không cần giữ tab.':
                    result.apply?'Chỉ lưu tự động khi đủ dẫn chứng và không thay điểm nhân viên.':'Chế độ đề xuất; chưa ghi vào lịch sử điểm.')));
            if(result.total!=null)box.append(kv([
                ['Lead có bình luận đã xử lý',result.total],['Chưa có kết quả',Math.max(result.total-seen,0)],
                ['Điểm đề xuất',count('PROPOSED')],['Đã lưu điểm',count('APPLIED')],
                ['Cần xác minh',count('REVIEW')],['Chờ thử lại / Lỗi',count('RETRY')+count('ERROR')+count('FAILED')],
                ['Bình luận chờ xử lý',result.pending],['Bình luận chưa gắn lead',result.unlinked],['Bình luận lỗi',result.failed],
                ['Lượt gọi model hôm nay (UTC)',result.callsToday+' / '+result.callLimit]
            ]));
            if(result.rows?.length)box.append(postLiveRows(result.rows,false));
            if(result.next||after)box.append(el('div','row',
                after?btn('Về trang đầu',()=>reload()):null,result.next?btn('Trang sau',()=>reload(result.next)):null));
        }catch(e){
            if(token===loadId && box.isConnected)box.replaceChildren(el('p','error','Không đọc được tiến độ AI: '+e.message));
        }
    };
    // Render first, then make the read-only status call; it never starts or mutates a job.
    setTimeout(()=>{if(token===loadId&&box.isConnected)void reload();},0);
    return panel('AI phân tích sau LIVE',btn('Làm mới kết quả AI',()=>reload()),box);
}

async function leadIntelligenceScreen(id) {
    const token=++loadId;
    const path='/leads/'+id+'/intelligence';
    const data=await api(path);if(token!==loadId)return;
    const ai=data.postLiveAIEnabled?await api('/leads/'+id+'/post-live-ai').catch(e=>({error:e.message})):null;
    if(token!==loadId)return;
    const score=()=>formDialog('Chấm điểm theo dẫn chứng',[
        select('evidenceId','Bình luận',data.candidateEvidence.map(r=>[r.id,r.content]),data.candidateEvidence[0].id,false,true),
        select('intent','Ý định',[[0,'Không có nhu cầu'],[1,'Tham khảo'],[2,'Xác nhận nhu cầu'],[3,'Hỏi cho nhu cầu cá nhân'],[4,'Yêu cầu đăng ký hoặc tư vấn']],0,false,true),
        select('readiness','Chuẩn bị',[[0,'Chưa rõ'],[1,'Đang chuẩn bị'],[2,'Có thông tin cần xác minh'],[3,'Sẵn sàng']],0,false,true),
        f('daysUntilService','Số ngày dự kiến đến khi cần dịch vụ','number'),
        f('preferredArea','Khu vực học, làm việc hoặc mong muốn','text','',{max:160}),
        f('travelConfirmed','Khách xác nhận có thể đến khu vực phục vụ','checkbox'),
        f('travelUnavailable','Khách xác nhận không thể đến khu vực phục vụ','checkbox'),
        f('phoneVerified','Số điện thoại đã được xác minh','checkbox')],
        async v=>{await api(path+'/score','POST',v);await leadIntelligenceScreen(id);},'',{
            actions:[['Xem trước',async v=>{
                const preview=await api(path+'/score?preview=true','POST',v);
                notice('Điểm dự kiến '+preview.total+' · '+preview.grade+' · '+preview.model);
            }]]
        });
    show(panel('Điểm và dẫn chứng Lead',el('div','row',btn('Về chăm sóc',()=>openLeadCare(id)),
        data.candidateEvidence.length?btn('Chấm điểm',score):null),
        table([['Thời điểm',r=>date(r.createdAtUtc)],['Điểm',r=>r.total],['Phân loại',r=>r.score.grade],
            ['Phục vụ',r=>leadEligibilityLabels[r.score.eligibility]],
            ['Ý định',r=>r.score.purchaseIntent],['Dịch vụ và vùng',r=>r.score.serviceFit],
            ['Sẵn sàng',r=>r.score.readiness],['Khả năng liên hệ',r=>r.score.contactability],
            ['Tương tác gần',r=>r.score.recency],['Quyền tư vấn',r=>r.score.doNotContact?'Đã rút quyền':
                r.score.phonePermission?'Đã cấp qua điện thoại':'Chưa xác nhận qua điện thoại'],
            ['Dẫn chứng',r=>'#'+r.evidenceId],['Phiên bản',r=>r.score.model]],data.history)),
        ...(ai?[panel('AI phân tích sau LIVE',
            ai.error?el('p','error','Không đọc được kết quả AI: '+ai.error):
            ai.state==='needs_migration'?el('p','muted','SQLite chưa có bảng phân tích AI.'):
            ai.rows?.length?postLiveRows(ai.rows,true):el('p','muted','Lead này chưa có kết quả AI sau LIVE.'))]:[]),
        panel('Hội thoại LIVE đã xác nhận',table([['Thời điểm',r=>date(r.occurredAt)],['Khách hàng',r=>r.customerComment],
            ['Người LIVE',r=>r.hostReply],['Dẫn chứng',r=>admin()&&data.matchingEnabled?btn('Mở phiên #'+r.liveSessionId,
                ()=>matchLiveTurn(r.liveSessionId,r.replayId,r.transcriptId)):'#'+r.commentId]],data.conversation)),
        panel('Nhãn Muse đã duyệt',table([['Phiên',r=>'#'+r.sessionId],['Tạo gói',r=>date(r.createdAtUtc)],
            ['Nhãn',r=>r.result.tags.join(', ')],['Bình luận',r=>r.result.evidenceIds.join(', ')]],data.insights)));
}
const leadEligibilityLabels={ELIGIBLE:'Đủ vùng phục vụ',SERVICE_UNSUPPORTED:'Dịch vụ chưa hỗ trợ',
    LOCATION_UNKNOWN:'Chưa rõ khu vực',OUT_OF_SERVICE_AREA:'Ngoài vùng',TRAVEL_CONFIRMATION_REQUIRED:'Cần xác nhận đi lại'};
async function leadScoreConfigurationScreen() {
    const token=++loadId;
    const path='/lead-intelligence/configuration';
    const data=await api(path);
    if(token!==loadId)return;
    const active=data.active;
    const weights=[['intent','Ý định'],['fit','Khả năng phục vụ'],['readiness','Mức sẵn sàng'],
        ['contact','Khả năng liên hệ'],['recency','Tương tác gần']];
    const thresholds=[['hot','Nóng (HOT)'],['warm','Ấm (WARM)'],['potential','Tiềm năng (POTENTIAL)'],['cold','Lạnh (COLD)']];
    const grades={HOT:'Nóng',WARM:'Ấm',POTENTIAL:'Tiềm năng',COLD:'Lạnh',UNQUALIFIED:'Chưa đủ điểm'};
    const details=(keys,src,suffix='')=>keys.map(([k,label])=>[label,src[k]+suffix]);
    const edit=(draft={})=>{
        const number=(k,label,v,min=0)=>f(k,label,'number',v,{min,max:100,required:true});
        formDialog('Sửa cấu hình điểm',[
            ...weights.map(([k,label])=>number(k,'Trọng số: '+label,draft[k]??active.weights[k])),
            ...thresholds.map(([k,label])=>number(k,'Ngưỡng: '+label,draft[k]??active.thresholds[k],1)),
            f('reason','Lý do thay đổi','textarea',draft.reason??'',{required:true,max:300})
        ],async v=>{
            const payload={expectedVersion:active.version,reason:v.reason,
                weights:Object.fromEntries(weights.map(([k])=>[k,v[k]])),
                thresholds:Object.fromEntries(thresholds.map(([k])=>[k,v[k]]))};
            const preview=await api(path+'/preview','POST',payload);
            const confirmation=formDialog('Xem trước cấu hình điểm',[],async()=>{
                const saved=await api(path,'POST',payload);
                await leadScoreConfigurationScreen();
                notice(saved.changed?'Đã áp dụng phiên bản mới.':'Không có thay đổi.');
            },'Chỉ áp dụng cho lần chấm mới. Không ghi đè lịch sử điểm.',{submitLabel:'Áp dụng cấu hình',quiet:true,cancel:()=>edit(v)});
            confirmation.prepend(panel('So sánh trên thang điểm',
                table([['Điểm',r=>r.total],['Hiện tại',r=>grades[r.current]],['Đề xuất',r=>grades[r.proposed]]],preview.scale)),
                panel('Mẫu lead đã có dẫn chứng',preview.examples.length?
                    table([['Lead',r=>'#'+r.leadId],['Hiện tại',r=>r.current+' · '+grades[r.currentGrade]],
                        ['Đề xuất',r=>r.proposed+' · '+grades[r.proposedGrade]]],preview.examples):
                    el('p','muted','Chưa có lead đủ dữ kiện để tính mẫu. Bảng thang điểm vẫn dùng để đối chiếu.')));
        },'Tổng 5 trọng số phải bằng 100. Ngưỡng phải theo thứ tự Lạnh < Tiềm năng < Ấm < Nóng.',
        {submitLabel:'Xem trước thay đổi',quiet:true});
    };
    show(panel('Cấu hình điểm Lead',el('div','row',btn('Về Lead Intelligence',()=>leadIntelligenceCenter()),
        data.ready?btn('Sửa cấu hình',()=>edit()):null),
        data.ready?null:el('p','notice-box','Chỉ xem: SQLite chưa có bảng cấu hình. Quản trị VPS cần chạy migrate-live-replay bằng image mới.'),
        kv([['Phiên bản đang áp dụng',active.version]])),
        panel('Trọng số (tổng 100)',kv(details(weights,active.weights,' điểm'))),
        panel('Ngưỡng tối thiểu',kv(details(thresholds,active.thresholds,' điểm'))),
        panel('Lịch sử phiên bản',table([['Phiên bản',r=>r.policy.version],['Thời điểm',r=>date(r.createdAtUtc)],
            ['Lý do thay đổi',r=>r.reason],['Trọng số',r=>weights.map(([k])=>r.policy.weights[k]).join(' / ')],
            ['Ngưỡng',r=>thresholds.map(([k])=>r.policy.thresholds[k]).join(' / ')]],data.history)));
}
async function leadIntelligenceCenter(page=1,filters={}) {
    const token=++loadId;
    const rows=await api('/lead-intelligence?'+new URLSearchParams({...filters,page}));
    if(token!==loadId)return;
    const filter=(key,title,choices)=>select(key,title,choices,filters[key]||'',true);
    const careLabels={OVERDUE:'Có việc quá hạn',OPEN:'Có việc đang mở',NONE:'Chưa có việc đang mở'};
    const recalculate=()=>formDialog('Chấm lại điểm Lead',[f('ids','Mã Lead, cách nhau bằng dấu phẩy','text','',{required:true})],
        async v=>{
            const leadIds=v.ids.split(',').map(id=>Number(id.trim()));
            if(leadIds.some(id=>!Number.isSafeInteger(id)||id<=0))throw new Error('Mã Lead phải là số nguyên dương.');
            const path='/lead-intelligence/recalculate';
            const preview=await api(path,'POST',{leadIds,preview:true});
            const outcomes=preview.results.map(r=>'#'+r.leadId+' · '+(r.status==='SCORED'?r.total+' '+r.grade:'Không có dẫn chứng hợp lệ'));
            formDialog('Xác nhận chấm lại',[],async()=>{
                const result=await api(path,'POST',{leadIds,preview:false,expectedModel:preview.model});
                await leadIntelligenceCenter(page,filters);
                notice('Đã tính '+result.results.filter(r=>r.status==='SCORED').length+'/'+leadIds.length+' Lead.');
            },outcomes.join(' | '),{quiet:true});
        },'',{submitLabel:'Xem trước',quiet:true});
    show(panel('Lead Intelligence',el('div','row',btn('Danh sách Lead',()=>navigate('leads')),
        admin()?btn('Cấu hình điểm',leadScoreConfigurationScreen):null,
        admin()?btn('Chấm lại theo lô',recalculate):null,
        admin()?btn('Xuất CSV theo bộ lọc',()=>officeCsv('/lead-intelligence/scores.csv?'+new URLSearchParams(filters),'lead-intelligence.csv')):null,
        btn('Lọc điểm Lead',()=>formDialog('Lọc điểm Lead',[
            filter('grade','Phân loại',['HOT','WARM','POTENTIAL','COLD','UNQUALIFIED']),
            filter('eligibility','Phạm vi phục vụ',Object.entries(leadEligibilityLabels)),
            filter('service','Dịch vụ',meta.services),
            filter('phone','Điện thoại',[['yes','Có số'],['no','Chưa có số']]),
            filter('permission','Quyền tư vấn',[['Granted','Đã cấp'],['Withdrawn','Đã rút'],['Unknown','Chưa xác nhận']]),
            filter('care','Công việc',Object.entries(careLabels)),
            f('owner','Mã nhân viên','text',filters.owner),
            f('session','Mã phiên LIVE','number',filters.session),
            filter('sort','Thứ tự',[['recent','Chấm gần nhất'],['score','Điểm cao trước']])],
        v=>leadIntelligenceCenter(1,Object.fromEntries(Object.entries(v).filter(([,value])=>value))),
        '',{submitLabel:'Áp dụng',quiet:true}))),
        table([['Lead',r=>btn(r.name,()=>leadIntelligenceScreen(r.leadId))],['Dịch vụ',r=>r.service],
            ['Điểm',r=>r.total],['Phân loại',r=>r.grade],['Phục vụ',r=>leadEligibilityLabels[r.eligibility]],
            ['Quyền tư vấn',r=>label(r.permission)],['Điện thoại',r=>r.hasPhone?'Có':'Chưa có'],
            ['Công việc',r=>careLabels[r.care]],
            ['Phiên LIVE',r=>'#'+r.sessionId],['Chấm lúc',r=>date(r.createdAtUtc)]],rows),
        morePages(page,rows,30,p=>leadIntelligenceCenter(p,filters))));
}
async function sessionDetail(id,page=1) {
    const token=++loadId;const d=await api('/live/sessions/'+id+'?page='+page);if(token!==loadId)return;
    const replayPath='/live/sessions/'+id+'/replays';
    const replay = d.replayEnabled ? await liveReplayPanel(d.session,replayPath) : null;
    const replayRows=d.replayEnabled&&d.transcriptionEnabled?await api(replayPath).catch(()=>[]):[];
    const jobs=d.transcriptionEnabled?await liveJobPanel(id,replayRows,d.matchingEnabled):null;
    if(token!==loadId)return;
    setActiveNavigation('live');pushRoute('live',id);
    show(panel('Phiên '+d.session.externalRoomId,el('div','row',btn('Danh sách phiên',()=>navigate('live')),btn('Làm mới',()=>sessionDetail(id,page)),
        btn('Lead trong phiên',async()=>{leadFilters={session:id};leadPage=1;await navigate('leads');}),
        d.replayEnabled?btn('Dữ liệu hậu kỳ',()=>sessionIntelligenceReport(id)):null,
        d.replayEnabled&&me.leadScoringEnabled&&d.session.endedAt?btn(d.postLiveAIEnabled?'Xem trước theo quy tắc':'Phân tích toàn bộ phiên',()=>analyzeLiveSession(id)):null,
        d.museEnabled&&d.session.endedAt?liveMuseControls(id):null),
        kv([['Bình luận',d.comments],['Đang chờ',d.pending],['Lỗi',d.failed]]),
        d.gaps?.length?panel('Khoảng gián đoạn đã ghi nhận',table([['Từ',r=>date(r.startedAt)],['Đến',r=>date(r.endedAt)]],d.gaps)):null,
        table([['Thời điểm',r=>date(r.occurredAt)],['Khách',r=>r.leadId?btn(r.displayName||'Mở Lead',()=>openLeadCare(r.leadId)):r.displayName],
            ['Loại',r=>({Comment:'Bình luận',Join:'Vào live',Gift:'Quà tặng',Follow:'Theo dõi',Share:'Chia sẻ',Like:'Thích'})[r.kind]||r.kind],['Nội dung',r=>r.content],['Nhận diện nhu cầu',r=>r.reason],['Xử lý',r=>r.state==='DeadLetter'?btn('Thử lại',async()=>{await api('/live/interactions/'+r.id+'/retry','POST');await sessionDetail(id,page);}):
                r.answered?'Đã trả lời':r.state==='Processed'&&r.kind==='Comment'?btn('Đánh dấu đã trả lời',async()=>{await api('/live/interactions/'+r.id+'/answered','POST');await sessionDetail(id,page);}):label(r.state)]],d.rows),
        morePages(page,d.rows,50,p=>sessionDetail(id,p))), ...[d.postLiveAIEnabled?postLiveSessionPanel(id,token):null,replay,jobs].filter(Boolean));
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
            ['Trạng thái',c=>c.enabled?'Có hiệu lực':'Đã tắt'],['Thao tác',c=>c.enabled?el('div','row',btn('Đổi khóa',async()=>{if(await askBusinessConfirmation('Đổi khóa và thu hồi khóa cũ?'))reveal((await api('/integrations/clients/'+c.id+'/rotate','POST')).token);}),
                btn('Thu hồi',async()=>{if(await askBusinessConfirmation('Thu hồi credential của ứng dụng này?')){await api('/integrations/clients/'+c.id+'/revoke','POST');await navigate('integrations');}})):null]],s.clients)));
}
let inboxSearch='',inboxProvider='',inboxState='',inboxPage=1;
async function inboxScreen(token) {
    const params=new URLSearchParams({page:inboxPage});if(inboxSearch)params.set('q',inboxSearch);if(inboxProvider)params.set('provider',inboxProvider);if(inboxState)params.set('state',inboxState);
    const rows=await api('/conversations?'+params);if(token!==loadId)return;
    show(panel('Hội thoại',el('div','row',searchBox(inboxSearch,async q=>{inboxSearch=q;inboxPage=1;await navigate('inbox');},'Tìm khách hàng'),
        btn('Lọc hội thoại',()=>formDialog('Lọc hội thoại',[select('provider','Kênh',careProviders,inboxProvider,true),select('state','Trạng thái',[['Unread','Chưa đọc'],['Paused','Nhân viên tiếp quản']],inboxState,true)],
            async v=>{inboxState=v.state;inboxProvider=v.provider;inboxPage=1;await navigate('inbox');})),admin()?btn('Liên kết hội thoại',()=>bindThread()):null),
        rows.length ? table([['Khách hàng',c=>btn(c.name,()=>messagesScreen(c.id))],['Kênh',c=>c.provider],['Tin gần nhất',c=>date(c.lastMessageAt)],['Trạng thái',c=>c.unread?'Chưa đọc':'Đã đọc']],rows)
            : el('p','empty','Chưa có hội thoại phù hợp.'),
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
function interactionSource(e) { return e.source==='LeadEvent'?'Lịch sử Lead':label(e.source); }
function interactionDetail(e) {
    const states=e.source==='LeadEvent'?e.detail?.match(/^([A-Za-z]+) → ([A-Za-z]+)$/):null;
    return states?label(states[1])+' → '+label(states[2]):e.detail;
}
async function contactTimeline(contact,page=1) {
    const token=++loadId;const rows=await api('/contacts/'+contact.id+'/interactions?page='+page);
    if(token!==loadId)return;
    show(panel('Lịch sử '+contact.name,btn('Hồ sơ cá nhân',()=>navigate('contacts')),
        table([['Thời điểm',x=>date(x.at)],['Nguồn',interactionSource],['Nội dung',interactionDetail],['Người thao tác',x=>x.actorName]],rows),
        morePages(page,rows,50,p=>contactTimeline(contact,p))));
}
async function openLeadCare(id,page=1,source='') {
    const token=++loadId;const [x,c,history]=await Promise.all([api('/leads/'+id),api('/leads/'+id+'/care'),api('/leads/'+id+'/interactions?page='+page+'&source='+encodeURIComponent(source))]);
    if(token!==loadId)return;setActiveNavigation('leads');
    const profile=c.profile?.username;
    show(panel('Chăm sóc '+x.contact.name,el('div','row',btn('Chi tiết Lead',()=>leadDetail(id)),
        me.careCopilotEnabled?btn('Trợ lý chăm sóc',()=>careQueue(1,'',id)):null,
        me.leadScoringEnabled?btn('Điểm và dẫn chứng',()=>leadIntelligenceScreen(id)):null,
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
        panel('Lịch sử tương tác',el('div','row',...['','LeadEvent','LIVE','Message','Activity','Care','Automation','Enrollment'].map(k=>btn(k?interactionSource({source:k}):'Tất cả',()=>openLeadCare(id,1,k),k===source?'primary':''))),
            table([['Thời điểm',e=>date(e.at)],['Nguồn',interactionSource],['Nội dung',interactionDetail],['Người thao tác',e=>e.actorName]],history),morePages(page,history,50,p=>openLeadCare(id,p,source))));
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

const careStates={WAIT_TIKTOK:'Chờ khách inbox TikTok / xác nhận quyền',VERIFY_ZALO:'Chờ kết nối hoặc xác nhận Zalo',
    READY:'Có hội thoại và quyền tư vấn',HANDOFF:'Cần nhân viên xử lý',CHECK_FIT:'Cần xác minh khu vực hoặc dịch vụ',
    BLOCKED:'Khách đã rút quyền kênh này',BOOKED:'Đã đặt lịch',CLOSED:'Đã ghi danh / đã đóng'};
const careDelivery={Draft:'Nháp nội bộ',Cancelled:'Đã hủy',AwaitingApproval:'Nháp chờ duyệt',Approved:'Đã duyệt, chưa gửi',Delivered:'Đã giao',Sent:'Đã gửi',Failed:'Gửi lỗi'};
async function careQueue(page=1,state='',id=null){
    const token=++loadId;
    const params=new URLSearchParams({page,state});if(id)params.set('leadId',id);
    const rows=await api('/care-copilot/queue?'+params);if(token!==loadId)return;
    show(panel('Hàng đợi chăm sóc',el('p','muted','Điểm ưu tiên không phải quyền liên hệ. Trợ lý chỉ tạo nháp nội bộ, không gửi tin.'),
        el('div','row',btn('Tất cả',()=>careQueue()),...Object.entries(careStates).map(([k,v])=>btn(v,()=>careQueue(1,k),state===k?'primary':''))),
        table([['Lead / dịch vụ',r=>btn(r.name+' · '+r.service,()=>openLeadCare(r.leadId))],
            ['Ưu tiên',r=>r.score+' · '+label(r.grade)],['Phụ trách',r=>r.ownerName],['Khu vực',r=>r.eligibility],
            ['Kênh',r=>r.channel+(r.hasPhone&&r.channel==='TikTok'?' · chưa chuyển sang Zalo':'')],
            ['Quyền tư vấn',r=>({Granted:'Đã đồng ý',Unknown:'Chưa xác nhận',Withdrawn:'Đã rút'}[r.permission]||r.permission)],
            ['Bước kế tiếp',r=>careStates[r.state]],['Việc / hạn',r=>(r.taskTitle||'Chưa lập việc')+' · '+date(r.dueAt)],
            ['Câu gần nhất qua kênh',r=>r.lastInbound],['Trạng thái tin ra',r=>careDelivery[r.lastOutboundState]||r.lastOutboundState||'Chưa có'],
            ['Xử lý',r=>el('div','row',btn('Lead 360',()=>openLeadCare(r.leadId)),
                !['CLOSED','BLOCKED'].includes(r.state)?btn('Giao việc',()=>taskForm({leadId:r.leadId},()=>careQueue(page,state,id))):null,
                r.threadId?btn('Lịch sử kênh',()=>messagesScreen(r.threadId)):null,
                r.state==='READY'?btn('Tra kho tri thức',()=>carePreview(r)):null)]],rows),
        morePages(page,rows,30,p=>careQueue(p,state,id))));
}
function carePreview(row){
    return formDialog('Tra cứu bản đã duyệt',[f('question','Câu hỏi cần trả lời','textarea',row.lastInbound||'',{required:true,max:512,wide:true})],
        async v=>{
            const path='/care-copilot/'+row.leadId+'/preview', response=await api(path,'POST',v);
            const ok=response.status==='Draft';
            show(panel(ok?'Bản nháp nội bộ':'Cần nhân viên xử lý',
                ok?el('p','',response.answer):el('p','','Không có câu trả lời đủ căn cứ. Không gửi phản hồi tự động.'),
                ok?kv([['Mục / phiên bản',response.itemId+' · '+response.version],['Văn bản',response.documentNumber],
                    ['Điều khoản',response.provision],['Nguồn',link('Mở nguồn chính thức',response.sourceUrl)]]):null,
                ok?btn('Lưu nháp vào hội thoại',async()=>{
                    await api(path,'POST',{...v,save:true,itemId:response.itemId,version:response.version,proof:response.proof,threadId:row.threadId,inboundId:row.inboundId});
                    await messagesScreen(row.threadId);
                }):null,btn('Về Lead 360',()=>openLeadCare(row.leadId))));
        });
}

const legalKbApi='/admin/legal-kb';
const kbText=(n,t,v='',max=2000)=>f(n,t,'textarea',v,{required:true,wide:true,max});
const kbReason=()=>kbText('reason','Lý do / căn cứ cho thao tác');
function kbConfirm(title,action){return formDialog(title,[kbReason()],action,'Thao tác nội bộ có ghi nhật ký.',{submitLabel:title});}
async function legalKbDesk(filter=''){
    const token=++loadId;
    let rows;
    try{rows=(await api(legalKbApi+'/items')).items;}catch(err){
        if(token!==loadId)return;
        show(panel('Kho tri thức GPLX',el('p','',err.message),btn('Khởi tạo kho',async()=>{await api(legalKbApi+'/init','POST',{});await legalKbDesk();}),btn('Về danh sách Lead',()=>navigate('leads'))));return;
    }
    if(token!==loadId)return;
    const matching=rows.filter(x=>!filter || [x.state,x.verdict].some(v=>String(v||'').toLowerCase()===filter));
    const file=el('input');file.type='file';file.accept='.json,application/json';
    const inspect=async()=>{const selected=file.files[0];if(!selected||selected.size>20*1024*1024)throw Error('Chọn gói JSON đã chuẩn hóa, tối đa 20 MiB.');
        const batch=JSON.parse(await selected.text()),result=await api(legalKbApi+'/import?dryRun=true','POST',batch);
        show(panel('Báo cáo kiểm tra trước khi nhập',el('pre','kb-document',JSON.stringify(result,null,2)),
            btn('Xác nhận nhập nội bộ',async()=>{const imported=await api(legalKbApi+'/import?dryRun=false','POST',batch);
                show(panel('Kết quả nhập nội bộ',el('pre','kb-document',JSON.stringify(imported,null,2)),btn('Về kho',()=>legalKbDesk())));}),btn('Hủy',()=>legalKbDesk())));};
    show(panel('Kho tri thức GPLX',el('p','muted','Kho nội bộ. Nhập dữ liệu không đồng nghĩa với xác minh, duyệt hoặc xuất bản.'),
        el('div','row',btn('Đăng ký nguồn',()=>legalKbSources()),btn('Sổ theo dõi và đính chính',()=>legalKbRegistry()),el('label','','Gói JSON nội bộ',file),btn('Kiểm tra trước khi nhập',inspect)),
        el('div','row',...([['','Tất cả'],['review','Cần rà soát'],['quarantine','Cách ly'],['khong_kiem_chung_duoc','Chưa kiểm chứng được'],['published','Đã xuất bản']].map(([k,v])=>btn(v,()=>legalKbDesk(k),k===filter?'primary':'')))),
        el('p','muted',matching.length+' / '+rows.length+' mục'),table([['Mục',r=>btn(r.title||r.slug,()=>legalKbDetail(r.slug))],
            ['Phiên bản',r=>r.version],['Trạng thái',r=>r.state],['Kết quả rà soát',r=>r.verdict],['Phân loại nhập',r=>r.priorStatus]],matching)));
}
async function legalKbDetail(slug){
    const token=++loadId,path=legalKbApi+'/items/'+encodeURIComponent(slug),d=await api(path);
    if(token!==loadId)return;
    const transitions=[['verify','Xác minh khẳng định'],['approve','Phê duyệt'],['publish','Xuất bản cho trợ lý'],['unpublish','Ngừng xuất bản']];
    const newVersion=()=>formDialog('Tạo phiên bản rà soát',[
        f('title','Tiêu đề','text',d.title,{required:true}),kbText('body','Nội dung nội bộ',d.body,50000),
        kbText('claims','Các khẳng định và bằng chứng (JSON)',JSON.stringify(d.claims||[],null,2),65000),
        kbReason()],async v=>{const claims=JSON.parse(v.claims);if(!Array.isArray(claims))throw Error('Cần danh sách khẳng định JSON.');
            await api(path+'/review','POST',{...v,claims,version:d.version});await legalKbDetail(slug);},
        'Mỗi khẳng định cần id, text, question, sourceId, provision, quote, service, region, effectiveFrom (YYYY-MM-DD); effectiveTo là ngày kết thúc không bao gồm. Giữ nguyên điều kiện, ngoại lệ và mâu thuẫn chưa giải quyết. Hai quản trị viên khác nhau phải xác minh và phê duyệt.');
    show(panel(d.title||slug,kv([['Mã',slug],['Phiên bản',d.version],['Trạng thái',d.state],['Xác minh',d.verificationStatus],['Xuất bản',d.publicationStatus],['Kết quả rà soát',d.verdict],['Phân loại nhập',d.priorStatus]]),
        el('p','',d.body),table([['Khẳng định',x=>x.text],['Câu hỏi',x=>x.question],['Mã nguồn',x=>x.sourceId],['Điều khoản',x=>x.provision],
            ['Trích dẫn',x=>x.quote],['Dịch vụ',x=>x.service],['Khu vực',x=>x.region]],d.claims||[]),
        el('div','row',btn('Sửa thành phiên bản mới',newVersion),...transitions.filter(([a])=>({Review:'verify',Verified:'approve',Approved:'publish',Published:'unpublish'}[d.state]===a)).map(([action,label])=>btn(label,()=>kbConfirm(label,async v=>{
            await api(path+'/'+action,'POST',{version:d.version,reason:v.reason});await legalKbDetail(slug);
        })))),el('details','',el('summary','','Dữ liệu nhập ban đầu (chỉ đọc)'),el('pre','kb-document',JSON.stringify(d.raw||{},null,2))),table([['Phiên bản',r=>r.version],['Trạng thái',r=>r.state],['Xử lý',r=>r.state==='Published' && r.version!==d.version?btn('Ngừng xuất bản v'+r.version,()=>kbConfirm('Ngừng xuất bản',async v=>{await api(path+'/unpublish','POST',{version:r.version,reason:v.reason});await legalKbDetail(slug);})):null]],d.versions||[]),el('h3','','Xác nhận độc lập'),table([['Phiên bản',x=>x.version],['Bước',x=>x.phase],['Người xác nhận',x=>x.actor],['Thời điểm',x=>date(x.atUtc)]],d.attestations||[]),el('h3','','Nhật ký thao tác'),table([['Phiên bản',x=>x.version],['Thao tác',x=>x.action],['Người thực hiện',x=>x.actor],['Lý do',x=>x.reason],['Thời điểm',x=>date(x.atUtc)]],d.history||[]),btn('Về kho',()=>legalKbDesk())));
}
async function legalKbSources(){
    const token=++loadId, data=await api(legalKbApi+'/sources');if(token!==loadId)return;
    const edit=(s={})=>formDialog('Ghi nhận nguồn pháp lý',[
        ...[['id','Mã nguồn'],['documentNumber','Số văn bản'],['title','Tên nguồn'],['url','URL chính thức']].map(([k,t])=>f(k,t,'text',s[k]||'',{required:true})),
        select('status','Trạng thái nguồn',[['Unverified','Chưa xác minh'],['VerifiedEffective','Đã xác minh, còn hiệu lực'],['Expired','Hết hiệu lực'],['Withdrawn','Thu hồi'],['PartiallyEffective','Hiệu lực một phần'],['Draft','Dự thảo']],s.status||'Unverified'),f('effectiveFrom','Hiệu lực từ','date',s.effectiveFrom||'',{required:true}),f('effectiveTo','Hết hiệu lực','date',s.effectiveTo||''),
        kbText('body','Nội dung nguồn / bằng chứng',s.body||'',100000),kbReason()],async v=>{await api(legalKbApi+'/sources','POST',{...v,effectiveTo:v.effectiveTo||null});await legalKbSources();});
    show(panel('Đăng ký nguồn pháp lý',btn('Thêm nguồn',()=>edit()),table([['Mã',s=>s.id],['Văn bản',s=>s.documentNumber],['Tên',s=>s.title],
        ['Hiệu lực',s=>s.status],['URL',s=>s.url],['Cập nhật',s=>btn('Mở nguồn',()=>edit(s))]],data.sources||[]),btn('Về kho',()=>legalKbDesk())));
}

async function legalKbRegistry(){
    const token=++loadId,data=await api(legalKbApi+'/registry-notes');if(token!==loadId)return;
    show(panel('Sổ theo dõi và đính chính',el('p','muted','Dự thảo và các lưu ý chỉ dùng để rà soát, không phải nguồn trả lời khách.'),
        ...[['manifest','Thống kê và dấu vết nhập'],['watchlist','Dự thảo / lộ trình'],['corrections','Đính chính'],['sourceUpdates','Nguồn cần cập nhật']].map(([k,t])=>
            el('details','kb-record',el('summary','',t),el('pre','kb-document',JSON.stringify(data[k]||[],null,2)))),btn('Về kho',()=>legalKbDesk())));
}
