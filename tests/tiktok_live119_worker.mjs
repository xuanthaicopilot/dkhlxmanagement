// Isolated synthetic transport fixture; never use as a production worker.
import {createInterface} from 'node:readline';
import {createWorker} from '/app/live-worker/index.mjs';
const worker=createWorker({connectFactory:async(uid,h)=>{
  const room=uid==='qa_direct_one'?'7999000123001':'7999000123002';
  const timer=setTimeout(()=>{
    const t=Date.now();
    const shared={userId:'7123456789012345678',uniqueId:'fixture_one'};
    const generic={userId:'7123456789012345679',uniqueId:'fixture_two'};
    const other={userId:'7123456789012345680',uniqueId:'fixture_three'};
    const exam={userId:'7123456789012345681',uniqueId:'fixture_four'};
    const msg=(n,user,content)=>({msgId:'799900000000'+n,user,roomId:room,createTime:t,...content});
    const joint=msg(1,shared,{});
    h.onJoin(joint);h.onJoin(joint);
    h.onGift(msg(2,shared,{giftName:'Rose'}));
    h.onFollow(msg(3,shared,{}));
    h.onShare(msg(4,shared,{}));
    h.onChat(msg(5,shared,{comment:uid==='qa_direct_one'?'học bằng A1 học phí bao nhiêu?':'học bằng C1 học phí bao nhiêu?'}));
    h.onChat(msg(6,generic,{comment:'ở đâu vậy bạn'}));
    h.onChat(msg(7,generic,{comment:'bao nhiêu tiền bạn'}));
    h.onChat(msg(8,generic,{comment:'xin chào'}));
    h.onChat(msg(9,generic,{comment:'bé nhà mình khỏe, cảm ơn'}));
    h.onChat(msg(10,other,{comment:'bé nhà mình muốn thi lại lý thuyết khi nào?'}));
    h.onChat(msg(11,exam,{comment:'thi ở đâu ạ?'}));
  },500);
  return {roomId:room,startTime:Math.floor(Date.now()/1000),disconnect:async()=>clearTimeout(timer)};
}});
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const m=JSON.parse(line);
  if(m.cmd==='stop')break;
  await worker.handleCommand(m);
}
await worker.stopAll();
