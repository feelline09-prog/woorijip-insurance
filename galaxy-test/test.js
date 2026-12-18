'use strict';
const el=id=>document.getElementById(id), go=el('go'), off=el('off'), local=el('local');
const show=(s,ok=false)=>{el('state').textContent=s;el('state').dataset.ok=ok?'yes':'no'};
const enc=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const json=obj=>enc(new TextEncoder().encode(JSON.stringify(obj)));
const pause=t=>new Promise(resolve=>setTimeout(resolve,t));
let reg,seen=false;
function busy(v){go.disabled=off.disabled=local.disabled=v}
function receive(clicked){seen=true;show(clicked?'테스트 알림을 열었습니다. 실제 상담 접수는 아직 연결되지 않았습니다.':'이 기기에서 푸시를 받았습니다. 휴대폰 알림창을 내려 확인하세요.',true)}
async function allow(){
 if(Notification.permission==='granted'||await Notification.requestPermission()==='granted')return true;
 show('알림을 허용해야 합니다. Chrome의 사이트 설정에서 이 주소의 알림을 허용한 뒤 다시 눌러 주세요.');return false
}
async function remove(){
 const s=await reg.pushManager.getSubscription();
 if(s&&!await s.unsubscribe()&&await reg.pushManager.getSubscription())throw Error('unsubscribe');
}
async function run(){
 busy(true);seen=false;
 try{
  if(!await allow())return;
  show('이 기기의 테스트용 알림을 등록하고 있습니다.');
  await remove();
  // One test per key. The non-exportable signing key stays in this browser.
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const key=await crypto.subtle.exportKey('raw',pair.publicKey);
  const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  const endpoint=sub.endpoint;
  if(new URL(endpoint).origin!=='https://fcm.googleapis.com'){await remove();show('갤럭시 기본 브라우저 대신 Chrome 일반 탭에서 열어 주세요.');return}
  const content=json({typ:'JWT',alg:'ES256'})+'.'+json({aud:'https://fcm.googleapis.com',exp:Math.floor(Date.now()/1000)+1200,sub:location.origin});
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,new TextEncoder().encode(content));
  show('테스트 알림을 요청했습니다. 잠시 기다려 주세요.');
  const res=await fetch('/api/galaxy-test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:enc(key),token:content+'.'+enc(sig),endpoint}),signal:AbortSignal.timeout(12000)});
  const result=await res.json();
  if(seen)return;
  if(res.ok&&result.state==='accepted')show('푸시 서버가 발송 요청을 받았습니다. 휴대폰 알림창에서 도착 여부를 확인하세요.');
  else show('요청 실패 ('+result.state+'). 15초 후 다시 시도하세요.');
 }catch(e){if(!seen)show('연결 실패 ('+e.name+'). 아래 알림 표시 확인 버튼으로 기기 권한을 점검하세요.')}
 finally{go.textContent='테스트 알림 다시 받기';busy(false)}
}
async function init(){
 busy(true);
 if(!window.isSecureContext||!navigator.serviceWorker||!window.PushManager||!window.Notification){show('갤럭시의 Chrome 일반 탭에서 이 주소를 다시 열어 주세요.');go.textContent='Chrome에서 열어 주세요';return}
 navigator.serviceWorker.addEventListener('message',e=>{if(e.data==='push-shown'||e.data==='push-clicked')receive(e.data==='push-clicked')});
 await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
 reg=await Promise.race([navigator.serviceWorker.ready,pause(12000).then(()=>{throw Error()})]);
 if(reg.scope!==new URL('./',location.href).href)throw Error();
 go.onclick=run;
 local.onclick=async()=>{try{if(await allow()){await reg.showNotification('휴대폰 표시 확인',{body:'이 알림은 서버를 거치지 않았습니다.'});show('기기에서 알림 표시를 요청했습니다. 실제 푸시 수신은 위 버튼으로 확인하세요.')}}catch{show('휴대폰의 Chrome 알림 권한을 확인하세요.')}};
 off.onclick=async()=>{busy(true);try{await remove();show('테스트 기기 등록을 해제했습니다.')}catch{show('등록 해제에 실패했습니다. 다시 시도해 주세요.')}finally{busy(false)}};
 busy(false);go.textContent='알림 허용하고 테스트 받기';
 if(location.hash==='#received'){history.replaceState(null,'',location.pathname);receive(true)}
 else if(!seen)show('준비됐어요. 위 버튼을 누르세요.');
}
init().catch(()=>{show('연결 준비에 실패했습니다. 새로고침 후 다시 시도하세요.');go.textContent='새로고침';go.disabled=false;go.onclick=()=>location.reload()});
