'use strict';
const crypto=require('node:crypto');
const TYPES=Object.freeze({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4'});
const CATS=new Set(['portfolio','territory','people','logos','home','other']);
const MAX_IMAGE=15*1024*1024, MAX_VIDEO=75*1024*1024;
const enc=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const hmac=(k,s)=>crypto.createHmac('sha256',k).update(s).digest();
const queryString=p=>Object.entries(p).map(([k,v])=>[enc(k),enc(String(v))]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]<b[1]?-1:a[1]>b[1]?1:0).map(([k,v])=>k+'='+v).join('&');
function config(env=process.env){
 const endpoint=new URL(env.WV_R2_ENDPOINT||'https://invalid.invalid');
 const base=new URL(env.WV_R2_PUBLIC_BASE_URL||'https://invalid.invalid');
 const bucket=env.WV_R2_BUCKET,access=env.WV_R2_ACCESS_KEY_ID,secret=env.WV_R2_SECRET_ACCESS_KEY;
 if(endpoint.protocol!=='https:'||!/^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(endpoint.hostname)||endpoint.pathname!=='/'||endpoint.search||endpoint.hash||endpoint.username||endpoint.password||endpoint.port||!bucket||bucket!=='wv-studio-media'||!access||!secret||base.protocol!=='https:'||!/^pub-[a-f0-9]{32}\.r2\.dev$/.test(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password||base.port)throw Error('R2_NOT_CONFIGURED');
 return {endpoint:endpoint.origin,bucket,access,secret,base:base.origin};
}
function sign(c,method,key='',extra={},headers={},now=new Date(),expires=300){
 const host=new URL(c.endpoint).host, date=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),scope=day+'/auto/s3/aws4_request';
 const uri='/'+enc(c.bucket)+(key?'/'+key.split('/').map(enc).join('/'):'');
 const hdr={host,...headers},names=Object.keys(hdr).sort(),signed=names.join(';');
 const qs={...extra,'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':c.access+'/'+scope,'X-Amz-Date':date,'X-Amz-Expires':String(expires),'X-Amz-SignedHeaders':signed};
 const canonical=[method,uri,queryString(qs),names.map(k=>k+':'+String(hdr[k]).trim().replace(/\s+/g,' ')).join('\n')+'\n',signed,'UNSIGNED-PAYLOAD'].join('\n');
 const signing=hmac(hmac(hmac(hmac('AWS4'+c.secret,day),'auto'),'s3'),'aws4_request');
 const sig=hmac(signing,'AWS4-HMAC-SHA256\n'+date+'\n'+scope+'\n'+hash(canonical)).toString('hex');
 return c.endpoint+uri+'?'+queryString({...qs,'X-Amz-Signature':sig});
}
function prepare(c,b){
 if(!b||!Object.hasOwn(TYPES,b.type)||!CATS.has(b.category)||!Number.isSafeInteger(b.size)||b.size<1||b.size>(b.type==='video/mp4'?MAX_VIDEO:MAX_IMAGE)||typeof b.name!=='string'||b.name.length>240)throw Error('INVALID_FILE');
 const slug=b.name.replace(/\.[^.]*$/,'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,70)||'archivo';
 const key='media/'+b.category+'/'+crypto.randomUUID()+'-'+slug+'.'+TYPES[b.type];
 return {key,type:b.type,size:b.size,url:c.base+'/'+key,uploadUrl:sign(c,'PUT',key,{}, {'content-type':b.type,'content-length':String(b.size)})};
}
const KEY=/^media\/(portfolio|territory|people|logos|home|other)\/[a-f0-9-]{36}-[a-z0-9-]{1,70}\.(jpg|png|webp|gif|mp4)$/;
function parseList(xml,c){
 if(!/<(?:\w+:)?ListBucketResult\b/.test(xml))throw Error('R2_INVALID_RESPONSE');
 const rows=[];
 for(const match of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)){
  const get=n=>match[1].match(new RegExp('<'+n+'>([^<]*)</'+n+'>'))?.[1]||'';
  const key=get('Key');if(!KEY.test(key))continue;
  rows.push({key,url:c.base+'/'+key,size:Number(get('Size'))||0,modified:get('LastModified'),category:key.split('/')[1],name:key.split('/')[2].slice(37),type:key.endsWith('.mp4')?'video':'image'});
 }
 return {items:rows,truncated:/<IsTruncated>true<\/IsTruncated>/.test(xml)};
}
function listRequest(c,now=new Date()){
 const host=new URL(c.endpoint).host,date=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),scope=day+'/auto/s3/aws4_request';
 const uri='/'+enc(c.bucket),query=queryString({'list-type':'2',prefix:'media/','max-keys':'1000'});
 const payload=hash(''),signed='host;x-amz-content-sha256;x-amz-date';
 const canonical=['GET',uri,query,'host:'+host+'\nx-amz-content-sha256:'+payload+'\nx-amz-date:'+date+'\n',signed,payload].join('\n');
 const signing=hmac(hmac(hmac(hmac('AWS4'+c.secret,day),'auto'),'s3'),'aws4_request');
 const sig=hmac(signing,'AWS4-HMAC-SHA256\n'+date+'\n'+scope+'\n'+hash(canonical)).toString('hex');
 return {url:c.endpoint+uri+'?'+query,headers:{'x-amz-date':date,'x-amz-content-sha256':payload,Authorization:'AWS4-HMAC-SHA256 Credential='+c.access+'/'+scope+', SignedHeaders='+signed+', Signature='+sig}};
}
async function list(c,fetcher=fetch){
 const q=listRequest(c);
 const r=await fetcher(q.url,{headers:q.headers,redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!r.ok){const body=await r.text();const code=body.match(/<Code>([A-Za-z]+)<\/Code>/)?.[1];if(code)console.error('Media R2 response code: '+code);throw Error('R2_HTTP_'+r.status);}
 return parseList(await r.text(),c);
}
function install(app){
 const fail=(res,e)=>{const code=String(e?.message||'');if(code==='INVALID_FILE')return res.status(400).json({error:'Archivo no permitido o supera el tamaño admitido.'});console.error('Media library: '+(/^R2_(?:HTTP_\d+|NOT_CONFIGURED|INVALID_RESPONSE)$/.test(code)?code:'REQUEST_FAILED'));return res.status(503).json({error:'No se pudo acceder a R2.'});};
 app.get('/api/admin/media',async(req,res)=>{try{res.json(await list(config()));}catch(e){fail(res,e);}});
 app.post('/api/admin/media/sign',(req,res)=>{try{res.json(prepare(config(),req.body));}catch(e){fail(res,e);}});
}
module.exports={config,sign,prepare,parseList,list,install,MAX_IMAGE,MAX_VIDEO};
