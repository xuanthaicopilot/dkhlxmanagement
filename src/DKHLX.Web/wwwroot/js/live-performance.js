'use strict';

let liveMetricsFilter={group:'day',channel:'',from:'',to:'',page:1};
let liveMetricsTrend='comments';
const liveMetricsCompare=new Map();
const liveMetricsNumber=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1});
const liveMetricsPercent=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1,style:'percent'});
const liveMetricsDayFormat=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric'});
const liveMetricsTime=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'});
const liveMetricsN=x=>x==null?'—':liveMetricsNumber.format(x);
const liveMetricsRateFmt=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
const liveMetricsRate=x=>x==null?'—':liveMetricsRateFmt.format(x);
const liveMetricsPct=x=>x==null?'—':liveMetricsPercent.format(x);
const liveMetricsDay=d=>liveMetricsDayFormat.format(new Date(d+'T00:00:00Z'));
const liveMetricsStamp=d=>liveMetricsTime.format(new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(d)?d:d+'Z'));
const liveMetricsQuality={measured:'Đã đóng · đủ mốc giờ',open:'Chưa chốt giờ kết thúc',gap:'Có gián đoạn ghi nhận',short:'Thiếu thời lượng hoặc dưới 1 phút'};
const liveMetricsOptions=[['comments','Bình luận thu được'],['commenters','Lượt tài khoản bình luận'],['commentsPerMinute','Bình luận/phút']];

function liveMetricsSelect(label,choices,value){
    const n=el('select','');
    n.setAttribute('aria-label',label);
    for(const [k,name] of choices){const o=el('option','',name);o.value=k;n.append(o);}
    n.value=value;
    return n;
}

function liveMetricsStart(d,amount){
    const t=new Date(d+'T00:00:00Z');
    t.setUTCDate(t.getUTCDate()+amount);
    return t.toISOString().slice(0,10);
}

function liveMetricsTrendView(d,metricKey){
    const points=d.periods.map(p=>({...p,value:p.stats[metricKey]}));
    const max=Math.max(1,...points.map(p=>p.value??0));
    const chosen=liveMetricsOptions.find(r=>r[0]===metricKey)?.[1];
    return el('div','live-metrics-chart',points.map(p=>{
        const day=liveMetricsDay(p.start)+(p.start===p.end?'':' – '+liveMetricsDay(p.end));
        const meter=el('meter','');meter.min=0;meter.max=max;meter.value=p.value??0;meter.setAttribute('aria-hidden','true');
        return el('div','live-metrics-bar',el('span','',day,p.partial?' *':''),
            p.value==null?el('span','muted small','Không đủ mốc'):meter,
            el('strong','',(metricKey==='commentsPerMinute'?liveMetricsRate:liveMetricsN)(p.value)),
            el('small','muted',p.stats.sessions+' phiên'+(metricKey==='commentsPerMinute'?' · '+p.stats.eligibleSessions+' tính được':'')));
    }),el('p','muted small',chosen+' · * Tuần/tháng chỉ có một phần nằm trong khoảng lọc.'));
}

function liveMetricsComparison(){
    const rows=[...liveMetricsCompare.values()];
    if(rows.length<2)return el('p','muted','Tick 2–4 phiên trong danh sách để đặt cạnh nhau.');
    const entries=[
        ['Kênh / bắt đầu',x=>x.channel+' · '+liveMetricsStamp(x.startedAt)],
        ['Bình luận thu được',x=>liveMetricsN(x.comments)],
        ['Tài khoản bình luận',x=>liveMetricsN(x.commenters)],
        ['Bình luận/phút',x=>liveMetricsRate(x.commentsPerMinute)],
        ['Phút ghi nhận',x=>liveMetricsN(x.durationMinutes)],
        ['Tỷ lệ bình luận lặp',x=>liveMetricsPct(x.repeatRate)],
        ['Dữ liệu phiên',x=>liveMetricsQuality[x.quality]]
    ];
    return el('div','live-metrics-compare',rows.map(r=>el('section','live-metrics-card',el('h3','','Phiên #'+r.id),kv(entries.map(([k,f])=>[k,f(r)])))));
}

async function livePerformanceScreen(token) {
    const d=await api('/live/performance?'+new URLSearchParams(Object.entries(liveMetricsFilter).filter(([,v])=>v!=='')));
    if(token!==loadId)return;
    const t=d.totals;
    const chan=liveMetricsSelect('Kênh LIVE',[['','Tất cả kênh'],...d.channels.map(c=>[c.id,(c.displayName||(c.username?'@'+c.username:'Kênh #'+c.id))+(c.archived?' (đã lưu trữ)':'')])],d.channel??'');
    const group=liveMetricsSelect('Nhóm thời gian',[['day','Ngày'],['week','Tuần'],['month','Tháng']],d.group);
    const from=el('input',''),to=el('input','');
    from.type=to.type='date';from.value=d.from;to.value=d.to;from.required=to.required=true;
    from.setAttribute('aria-label','Từ ngày');to.setAttribute('aria-label','Đến ngày');
    const apply=el('button','primary','Áp dụng');apply.type='submit';
    const filters=el('form','live-metrics-filters',
        el('label','','Kênh LIVE',chan),el('label','','Từ ngày',from),el('label','','Đến ngày',to),
        el('label','','Gom theo',group),apply);
    filters.addEventListener('submit',e=>{
        e.preventDefault();
        if(from.value>to.value){notice('Từ ngày phải trước hoặc bằng Đến ngày.',true);return;}
        liveMetricsCompare.clear();
        liveMetricsFilter={channel:chan.value,from:from.value,to:to.value,group:group.value,page:1};
        navigate('live-performance');
    });
    const preset=(days,mode)=>{from.value=liveMetricsStart(d.to,1-days);to.value=d.to;group.value=mode;filters.requestSubmit();};
    const trend=liveMetricsSelect('Chỉ số biểu đồ',liveMetricsOptions,liveMetricsTrend);
    const trendWrap=el('div','',liveMetricsTrendView(d,liveMetricsTrend));
    trend.addEventListener('change',()=>{liveMetricsTrend=trend.value;trendWrap.replaceChildren(liveMetricsTrendView(d,trend.value));});
    const compare=el('div','',liveMetricsComparison());
    const compareStatus=el('span','small muted',liveMetricsCompare.size+'/4 phiên');compareStatus.setAttribute('role','status');
    const grid=el('div','');
    function refreshComparison(){compare.replaceChildren(liveMetricsComparison());compareStatus.textContent=liveMetricsCompare.size+'/4 phiên';}
    const cols=[
        ['Chọn',r=>{
            const check=el('input','');check.type='checkbox';check.checked=liveMetricsCompare.has(r.id);
            if(check.checked)liveMetricsCompare.set(r.id,r);
            check.setAttribute('aria-label','So sánh phiên '+r.id);
            check.addEventListener('change',()=>{
                if(check.checked&&liveMetricsCompare.size>=4){check.checked=false;notice('Chỉ đặt cạnh nhau tối đa 4 phiên.',true);return;}
                if(check.checked)liveMetricsCompare.set(r.id,r);else liveMetricsCompare.delete(r.id);
                refreshComparison();
            });
            return check;
        }],
        ['Phiên / kênh',r=>el('div','',btn('#'+r.id,()=>sessionDetail(r.id),'ghost'),el('div','small',r.channel))],
        ['Bắt đầu (VN)',r=>liveMetricsStamp(r.startedAt),r=>r.startedAt],
        ['Phút ghi nhận',r=>liveMetricsN(r.durationMinutes),r=>r.durationMinutes],
        ['Bình luận',r=>liveMetricsN(r.comments),r=>r.comments],
        ['Tài khoản',r=>liveMetricsN(r.commenters),r=>r.commenters],
        ['Bình luận/phút',r=>liveMetricsRate(r.commentsPerMinute),r=>r.commentsPerMinute],
        ['Tỷ lệ bình luận lặp',r=>liveMetricsPct(r.repeatRate),r=>r.repeatRate],
        ['Chất lượng dữ liệu',r=>liveMetricsQuality[r.quality]]
    ];
    grid.append(d.rows.length?table(cols,d.rows):el('p','empty','Không có phiên bắt đầu trong khoảng đã chọn.'));
    refreshComparison();
    const excluded=t.sessions-t.eligibleSessions;
    const quality=excluded?excluded+' phiên không tính bình luận/phút (chưa đóng, quá ngắn hoặc có gián đoạn).':'';
    const page=(n)=>{liveMetricsFilter.page=n;navigate('live-performance');};
    const prev=btn('Trước',()=>page(d.page-1)),next=btn('Sau',()=>page(d.page+1));
    prev.disabled=d.page<=1;next.disabled=d.page>=d.pageCount;
    const pagination=el('div','pagination',prev,el('span','muted',`Trang ${d.page} / ${d.pageCount} · ${d.total} phiên`),next);
    show(panel('Dashboard hiệu quả LIVE',
            el('p','muted','Đo tương tác của các phiên TikTok LIVE được DKHLX ghi nhận. Mốc ngày dùng giờ Việt Nam và tính theo lúc bắt đầu phiên.'),
            filters,el('div','row',btn('14 ngày',()=>preset(14,'day')),btn('84 ngày',()=>preset(84,'week')),btn('365 ngày',()=>preset(365,'month')))),
        el('div','metrics',
            metric('Phiên LIVE',liveMetricsN(t.sessions),'Theo ngày bắt đầu'),
            metric('Bình luận thu được',liveMetricsN(t.comments),'Chỉ bình luận, không cộng lượt vào hay lượt thích'),
            metric('Lượt tài khoản bình luận',liveMetricsN(t.commenters),'Một tài khoản được tính một lần trong mỗi phiên'),
            metric('Bình luận/phút',liveMetricsRate(t.commentsPerMinute),t.eligibleSessions+'/'+t.sessions+' phiên đủ điều kiện'),
            metric('Tỷ lệ bình luận lặp',liveMetricsPct(t.repeatRate),'Tài khoản bình luận ≥2 lần / tài khoản đã bình luận'),
            metric('Tỷ lệ người xem bình luận',d.viewerCommentRate==null?'Chưa đo được':liveMetricsPct(d.viewerCommentRate),'Cần tổng người xem duy nhất cùng phiên')),
        el('p','notice-box',quality,' ',t.unidentifiedComments?liveMetricsN(t.unidentifiedComments)+' bình luận chưa có ID; vẫn tính vào số bình luận, không tính vào số tài khoản. ':'',
            'Bình luận/phút toàn kỳ = tổng bình luận có mốc giờ hợp lệ ÷ tổng số phút của các phiên đủ điều kiện. Không lấy trung bình các tỷ lệ riêng lẻ.'),
        panel('Xu hướng theo kỳ',el('label','live-metrics-trend-label','Chỉ số biểu đồ ',trend),trendWrap),
        panel('Đặt phiên cạnh nhau',el('div','row',compareStatus,btn('Bỏ chọn tất cả',()=>{
            liveMetricsCompare.clear();for(const node of grid.querySelectorAll('input[type="checkbox"]'))node.checked=false;
            refreshComparison();
        })),compare),
        panel('Danh sách phiên LIVE',grid,pagination));
}
