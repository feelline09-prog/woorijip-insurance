const C=require('node:crypto');
const slots=['시간 무관','오전','오후','저녁'];
const topics=['종합보장 점검','암 치료비·통원비·간병비','20·30년납 종신·상속플랜','3대 최대범위 납입면제 플랜','기존 보험 리모델링','내가 낸 보험료, 언제까지 내야 하는지 점검','20·30대 맞춤 암 치료비·통원비·비갱신 구성','20·30년납 종신·상속 유동성 플랜','소액암·뇌출혈 등 좁은 조건인지 점검'];
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
function service(db,env,push){
 const days=Number(env.HOLD_DAYS),owner=env.COLLECTOR?.trim(),secret=env.ADMIN_SECRET;
 const key=Buffer.from(env.INBOX_KEY||'','hex');
 const consentReady=!!owner&&Number.isInteger(days)&&days>0;
 if(key.length!==32||!secret||secret.length<32||!env.SITE_ORIGIN)throw Error('setup');
 const tag=v=>C.createHmac('sha256',secret).update(v).digest('hex');
 const notice='수집·이용 주체는 '+owner+'입니다. 요청하신 보험 상담과 연락을 위해 성함, 휴대폰 번호, 관심 분야, 희망 시간, 신청 경로와 접수 시각을 수집합니다. 상담 목적 달성 시 삭제하며 접수 후 최대 '+days+'일 보관합니다. 동의를 거부할 수 있으나 거부 시 전화 상담을 신청할 수 없습니다.';
 const version=tag('consent-v1:'+notice);
 function seal(data,aad){
  const nonce=C.randomBytes(12),cipher=C.createCipheriv('aes-256-gcm',key,nonce);
  cipher.setAAD(Buffer.from(aad));
  return Buffer.concat([nonce,cipher.update(JSON.stringify(data)),cipher.final(),cipher.getAuthTag()]).toString('base64')
 }
 function unseal(value,aad){
  const b=Buffer.from(value,'base64'),d=C.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
  d.setAAD(Buffer.from(aad));d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString())
 }
 const q=async(sql,args=[])=>(await db.query(sql,args)).rows;
 async function alert(test){
  try{
   const [dev]=await q('SELECT sealed FROM insurance_inbox.device WHERE id=1');
   if(!dev)return false;
   try{await push.sendNotification(unseal(dev.sealed,'device'),JSON.stringify({type:test?'test':'new'}),{TTL:300,timeout:4000,urgency:'high',vapidDetails:{subject:env.SITE_ORIGIN,publicKey:env.PUSH_PUBLIC,privateKey:env.PUSH_PRIVATE}});return true}
   catch(e){if([404,410].includes(e.statusCode))await q('DELETE FROM insurance_inbox.device WHERE sealed=$1',[dev.sealed]);return false}
  }catch{return false}
 }
 async function limit(ip,kind){
  const bucket=tag(kind+':'+ip+':'+Math.floor(Date.now()/600000));
  const [v]=await q("INSERT INTO insurance_inbox.limits AS l VALUES($1,1,now()+interval '11 minutes') ON CONFLICT(bucket) DO UPDATE SET n=l.n+1 RETURNING n",[bucket]);
  return v.n<=10
 }
 return async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  const send=(n,x={})=>res.status(n).json(x);
  const live=consentReady&&env.INTAKE_ENABLED==='yes'&&env.CLEANUP_VERIFIED==='yes';
  if(req.method==='GET')return live?send(200,{notice,version}):send(503);
  if(req.method!=='POST'||req.headers.origin!==env.SITE_ORIGIN||req.headers['content-type']!=='application/json')return send(403);
  const p=req.body,ip=req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'local';
  if(!p||JSON.stringify(p).length>3500)return send(400);
  if(p.action==='apply'){
   if(!live)return send(503);
   if(!uuid(p.id)||p.agree!==true||p.version!==version||typeof p.name!=='string'||!/^([가-힣a-zA-Z][가-힣a-zA-Z .'-]{0,39})$/.test(p.name)||typeof p.phone!=='string'||!/^010[0-9]{8}$/.test(p.phone)||!slots.includes(p.slot)||!Array.isArray(p.topics)||!p.topics.length||p.topics.length>5||p.topics.some(t=>!topics.includes(t))||!['신청서','챗봇'].includes(p.channel))return send(400);
   if(!await limit(ip,'apply'))return send(429);
   const data={name:p.name,phone:p.phone,topics:p.topics,slot:p.slot,channel:p.channel};
   const added=await q("INSERT INTO insurance_inbox.leads(id,expires,sealed,notice) VALUES($1,now()+$2::int*interval '1 day',$3,$4) ON CONFLICT DO NOTHING RETURNING id",[p.id,days,seal(data,p.id),notice]);
   if(added.length&&await alert(false))await q('UPDATE insurance_inbox.leads SET alerted=true WHERE id=$1',[p.id]).catch(()=>{});
   return send(200,{ok:true});
  }
  const cookie=(v,ttl)=>res.setHeader('Set-Cookie','__Host-inbox='+v+'; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age='+ttl);
  if(p.action==='login'){
   if(!await limit(ip,'login'))return send(429);
   if(typeof p.code!=='string'||!C.timingSafeEqual(Buffer.from(tag(p.code)),Buffer.from(tag(secret))))return send(401);
   const expiry=Date.now()+3600000;cookie(expiry+'.'+tag('session:'+expiry),3600);return send(200,{ok:true})
  }
  const m=/(?:^|; )__Host-inbox=(\d+)\.([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie||'');
  if(!m||Number(m[1])<=Date.now()||!C.timingSafeEqual(Buffer.from(tag('session:'+m[1])),Buffer.from(m[2])))return send(401);
  if(p.action==='logout'){cookie('',0);return send(200)}
  if(p.action==='list'){
   const rows=await q('SELECT id,created,alerted,sealed FROM insurance_inbox.leads WHERE expires>now() ORDER BY created DESC,id DESC LIMIT 101 OFFSET $1',[Number.isSafeInteger(p.offset)&&p.offset>=0?p.offset:0]);
   return send(200,{key:env.PUSH_PUBLIC,live,more:rows.length>100,rows:rows.slice(0,100).map(({id,created,alerted,sealed})=>({id,created,alerted,...unseal(sealed,id)}))})
  }
  if(p.action==='done'&&uuid(p.id)){await q('DELETE FROM insurance_inbox.leads WHERE id=$1',[p.id]);return send(200)}
  if(p.action==='device'){
   const d=p.device;
   if(!d||!/^https:\/\/fcm\.googleapis\.com\/(fcm\/send|wp)\/[\w:-]{12,1000}$/.test(d.endpoint)||!/^[-\w]{22}$/.test(d.keys?.auth)||!/^[-\w]{87}$/.test(d.keys?.p256dh))return send(400);
   await q('INSERT INTO insurance_inbox.device VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET sealed=excluded.sealed',[seal(d,'device')]);
   return send(200,{sent:await alert(true)})
  }
  if(p.action==='off'){await q('DELETE FROM insurance_inbox.device WHERE id=1');return send(200)}
  return send(400)
 }
}
module.exports=service;
