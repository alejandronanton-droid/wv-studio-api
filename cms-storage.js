'use strict';
const crypto=require('node:crypto');
const keys=['info','proyectos','colores','redes'];

class StorageError extends Error{constructor(code,status=503){super(code);this.code=code;this.httpStatus=status;}}
function createStore({credentials,fetcher=fetch,now=Date.now,projectId='wv-studio',collection='wv_cms_development'}){
 if(!/^[a-z][a-z0-9-]{4,29}$/.test(projectId)||!['wv_cms_development','wv_cms_production'].includes(collection))throw new StorageError('INVALID_NAMESPACE',500);
 const root='https://firestore.googleapis.com/v1/projects/'+projectId+'/databases/(default)/documents';
 const docName=key=>'projects/'+projectId+'/databases/(default)/documents/'+collection+'/'+key;
 let accessToken,expiry=0,pending;
 async function token(){
  if(accessToken&&expiry>now()+60000)return accessToken;
  if(pending)return pending;
  pending=(async()=>{
   let a;try{a=JSON.parse(credentials());}catch{throw new StorageError('INVALID_CREDENTIALS');}
   if(a?.type!=='service_account'||a.project_id!==projectId||typeof a.private_key!=='string'||typeof a.client_email!=='string')throw new StorageError('INVALID_CREDENTIALS');
   const iat=Math.floor(now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
   const data=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:a.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat,exp:iat+3600});
   let assertion;try{assertion=data+'.'+crypto.sign('RSA-SHA256',Buffer.from(data),a.private_key).toString('base64url');}catch{throw new StorageError('INVALID_CREDENTIALS');}
   const r=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw new StorageError('TOKEN_HTTP_'+r.status);
   const t=await r.json();if(typeof t.access_token!=='string')throw new StorageError('TOKEN_MISSING');accessToken=t.access_token;expiry=now()+Number(t.expires_in||3600)*1000;return accessToken;
  })().finally(()=>{pending=undefined;});
  return pending;
 }
 function check(key){if(!keys.includes(key)&&key!=='site_status')throw new StorageError('INVALID_KEY',500);}
 async function request(suffix,body){const t=await token();return fetcher(root+suffix,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+t,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});}
 async function get(key,allowMissing=false){
  check(key);const r=await request('/'+collection+'/'+key);
  if(r.status===404&&allowMissing)return {value:null,version:null};
  if(r.status===404)throw new StorageError('NOT_INITIALIZED');
  if(!r.ok)throw new StorageError('READ_HTTP_'+r.status);
  const d=await r.json();if(typeof d.updateTime!=='string'||typeof d.fields?.payload?.stringValue!=='string')throw new StorageError('INVALID_DOCUMENT');
  let value;try{value=JSON.parse(d.fields.payload.stringValue);}catch{throw new StorageError('INVALID_DOCUMENT');}
  return {value,version:d.updateTime};
 }
 function update(key,value,version){check(key);const payload=JSON.stringify(value);if(typeof payload!=='string'||Buffer.byteLength(payload)>900*1024)throw new StorageError('DOCUMENT_TOO_LARGE',413);return {update:{name:docName(key),fields:{payload:{stringValue:payload}}},currentDocument:version?{updateTime:version}:{exists:false}};}
 async function commit(writes){const r=await request(':commit',{writes});if(!r.ok){let reason;try{reason=(await r.json()).error?.status;}catch{}if([409,412].includes(r.status)||['FAILED_PRECONDITION','ABORTED','ALREADY_EXISTS'].includes(reason))throw new StorageError('CONFLICT',409);throw new StorageError('WRITE_HTTP_'+r.status);}return r.json();}
 async function put(key,value,version){if(!version)throw new StorageError('NOT_INITIALIZED');await commit([update(key,value,version)]);}
 async function restore(snapshot){const previous=await Promise.all(keys.map(k=>get(k,true)));await commit(keys.map((k,i)=>update(k,snapshot[k],previous[i].version)));}
 async function snapshot(){const result=await Promise.all(keys.map(k=>get(k)));return Object.fromEntries(keys.map((k,i)=>[k,result[i].value]));}
 async function putSiteStatus(value,version){await commit([update('site_status',value,version)]);}
 return {get,put,restore,snapshot,putSiteStatus};
}
module.exports={createStore,StorageError};
