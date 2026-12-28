const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createStore}=require('./cms-storage');
const sample={info:{webCopy:{heroTitle:'ES'},webTranslations:{en:{heroTitle:'EN'},pt:{heroTitle:'PT'}}},proyectos:[{titulo:'Portfolio'}],colores:[{claro:'#FFFFFF',oscuro:'#000000'}],redes:{instagram:'https://instagram.com/example'}};
const private_key=crypto.generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey;
const credentials=()=>JSON.stringify({type:'service_account',project_id:'wv-studio',client_email:'mock@example.invalid',private_key});
function mock(){
 const docs=new Map();let counter=0,fail=false;
 const response=(a,status=200)=>new Response(JSON.stringify(a),{status,headers:{'content-type':'application/json'}});
 const fetcher=async(url,opts)=>{
  if(url==='https://oauth2.googleapis.com/token'){const jwt=opts.body.get('assertion');assert.equal(JSON.parse(Buffer.from(jwt.split('.')[1],'base64url')).scope,'https://www.googleapis.com/auth/datastore');return response({access_token:'mock',expires_in:3600});}
  assert.equal(opts.headers.Authorization,'Bearer mock');
  if(url.endsWith(':commit')){
   if(fail)return response({},503);
   const writes=JSON.parse(opts.body).writes;
   for(const w of writes){const old=docs.get(w.update.name.split('/documents/')[1]);if(w.currentDocument.exists===false?!!old:old?.updateTime!==w.currentDocument.updateTime)return response({error:{status:'FAILED_PRECONDITION'}},400);}
   for(const w of writes)docs.set(w.update.name.split('/documents/')[1],{...w.update,updateTime:String(++counter)});
   return response({writeResults:writes.map(()=>({}))});
  }
  const value=docs.get(url.split('/documents/')[1]);return value?response(value):response({},404);
 };
 return {fetcher,fail:()=>{fail=true;}};
}
test('atomic restore, restart durability, locale preservation, stale write rejection, failure safety',async()=>{
 const m=mock(),a=createStore({credentials,fetcher:m.fetcher});
 await assert.rejects(a.snapshot(),{code:'NOT_INITIALIZED'});
 await a.restore(sample);
 const b=createStore({credentials,fetcher:m.fetcher});
 assert.deepEqual(await b.snapshot(),sample);
 const old=await b.get('info');const update=structuredClone(old.value);update.webTranslations.en.heroTitle='Updated';
 await b.put('info',update,old.version);
 await assert.rejects(a.put('info',old.value,old.version),{code:'CONFLICT'});
 const current=await a.get('info');
 assert.equal(current.value.webTranslations.pt.heroTitle,'PT');
 assert.equal(current.value.webCopy.heroTitle,'ES');
 m.fail();await assert.rejects(a.put('info',old.value,current.version),{code:'WRITE_HTTP_503'});
 assert.deepEqual((await a.get('info')).value,update);
});
test('oversized data rejected before commit',async()=>{const m=mock(),a=createStore({credentials,fetcher:m.fetcher});await assert.rejects(a.restore({...sample,info:{huge:'x'.repeat(950*1024)}}),{code:'DOCUMENT_TOO_LARGE'});await assert.rejects(a.snapshot(),{code:'NOT_INITIALIZED'});});

test('production namespace cannot read or overwrite development documents',async()=>{const m=mock(),dev=createStore({credentials,fetcher:m.fetcher}),prod=createStore({credentials,fetcher:m.fetcher,collection:'wv_cms_production'});await dev.restore(sample);await assert.rejects(prod.snapshot(),{code:'NOT_INITIALIZED'});const production={...sample,proyectos:[{titulo:'Production only'}]};await prod.restore(production);assert.deepEqual(await dev.snapshot(),sample);assert.deepEqual(await prod.snapshot(),production);});

test('maintenance lives independently of content snapshots and restores',async()=>{
 const m=mock(),prod=createStore({credentials,fetcher:m.fetcher,collection:'wv_cms_production'});
 assert.deepEqual(await prod.get('site_status',true),{value:null,version:null});
 await prod.putSiteStatus({enabled:true},null);
 const original=await prod.get('site_status',true);
 await prod.restore(sample);
 assert.deepEqual(await prod.snapshot(),sample);
 assert.deepEqual(await prod.get('site_status',true),original);
 await prod.putSiteStatus({enabled:false},original.version);
 await assert.rejects(prod.putSiteStatus({enabled:true},original.version),{code:'CONFLICT'});
 await prod.restore({...sample,info:{webPeopleCover:'https://media.example.test/cover.jpg'}});
 const restarted=createStore({credentials,fetcher:m.fetcher,collection:'wv_cms_production'});
 assert.equal((await restarted.get('site_status',true)).value.enabled,false);
 assert.equal((await restarted.snapshot()).info.webPeopleCover,'https://media.example.test/cover.jpg');
 const dev=createStore({credentials,fetcher:m.fetcher});
 assert.deepEqual(await dev.get('site_status',true),{value:null,version:null});
});
