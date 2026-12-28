(() => {
  'use strict';
  const prefix='#/zalo-bridge/';
  if(location.hash.startsWith(prefix)){
    const token=location.hash.slice(prefix.length);
    history.replaceState(null,'',location.pathname+location.search+(document.getElementById('app')?'#/contacts':''));
    if(document.getElementById('app'))window.dkhlxPwaShareToken=token;
    else {
      const msg=document.createElement('p');
      msg.setAttribute('role','status');msg.textContent='Cần đăng nhập DKHLX trước, sau đó chia sẻ lại nội dung từ Zalo. Không lưu nội dung vào màn hình đăng nhập.';
      document.body.prepend(msg);
    }
  }
  if('serviceWorker' in navigator&&window.isSecureContext) {
    navigator.serviceWorker.register('/dkhlx-pwa-sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>{});
  }
})();
