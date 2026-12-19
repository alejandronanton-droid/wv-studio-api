'use strict';
const crypto=require('node:crypto');
const storage=require('./media-storage');
const FOLDER='application/vnd.google-apps.folder';
const TYPES=new Set(['image/jpeg','image/png','image/webp','image/gif','video/mp4']);
const FIELDS='id,name,mimeType,size,parents,trashed,capabilities(canDownload)';
const API='https://www.googleapis.com/drive/v3/files';
const TOKEN='https://oauth2.googleapis.com/token';
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{10,150}$/.test(id);
const failure=code=>new Error(code);
function create(env=process.env,fetcher=fetch){
 let cached,expiry=0,pending;
 function root(){const id=env.WV_MEDIA_DRIVE_FOLDER_ID;if(!validId(id))throw failure('DRIVE_NOT_CONFIGURED');return id;}
 async function token(){
  if(cached&&expiry>Date.now()+60000)return cached;
  if(pending)return pending;
  pending=(async()=>{
   let acc;try{acc=JSON.parse(env.WV_GOOGLE_SERVICE_ACCOUNT_JSON);}catch{throw failure('DRIVE_NOT_CONFIGURED');}
   if(acc?.type!=='service_account'||typeof acc.private_key!=='string'||typeof acc.client_email!=='string')throw failure('DRIVE_NOT_CONFIGURED');
   const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
   const claims=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:acc.client_email,scope:'https://www.googleapis.com/auth/drive.readonly',aud:TOKEN,iat:now,exp:now+3600});
   let assertion;try{assertion=claims+'.'+crypto.sign('RSA-SHA256',Buffer.from(claims),acc.private_key).toString('base64url');}catch{throw failure('DRIVE_NOT_CONFIGURED');}
   const r=await fetcher(TOKEN,{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw failure('DRIVE_TOKEN_HTTP_'+r.status);
   const j=await r.json();if(typeof j.access_token!=='string'||!j.access_token)throw failure('DRIVE_TOKEN_INVALID');
   cached=j.access_token;expiry=Date.now()+Math.min(Number(j.expires_in)||3600,3600)*1000;return cached;
  })();
  try{return await pending;}finally{pending=null;}
 }
 async function request(url,signal=AbortSignal.timeout(12000)){
  const r=await fetcher(url,{headers:{Authorization:'Bearer '+await token()},redirect:'error',signal});
  if(!r.ok){if(r.status===401){cached=null;expiry=0;}await r.body?.cancel().catch(()=>{});throw failure('DRIVE_HTTP_'+r.status);}
  return r;
 }
 async function metadata(id){
  if(!validId(id))throw failure('INVALID_ID');
  const r=await request(API+'/'+encodeURIComponent(id)+'?'+new URLSearchParams({fields:FIELDS,supportsAllDrives:'true'}));
  const f=await r.json();if(f.id!==id||f.trashed)throw failure('OUTSIDE_FOLDER');return f;
 }
 // Fail closed for shortcuts, cross-folder ids, deleted items and excessively deep trees.
 async function checked(id,folderOnly=false){
  const anchor=root(),first=await metadata(id);
  if(folderOnly&&first.mimeType!==FOLDER)throw failure('OUTSIDE_FOLDER');
  const path=[],seen=new Set();let f=first;
  for(let i=0;i<15;i++){
   if(seen.has(f.id)||f.trashed)throw failure('OUTSIDE_FOLDER');seen.add(f.id);
   if(f.id===anchor){if(f.mimeType!==FOLDER)throw failure('OUTSIDE_FOLDER');path.unshift({id:f.id,name:f.name});return {file:first,path};}
   if(f.mimeType===FOLDER)path.unshift({id:f.id,name:f.name});
   if(!Array.isArray(f.parents)||f.parents.length!==1||!validId(f.parents[0]))throw failure('OUTSIDE_FOLDER');
   f=await metadata(f.parents[0]);if(f.mimeType!==FOLDER)throw failure('OUTSIDE_FOLDER');
  }
  throw failure('OUTSIDE_FOLDER');
 }
 function eligible(f){const size=Number(f.size);return TYPES.has(f.mimeType)&&f.capabilities?.canDownload===true&&Number.isSafeInteger(size)&&size>0&&size<=(f.mimeType==='video/mp4'?storage.MAX_VIDEO:storage.MAX_IMAGE)&&typeof f.name==='string'&&f.name.length<=240;}
 async function browse(id,page){
  const folder=id||root(),{path}=await checked(folder,true);
  if(page!==undefined&&(typeof page!=='string'||page.length>4096))throw failure('INVALID_PAGE');
  const params=new URLSearchParams({q:"'"+folder+"' in parents and trashed = false",fields:'nextPageToken,files('+FIELDS+')',pageSize:'100',orderBy:'folder,name_natural',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(page?{pageToken:page}:{})});
  const d=await (await request(API+'?'+params)).json();
  if(!Array.isArray(d.files))throw failure('DRIVE_INVALID_RESPONSE');
  const items=d.files.filter(f=>validId(f.id)&&!f.trashed&&typeof f.name==='string'&&f.parents?.includes(folder)&&(f.mimeType===FOLDER||TYPES.has(f.mimeType))).map(f=>({id:f.id,name:f.name,folder:f.mimeType===FOLDER,type:f.mimeType,size:Number(f.size)||0,eligible:eligible(f)}));
  return {path,items,nextPageToken:d.nextPageToken||null};
 }
 async function importFile(fileId,category){
  const {file:f}=await checked(fileId);
  if(!eligible(f))throw failure('INVALID_FILE');
  const size=Number(f.size),p=storage.prepare(storage.config(env),{name:f.name,type:f.mimeType,size,category});
  const deadline=AbortSignal.timeout(115000);
  const response=await request(API+'/'+encodeURIComponent(f.id)+'?alt=media&supportsAllDrives=true',deadline);
  if(!response.body)throw failure('DRIVE_DOWNLOAD_FAILED');
  const actualLength=response.headers.get('content-length');
  if(actualLength!==null&&Number(actualLength)!==size){await response.body.cancel();throw failure('DRIVE_SIZE_CHANGED');}
  let count=0;
  const body=response.body.pipeThrough(new TransformStream({transform(chunk,controller){count+=chunk.byteLength;if(count>size)throw failure('DRIVE_SIZE_CHANGED');controller.enqueue(chunk);},flush(){if(count!==size)throw failure('DRIVE_SIZE_CHANGED');}}));
  const uploaded=await fetcher(p.uploadUrl,{method:'PUT',headers:{'Content-Type':p.type,'Content-Length':String(size)},body,duplex:'half',redirect:'error',signal:deadline});
  if(!uploaded.ok){await uploaded.body?.cancel().catch(()=>{});throw failure('R2_HTTP_'+uploaded.status);}
  await uploaded.body?.cancel().catch(()=>{});
  if(count!==size)throw failure('DRIVE_SIZE_CHANGED');
  return {key:p.key,url:p.url,name:f.name,size,type:p.type};
 }
 return {browse,importFile};
}
const safeCode=e=>/^(?:DRIVE_(?:HTTP_\d+|TOKEN_HTTP_\d+|TOKEN_INVALID|NOT_CONFIGURED|INVALID_RESPONSE|DOWNLOAD_FAILED|SIZE_CHANGED)|R2_(?:HTTP_\d+|NOT_CONFIGURED)|INVALID_ID|INVALID_PAGE|INVALID_FILE|OUTSIDE_FOLDER)$/.test(e?.message)?e.message:e?.name==='TimeoutError'?'TIMEOUT':'REQUEST_FAILED';
function install(app,drive=create()){
 let importing=0;
 function fail(res,e){const code=safeCode(e);console.error('Drive media: '+code);
  const errors={OUTSIDE_FOLDER:'El archivo no está dentro de la carpeta autorizada.',INVALID_FILE:'Formato o tamaño no admitido.',INVALID_ID:'Identificador no válido.',INVALID_PAGE:'Página no válida.',DRIVE_HTTP_403:'Drive denegó el acceso. Revisá la carpeta compartida y la API.',DRIVE_HTTP_404:'Drive no encontró el archivo o la carpeta compartida.',DRIVE_NOT_CONFIGURED:'Falta configurar la conexión de Drive.',DRIVE_SIZE_CHANGED:'El tamaño del archivo cambió. Actualizá la lista y reintentá.',TIMEOUT:'Se agotó el tiempo de transferencia. Revisá la biblioteca antes de reintentar.'};
  return res.status(['INVALID_ID','INVALID_PAGE','INVALID_FILE'].includes(code)?400:code==='OUTSIDE_FOLDER'?403:503).json({error:errors[code]||'No se pudo completar la operación de Drive ('+code+').'});}
 app.get('/api/admin/media/drive',async(req,res)=>{try{res.json(await drive.browse(req.query.folder,req.query.page));}catch(e){fail(res,e);}});
 app.post('/api/admin/media/drive/import',async(req,res)=>{if(importing>=2)return res.status(429).json({error:'Hay importaciones en curso. Esperá un momento.'});importing++;try{res.json(await drive.importFile(req.body?.id,req.body?.category));}catch(e){fail(res,e);}finally{importing--;}});
 return drive;
}
module.exports={create,install,safeCode};
