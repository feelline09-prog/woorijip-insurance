self.addEventListener('push',e=>{
 const test=e.data?.json()?.type==='test';
 e.waitUntil(self.registration.showNotification('우리집 알뜰 보험비서',{body:test?'갤럭시 테스트 알림입니다.':'새 상담 신청이 있습니다.',lang:'ko'}))
});
self.addEventListener('notificationclick',e=>{
 e.notification.close();
 e.waitUntil((async()=>{
 const home=self.registration.scope+'index.html';
 for(const c of await clients.matchAll({type:'window',includeUncontrolled:true})){
  if(c.url===home){await c.navigate(home);return c.focus()}
 }
 return clients.openWindow(home)
 })())
});
