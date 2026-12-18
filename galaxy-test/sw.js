// Restricted to the /galaxy-test/ scope. No fetch interception or offline cache.
self.addEventListener('install', e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>e.waitUntil((async()=>{
  await self.registration.showNotification('우리집 알뜰 보험비서',{body:'새 상담 신청이 있습니다. (수신 테스트)',tag:'galaxy-check',data:{test:true},lang:'ko'});
  const tabs=await self.clients.matchAll({type:'window'});
  for(const tab of tabs)tab.postMessage('push-shown');
})()));
self.addEventListener('notificationclick',e=>e.waitUntil((async()=>{
  e.notification.close();
  const home=new URL('index.html',self.registration.scope);
  if(e.notification.data?.test)home.hash='received';
  for(const t of await self.clients.matchAll({type:'window'})){
    if(new URL(t.url).pathname===home.pathname){if(e.notification.data?.test)t.postMessage('push-clicked');return t.focus()}
  }
  return self.clients.openWindow(home.href);
})()));
