const {Pool}=require('pg'), service=require('../lib/service.cjs');
let run;
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 try{
  if(!run){
   const env=process.env;
   if(!env.INSURANCE_DATABASE_URL||!env.PUSH_PUBLIC||!env.PUSH_PRIVATE)throw Error();
   const url=new URL(env.INSURANCE_DATABASE_URL);
   for(const k of ['sslmode','sslcert','sslkey','sslrootcert','ssl'])url.searchParams.delete(k);
   run=service(new Pool({connectionString:url.href,ssl:{rejectUnauthorized:true},max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:4000,statement_timeout:5000}),env,require('web-push'));
  }
  return await run(req,res)
 }catch{return res.status(503).json({ok:false})}
}
