// Only forward an empty, short-lived signal to a Chrome subscription bound to the caller's test key.
const crypto = require('node:crypto');
const site = 'https://woorijip-insurance.vercel.app';
const fcm = 'https://fcm.googleapis.com';
const recent = new Map();
module.exports = async (req, res) => {
  res.setHeader('Cache-Control','no-store');
  const answer=(n,state)=>res.status(n).json({state});
  if(req.method!=='POST') return answer(405,'post-only');
  if(req.headers.origin!==site || req.headers['content-type']!=='application/json' ||
    (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')) return answer(403,'origin');
  let target, auth, id;
  try {
    const {endpoint,key,token}=req.body;
    if(Object.keys(req.body).length!==3 || typeof endpoint!=='string'||typeof key!=='string'||typeof token!=='string'||
       !/^https:\/\/fcm\.googleapis\.com\/(?:fcm\/send|wp)\/[a-zA-Z0-9:_-]{12,1024}$/.test(endpoint) ||
       !/^[\w-]{87}$/.test(key)|| !/^[\w-]{12,80}\.[\w-]{30,400}\.[\w-]{86}$/.test(token)) throw Error();
    target=new URL(endpoint);
    if(target.origin!==fcm||target.href!==endpoint) throw Error();
    const bytes=Buffer.from(key,'base64url');
    if(bytes.length!==65||bytes[0]!==4) throw Error();
    const publicKey=crypto.createPublicKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:bytes.subarray(1,33).toString('base64url'),y:bytes.subarray(33).toString('base64url')}});
    const [h,c,s]=token.split('.');
    const decode=x=>JSON.parse(Buffer.from(x,'base64url').toString());
    const {aud,sub,exp}=decode(c),now=Math.floor(Date.now()/1000);
    if(decode(h).alg!=='ES256'||aud!==fcm||sub!==site||!Number.isSafeInteger(exp)||exp<=now||exp>now+3600||
       !crypto.verify('sha256',Buffer.from(h+'.'+c),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url'))) throw Error();
    id=crypto.createHash('sha256').update(endpoint).digest('hex');
    auth='vapid t='+token+', k='+key;
  } catch {return answer(400,'invalid')}
  const now=Date.now();
  for(const [k,t] of recent) if(t<=now)recent.delete(k);
  if(recent.has(id)||recent.size>=30)return answer(429,'wait');
  recent.set(id,now+15000);
  try {
    const r=await fetch(target,{method:'POST',redirect:'error',headers:{Authorization:auth,TTL:'90',Urgency:'high'},body:Buffer.alloc(0),signal:AbortSignal.timeout(6000)});
    if(r.ok)return answer(200,'accepted');
    return answer(502,[404,410].includes(r.status)?'expired':'rejected');
  }catch{return answer(503,'unavailable')}
};
