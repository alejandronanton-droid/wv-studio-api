const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;
const crypto = require('crypto');
const DATA_DIR = process.env.WV_DATA_DIR || path.join(__dirname, '.production-data');
fs.mkdirSync(DATA_DIR, {recursive:true});
for (const name of ['proyectos.json','colores.json','redes.json','info.json']) {
    const target = path.join(DATA_DIR,name);
    if (!fs.existsSync(target) && fs.existsSync(path.join(__dirname,name))) fs.copyFileSync(path.join(__dirname,name),target,fs.constants.COPYFILE_EXCL);
}


const pathProyectos = path.join(DATA_DIR, 'proyectos.json');
const pathColores = path.join(DATA_DIR, 'colores.json'); 
const pathRedes = path.join(DATA_DIR, 'redes.json'); 
const pathInfo = path.join(DATA_DIR, 'info.json');
const pathContacto = path.join(DATA_DIR, 'contactos.json');
const {createStore,StorageError}=require('./cms-storage');
const firestoreEnabled=process.env.WV_CMS_FIRESTORE==='1';
const production=require('./production-config');
const prod=production.config();
const projectId=process.env.WV_CMS_PROJECT_ID;
if(!firestoreEnabled||!projectId||projectId==='wv-studio'||!process.env.WV_CMS_SERVICE_ACCOUNT_JSON)throw Error('Production requires an independent Firestore project, service account and WV_CMS_FIRESTORE=1');
const store=createStore({projectId,collection:'wv_cms_production',credentials:()=>process.env.WV_CMS_SERVICE_ACCOUNT_JSON});
const keyByPath=new Map([[pathInfo,'info'],[pathProyectos,'proyectos'],[pathColores,'colores'],[pathRedes,'redes']]);
async function readContent(file,fallback){return firestoreEnabled?store.get(keyByPath.get(file)):{value:readJson(file,fallback),version:null};}
const publicContentCache=require('./read-cache').createReadCache();
const readPublicContent=(file,fallback)=>publicContentCache.get(file,()=>readContent(file,fallback));
async function saveContent(file,value,version){const result=await (firestoreEnabled?store.put(keyByPath.get(file),value,version):saveJson(file,value));publicContentCache.invalidate(file);return result;}
 // ? Archivo para guardar mensajes

// Production security boundary; preview remains non-indexable.
const publicReads=new Set(['/info','/redes','/colores','/proyectos','/analytics-config']);
const isRead=method=>method==='GET'||method==='HEAD';
const isPublicRead=(method,path)=>isRead(method)&&publicReads.has(path);
app.disable('x-powered-by');
app.use((req,res,next)=>{
    res.set({
        'X-Robots-Tag':'noindex, nofollow',
        'X-Content-Type-Options':'nosniff',
        'X-Frame-Options':'DENY',
        'Referrer-Policy':'strict-origin-when-cross-origin',
        'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
        'Content-Security-Policy':"frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
    });
    if(/^\/admin\.html$/i.test(req.path))res.set('Cache-Control','no-store');
    next();
});
app.use('/api',(req,res,next)=>{
    const origin=req.get('Origin');
    const method=req.method==='OPTIONS'?(req.get('Access-Control-Request-Method')||'').toUpperCase():req.method;
    const publicRead=isPublicRead(method,req.path);
    res.vary('Origin');
    if(!publicRead)res.set('Cache-Control','no-store');
    if(origin && !prod.origins.has(origin) && !publicRead)return res.status(403).json({error:'Invalid origin'});
    if(publicRead || prod.origins.has(origin)){
        res.set('Access-Control-Allow-Origin',publicRead?'*':origin);
        res.set('Access-Control-Allow-Methods',publicRead?'GET, HEAD, OPTIONS':'GET, HEAD, POST, PUT, DELETE, OPTIONS');
        res.set('Access-Control-Allow-Headers','Content-Type, Authorization, If-Match');
        res.set('Access-Control-Expose-Headers','ETag');
    }
    if(req.method==='OPTIONS')return res.sendStatus(204);
    next();
});
const authFailures=new Map();
const net=require('node:net');
function requestKey(req){
    // Render public ingress passes through Cloudflare. Do not trust arbitrary X-Forwarded-For.
    const cf=req.get('CF-Connecting-IP');
    return cf&&net.isIP(cf)?cf:(req.socket.remoteAddress||'unknown');
}
function bucket(map,key,now,windowMs){
    for(const [k,v] of map)if(v.until<=now)map.delete(k);
    return map.get(key)||{count:0,until:now+windowMs};
}
app.use('/api', (req,res,next)=>{
    // Default deny: only these exact public read paths and the contact form bypass auth.
    // Express routing is case insensitive; a deny-list for private routes is unsafe.
    if(isPublicRead(req.method,req.path)||(req.method==='POST'&&req.path==='/contacto'))return next();
    const token=process.env.WV_ADMIN_TOKEN;
    if(!token)return res.status(503).json({error:'Administrative access disabled'});
    const key=requestKey(req),now=Date.now(),item=bucket(authFailures,key,now,10*60*1000);
    if(item.count>=15||(!authFailures.has(key)&&authFailures.size>=5000)){
        res.set('Retry-After',String(Math.max(1,Math.ceil((item.until-now)/1000))));
        return res.status(429).json({error:'Too many attempts'});
    }
    const expected=crypto.createHash('sha256').update('Bearer '+token).digest();
    const actual=crypto.createHash('sha256').update(req.get('Authorization')||'').digest();
    if(!crypto.timingSafeEqual(actual,expected)){
        item.count++;authFailures.set(key,item);
        return res.status(401).json({error:'Unauthorized'});
    }
    authFailures.delete(key);
    next();
});
app.use('/api/contacto',express.json({limit:'16kb'}));
app.use('/api/admin/restore',express.json({limit:'2mb'}));
app.use(express.json({limit:'100kb'}));
app.use(express.urlencoded({extended:false,limit:'100kb'}));
const mediaStorage=require('./media-storage');
mediaStorage.install(app);
const driveMedia=require('./drive-media');
const driveConnector=driveMedia.install(app);
const mediaUsage=require('./media-usage');
async function readMediaUsage(){
    const snapshot=firestoreEnabled?await store.snapshot():{proyectos:readJson(pathProyectos,[]),info:readJson(pathInfo,{}),colores:readJson(pathColores,[]),redes:readJson(pathRedes,{})};
    if(!isRecord(snapshot.info))throw Error('INVALID_CMS_DATA');
    return mediaUsage.buildUsage({...snapshot,info:{...defaultInfo,...snapshot.info}},mediaStorage.config().base);
}
app.get('/api/admin/media/usage',async(req,res)=>{
    try{res.json(await readMediaUsage());}
    catch(err){console.error('Media usage check: FAILED');res.status(503).json({error:'No se pudo verificar el uso en el CMS.'});}
});
app.post('/api/admin/validate', (req,res)=>{res.set('Cache-Control','no-store');res.json({success:true});});
app.get('/api/admin/storage',async(req,res)=>{if(!firestoreEnabled)return res.json({mode:'local',initialized:true});try{const data=await store.snapshot();res.json({mode:'firestore',initialized:true,projects:data.proyectos.length,languages:Object.keys(data.info.webTranslations||{})});}catch(err){if(err instanceof StorageError&&err.code==='NOT_INITIALIZED')return res.json({mode:'firestore',initialized:false});writeFailure(res,err);}});
const marketingPatterns={gaId:/^G-[A-Z0-9]{6,20}$/,gtmId:/^GTM-[A-Z0-9]{4,20}$/,adsId:/^AW-\d{5,20}$/,adsLabel:/^[A-Za-z0-9_-]{1,100}$/,metaId:/^\d{5,25}$/};
function marketingDefault(){const gaId=(process.env.WV_GA4_MEASUREMENT_ID||'').trim();return {mode:'direct',gaId:marketingPatterns.gaId.test(gaId)?gaId:'',gaEnabled:marketingPatterns.gaId.test(gaId),gtmId:'',adsId:'',adsLabel:'',adsEnabled:false,metaId:'',metaEnabled:false};}
function validMarketing(v){if(!isRecord(v)||Object.keys(v).length!==9||!['direct','gtm'].includes(v.mode))return false;for(const [k,p] of Object.entries(marketingPatterns))if(typeof v[k]!=='string'||(v[k]!==''&&!p.test(v[k])))return false;for(const k of ['gaEnabled','adsEnabled','metaEnabled'])if(typeof v[k]!=='boolean')return false;return (!v.gaEnabled||!!v.gaId)&&(!v.adsEnabled||!!(v.adsId&&v.adsLabel))&&(!v.metaEnabled||!!v.metaId)&&(v.mode!=='gtm'||!!v.gtmId);}
function marketingRevision(c){return revision(Object.fromEntries(Object.entries(c).sort(([a],[b])=>a.localeCompare(b))));}
async function marketingRead(){const {value,version}=await readContent(pathInfo,{});if(!isRecord(value))throw Error('Invalid stored info');const config=value.webMarketing??marketingDefault();if(!validMarketing(config))throw Error('Invalid marketing config');return {value,version,config};}
app.get('/api/admin/marketing',async(req,res)=>{try{const {config}=await marketingRead();res.set('ETag',marketingRevision(config));res.json(config);}catch(e){writeFailure(res,e);}});
app.post('/api/admin/marketing',async(req,res)=>{if(!validMarketing(req.body))return res.status(400).json({error:'Identificadores o configuración inválidos.'});try{const {value,version,config}=await marketingRead();if(req.get('If-Match')!==marketingRevision(config))return res.status(409).json({error:'La configuración cambió. Recargá el panel.'});await saveContent(pathInfo,{...value,webMarketing:req.body},version);res.set('ETag',marketingRevision(req.body));res.json(req.body);}catch(e){writeFailure(res,e);}});
app.get('/api/analytics-config',async(req,res)=>{res.set('Cache-Control','no-store');if(!prod.canTrack||!production.canonicalRequest(req,prod))return res.json({});try{const {config:c}=await marketingRead();const direct=c.mode==='direct';res.json({measurementId:direct&&c.gaEnabled?c.gaId:null,gtmId:!direct?c.gtmId:null,adsId:direct&&c.adsEnabled?c.adsId:null,adsLabel:direct&&c.adsEnabled?c.adsLabel:null,metaId:direct&&c.metaEnabled?c.metaId:null});}catch(e){writeFailure(res,e);}});
const seoRouteMeta={"/portfolio":["Portfolio | W&V Studio","Conocé los proyectos de W&V Studio en publicidad, contenido digital, producción audiovisual y postproducción."],"/studio":["Studio | W&V Studio","Un equipo de producción audiovisual con mirada latinoamericana. Creatividad, producción, postproducción y una red regional de talento."],"/contacto":["Contacto | W&V Studio","Contanos qué tenés en mente. Pensamos juntos la estrategia creativa, el rodaje, la postproducción y sus adaptaciones."]};
async function readMaintenance(){const {value,version}=await store.get('site_status',true);if(value===null)return {enabled:true,version};if(!isRecord(value)||typeof value.enabled!=='boolean')throw Error('Invalid site status');return {enabled:value.enabled,version};}
app.get('/api/admin/maintenance',async(req,res)=>{res.set('Cache-Control','no-store');try{const {enabled}=await readMaintenance();res.json({enabled});}catch(err){writeFailure(res,err);}});
app.post('/api/admin/maintenance',async(req,res)=>{if(!isRecord(req.body)||Object.keys(req.body).length!==1||typeof req.body.enabled!=='boolean')return res.status(400).json({error:'Invalid maintenance status'});try{const {version}=await readMaintenance();await store.putSiteStatus({enabled:req.body.enabled},version);res.set('Cache-Control','no-store');res.json({enabled:req.body.enabled});}catch(err){writeFailure(res,err);}});
const maintenanceHtml='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>W&V Studio — En construcción</title><style>*{box-sizing:border-box}body{margin:0;min-height:100svh;background:#faf9f6;color:#0866ef;font-family:Arial,Helvetica,sans-serif;display:grid;grid-template-rows:auto 1fr auto;padding:clamp(24px,6vw,96px);gap:32px}header,footer{display:flex;justify-content:space-between;border-bottom:1px solid currentColor;padding-bottom:18px;font-size:13px;letter-spacing:.08em}main{display:flex;flex-direction:column;justify-content:center;max-width:1000px}h1{font-size:clamp(58px,12vw,170px);letter-spacing:-.08em;line-height:.88;margin:0 0 32px}p{font-size:clamp(18px,2.5vw,28px);max-width:580px;line-height:1.4;margin:0}footer{border-bottom:0;border-top:1px solid currentColor;padding-top:18px;padding-bottom:0}@media(max-width:480px){header,footer{flex-wrap:wrap;gap:12px}}</style></head><body><header><strong>W&V STUDIO®</strong><span>WIDE & VERTICAL</span></header><main><h1>Estamos<br>creando.</h1><p>Estamos actualizando nuestra web. Volvemos pronto.</p></main><footer><span>Independent by nature.</span><span>LATAM / WORLD</span></footer></body></html>';
app.get('/robots.txt',(req,res)=>{res.set('Cache-Control','no-store');res.type('text/plain').send(production.seo(req,prod)?'User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /api/\nSitemap: '+prod.origin+'/sitemap.xml\n':'User-agent: *\nDisallow: /\n');});
app.get('/sitemap.xml',(req,res)=>{res.set('Cache-Control','no-store');if(!production.seo(req,prod))return res.sendStatus(404);res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+production.publicRoutes.map(r=>'<url><loc>'+prod.origin+r+'</loc></url>').join('')+'</urlset>');});
for(const route of [...production.publicRoutes,'/index.html']){
 app.get(route,async(req,res)=>{try{
  let enabled=true;try{enabled=(await readMaintenance()).enabled;}catch(err){console.warn('No se pudo comprobar el estado del sitio');}
  if(enabled){res.set({'Cache-Control':'no-store','Retry-After':'600','X-Robots-Tag':'noindex, nofollow'});return res.status(503).type('html').send(maintenanceHtml);}
  let html=fs.readFileSync(path.join(__dirname,'public','index.html'),'utf8');
  const canonical=route==='/index.html'?'/':route;
  const meta=seoRouteMeta[route];
  if(meta){const [title,description]=meta;const t=title.replace(/&/g,'&amp;');html=html.replace(/<title>[^<]*<\/title>/,'<title>'+t+'</title>').replace(/(<meta name="description" content=")[^"]*"/,'$1'+description+'"').replace(/(<meta property="og:title" content=")[^"]*"/,'$1'+t+'"').replace(/(<meta property="og:description" content=")[^"]*"/,'$1'+description+'"');}
  res.set('Cache-Control','no-store');
  if(production.seo(req,prod)){res.set('X-Robots-Tag','index, follow');html=html.replace('noindex, nofollow','index, follow');}
  if(prod.origin)html=html.replace('</head>','<link rel="canonical" href="'+prod.origin+canonical+'">\n<meta property="og:url" content="'+prod.origin+canonical+'">\n</head>');
  res.type('html').send(html);
 }catch{res.status(500).send('Página no disponible');}});
}
app.use(express.static(path.join(__dirname, 'public')));

const defaultInfo = {
    textoDestacado: "Desafiando proporciones de forma matemática. Pensamos en grande, producimos en vertical.",
    textoManifiesto: "No creemos en los formatos rígidos. Creamos narrativas cinemáticas adaptadas a la velocidad del consumo digital. W&V opera desde Latam hacia el mundo.",
    logos: [],
    servicios: [
        { titulo: "Dirección & Idea", descripcion: "Guión, desarrollo de conceptos híbridos..." },
        { titulo: "Producción Rígida", descripcion: "Logística técnica de alta fidelidad..." },
        { titulo: "Post & VFX", descripcion: "Montaje rítmico acelerado por hardware..." },
        { titulo: "Diseño Cromático", descripcion: "Corrección cromática cinematográfica avanzada..." }
    ],
    crew: []
};

// Rutas de API
app.get('/api/info',async(req,res)=>{try{const {value:info}=await readPublicContent(pathInfo,{});if(!isRecord(info))throw Error('Invalid stored info');const {webMarketing,...publicInfo}=info;res.json({...defaultInfo,...publicInfo});}catch(err){writeFailure(res,err);}});

// Development CMS: atomic writes and truthful error responses.
function readJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (err) { if (err.code === 'ENOENT') return fallback; throw err; }
}
function saveJson(file, value) {
    const tmp = file + '.' + crypto.randomUUID() + '.tmp';
    try { fs.writeFileSync(tmp, JSON.stringify(value, null, 2), {flag:'wx'}); fs.renameSync(tmp, file); }
    catch (err) { try { fs.unlinkSync(tmp); } catch {} throw err; }
}
function writeFailure(res,err){const code=err instanceof StorageError?err.code:'UNEXPECTED';console.error('CMS storage:',code);return res.status(err instanceof StorageError?err.httpStatus:500).json({error:code==='CONFLICT'?'Content changed; reload before saving':code==='NOT_INITIALIZED'?'Restore an approved production backup before editing':'Storage failed',code});}
const isRecord = v => !!v && typeof v === 'object' && !Array.isArray(v);
const validItemTranslations=(t,keys)=>t===undefined||(isRecord(t)&&Object.entries(t).every(([lang,fields])=>['en','pt'].includes(lang)&&isRecord(fields)&&Object.entries(fields).every(([key,value])=>keys.includes(key)&&typeof value==='string'&&value.length<=3000)));
const validPeopleCover = s => {if(typeof s!=='string'||s.length>2048||s!==s.trim())return false;if(!s)return true;try{const u=new URL(s);return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}};
const validShowreel = v => {
    if(!isRecord(v)||Object.keys(v).length!==4||!['16:9','9:16','4:5','1:1','21:9'].includes(v.ratio))return false;
    const https=s=>{if(typeof s!=='string'||s.length>2048||s!==s.trim())return false;try{const u=new URL(s);return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}};
    if(v.loopSrc===''&&v.posterSrc===''&&v.lightboxSrc==='')return true;
    return typeof v.loopSrc==='string'&&typeof v.posterSrc==='string'&&!!(v.loopSrc||v.posterSrc)&&https(v.lightboxSrc)&&(!v.loopSrc||https(v.loopSrc))&&(!v.posterSrc||https(v.posterSrc));
};
const validApproach = v => {
    if(!isRecord(v)||Object.keys(v).length!==2||typeof v.videoSrc!=='string'||typeof v.posterSrc!=='string')return false;
    const https=s=>{if(s.length>2048||s!==s.trim())return false;try{const u=new URL(s);return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}};
    return (!v.videoSrc||https(v.videoSrc))&&(!v.posterSrc||https(v.posterSrc));
};
const validProject = p => isRecord(p) && typeof p.titulo === 'string' && !!p.titulo.trim() && validItemTranslations(p.translations,['descripcion','creditos']);
function revision(value) { return '"' + crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex') + '"'; }

app.post('/api/info',async(req,res)=> {
    const body=req.body;
    if(!isRecord(body)) return res.status(400).json({error:'Invalid info'});
    if('webTranslations' in body){const t=body.webTranslations;const keys=new Set(["heroTitle","heroCopy","approachCopy","peopleCopy","experienceCopy","studioTitle","studioCopy","collectiveCopy","workCopy","contactCopy","territoryTitle","territoryCopy","capCreative","capProduction","capPost","capLab"]);if(!isRecord(t)||Object.keys(t).length!==1||Object.entries(t).some(([lang,fields])=>!['en','pt'].includes(lang)||!isRecord(fields)||Object.entries(fields).some(([key,value])=>!keys.has(key)||typeof value!=='string'||value.length>1500||!value.trim())))return res.status(400).json({error:'Invalid translations'});}
    if('webMarketing' in body)return res.status(400).json({error:'Use marketing settings'});
    if('webPeopleCover' in body&&!validPeopleCover(body.webPeopleCover))return res.status(400).json({error:'Invalid People cover'});
    if('webApproach' in body && !validApproach(body.webApproach))return res.status(400).json({error:'Invalid What we do media'});
    if('webShowreel' in body && !validShowreel(body.webShowreel))return res.status(400).json({error:'Invalid showreel'});
    if('webCopy' in body && (!isRecord(body.webCopy) || Object.values(body.webCopy).some(v=>typeof v!=='string'||v.length>1500))) return res.status(400).json({error:'Invalid copy'});
    if('webTerritory' in body){const t=body.webTerritory;const https=v=>{try{return new URL(v).protocol==='https:'}catch{return false;}};if(!isRecord(t)||typeof t.title!=='string'||!t.title.trim()||t.title.length>300||typeof t.description!=='string'||!t.description.trim()||t.description.length>1500||typeof t.image1!=='string'||t.image1.length>2048||!https(t.image1)||typeof t.image2!=='string'||t.image2.length>2048||(t.image2&&!https(t.image2)))return res.status(400).json({error:'Invalid territory'});}
    if('webCapabilities' in body && (!Array.isArray(body.webCapabilities)||body.webCapabilities.length!==4||body.webCapabilities.some(v=>!isRecord(v)||typeof v.titulo!=='string'||typeof v.descripcion!=='string'||!v.titulo.trim()||!v.descripcion.trim()))) return res.status(400).json({error:'Invalid capabilities'});
    if('logos' in body && (!Array.isArray(body.logos)||body.logos.some(v=>typeof v!=='string'))) return res.status(400).json({error:'Invalid logos'});
    if('crew' in body && (!Array.isArray(body.crew)||body.crew.some(v=>!isRecord(v)||typeof v.nombre!=='string'||!validItemTranslations(v.translations,['cargo','bio'])))) return res.status(400).json({error:'Invalid crew'});
    try { const {value:old,version}=await readContent(pathInfo,{});if(!isRecord(old))throw Error('Invalid stored info');const next={...defaultInfo,...old,...body};if('webCopy' in body)next.webCopy={...(isRecord(old.webCopy)?old.webCopy:{}),...body.webCopy};if('webTranslations' in body){const prior=isRecord(old.webTranslations)?old.webTranslations:{};next.webTranslations={...prior};for(const [lang,fields] of Object.entries(body.webTranslations))next.webTranslations[lang]={...(isRecord(prior[lang])?prior[lang]:{}),...fields};}await saveContent(pathInfo,next,version);res.json({success:true}); } catch(err){writeFailure(res,err);}
});

app.get('/api/redes',async(req,res)=>{try{res.json((await readPublicContent(pathRedes,{instagram:'',behance:'',linkedin:'',twitter:''})).value);}catch(err){writeFailure(res,err);}});
app.post('/api/redes',async(req,res)=>{if(!isRecord(req.body)||Object.values(req.body).some(v=>typeof v!=='string'))return res.status(400).json({error:'Invalid URLs'});try{const {version}=await readContent(pathRedes,{});await saveContent(pathRedes,req.body,version);res.json({success:true});}catch(err){writeFailure(res,err);}});
app.get('/api/colores',async(req,res)=>{try{res.json((await readPublicContent(pathColores,[{claro:'#FAF9F6',oscuro:'#1A1A1A'}])).value);}catch(err){writeFailure(res,err);}});
app.post('/api/colores',async(req,res)=>{if(!Array.isArray(req.body)||req.body.some(p=>!isRecord(p)||!/^#[0-9a-f]{6}$/i.test(p.claro)||!/^#[0-9a-f]{6}$/i.test(p.oscuro)))return res.status(400).json({error:'Invalid colors'});try{const {version}=await readContent(pathColores,[]);await saveContent(pathColores,req.body,version);res.json({success:true});}catch(err){writeFailure(res,err);}});

app.get('/api/proyectos',async(req,res)=>{try{const {value:rows,version}=await readPublicContent(pathProyectos,[]);if(!Array.isArray(rows))throw Error('Invalid stored projects');res.set('ETag',revision(rows));res.set('Cache-Control','no-store');res.json(rows);}catch(err){writeFailure(res,err);}});
app.post('/api/proyectos',async(req,res)=>{if(!validProject(req.body))return res.status(400).json({error:'Invalid project'});try{const {value:rows,version}=await readContent(pathProyectos,[]);if(!Array.isArray(rows))throw Error('Invalid stored projects');rows.push(req.body);await saveContent(pathProyectos,rows,version);res.json({success:true});}catch(err){writeFailure(res,err);}});
app.put('/api/proyectos',async(req,res)=>{if(!Array.isArray(req.body)||req.body.some(p=>!validProject(p)))return res.status(400).json({error:'Invalid projects'});try{const {value:rows,version}=await readContent(pathProyectos,[]);if(!Array.isArray(rows))throw Error('Invalid stored projects');const match=req.get('If-Match');if(match&&match!==revision(rows))return res.status(409).json({error:'Inventory changed. Reload before saving.'});await saveContent(pathProyectos,req.body,version);res.json({success:true});}catch(err){writeFailure(res,err);}});
app.delete('/api/proyectos/:index',async(req,res)=>{try{const {value:rows,version}=await readContent(pathProyectos,[]);const index=Number(req.params.index);if(!Array.isArray(rows)||!Number.isInteger(index)||index<0||index>=rows.length)return res.status(400).json({error:'Invalid index'});rows.splice(index,1);await saveContent(pathProyectos,rows,version);res.json({success:true});}catch(err){writeFailure(res,err);}});

// Manual content backup; deliberately excludes contacts, keys and environment variables.
app.get('/api/admin/backup',async(req,res)=>{
    try{
        const data=firestoreEnabled?await store.snapshot():{proyectos:readJson(pathProyectos,[]),info:readJson(pathInfo,{}),colores:readJson(pathColores,[]),redes:readJson(pathRedes,{})};
        const snapshot={format:'wv-cms-backup-v1',createdAt:new Date().toISOString(),environment:'production',...data};
        res.set('Cache-Control','no-store');
        res.attachment('WV-CMS-backup-'+snapshot.createdAt.slice(0,10)+'.json').json(snapshot);
    }catch(err){writeFailure(res,err);}
});


function validateBackup(s){
    if(!isRecord(s)||s.format!=='wv-cms-backup-v1'||s.environment!=='production'||!Array.isArray(s.proyectos)||s.proyectos.some(p=>!validProject(p))||!isRecord(s.info)||!Array.isArray(s.colores)||s.colores.some(p=>!isRecord(p)||!/^#[0-9a-f]{6}$/i.test(p.claro)||!/^#[0-9a-f]{6}$/i.test(p.oscuro))||!isRecord(s.redes)||Object.values(s.redes).some(v=>typeof v!=='string'))return false;
    const allowed=new Set(['textoDestacado','textoManifiesto','logos','servicios','crew','webCopy','webTerritory','webCapabilities','webTranslations','webShowreel','webApproach','webPeopleCover','webMarketing']);
    if(Object.keys(s.info).some(k=>!allowed.has(k)))return false;
    const i=s.info;
    if(i.logos!==undefined&&(!Array.isArray(i.logos)||i.logos.some(v=>typeof v!=='string')))return false;
    if(i.crew!==undefined&&(!Array.isArray(i.crew)||i.crew.some(v=>!isRecord(v)||typeof v.nombre!=='string'||!validItemTranslations(v.translations,['cargo','bio']))))return false;
    if(i.webCopy!==undefined&&(!isRecord(i.webCopy)||Object.values(i.webCopy).some(v=>typeof v!=='string'||v.length>1500)))return false;
    if(i.webTranslations!==undefined&&(!isRecord(i.webTranslations)||Object.entries(i.webTranslations).some(([l,v])=>!['en','pt'].includes(l)||!isRecord(v)||Object.values(v).some(x=>typeof x!=='string'||x.length>1500))))return false;
    if(i.webMarketing!==undefined&&!validMarketing(i.webMarketing))return false;
    if(i.webPeopleCover!==undefined&&!validPeopleCover(i.webPeopleCover))return false;
    if(i.webApproach!==undefined&&!validApproach(i.webApproach))return false;
    if(i.webShowreel!==undefined&&!validShowreel(i.webShowreel))return false;
    if(i.webTerritory!==undefined&&(!isRecord(i.webTerritory)||Object.values(i.webTerritory).some(v=>typeof v!=='string')))return false;
    if(i.webCapabilities!==undefined&&(!Array.isArray(i.webCapabilities)||i.webCapabilities.some(v=>!isRecord(v)||typeof v.titulo!=='string'||typeof v.descripcion!=='string')))return false;
    return true;
}
app.post('/api/admin/restore',async(req,res)=>{
    const s=req.body;
    if(!validateBackup(s))return res.status(400).json({error:'Invalid production backup'});
    if(firestoreEnabled){try{await store.restore(s);publicContentCache.clear();return res.json({success:true,projects:s.proyectos.length,storage:'firestore'});}catch(err){return writeFailure(res,err);}}
    const pairs=[[pathProyectos,s.proyectos],[pathInfo,s.info],[pathColores,s.colores],[pathRedes,s.redes]];
    const staged=[],changed=[];
    try{
        for(const [file,value] of pairs){
            const previous=fs.existsSync(file)?fs.readFileSync(file):null;
            const temp=file+'.restore-'+crypto.randomUUID()+'.tmp';
            staged.push({file,temp,previous});
            fs.writeFileSync(temp,JSON.stringify(value,null,2),{flag:'wx'});
        }
        for(const item of staged){fs.renameSync(item.temp,item.file);changed.push(item);}
        publicContentCache.clear();
        res.json({success:true,projects:s.proyectos.length});
    }catch(err){
        for(const item of changed.reverse())try{if(item.previous===null)fs.unlinkSync(item.file);else{const tmp=item.file+'.rollback-'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,item.previous,{flag:'wx'});fs.renameSync(tmp,item.file);}}catch(rollback){console.error('CMS restore rollback:',rollback.message);}
        writeFailure(res,err);
    }finally{for(const item of staged)try{fs.unlinkSync(item.temp);}catch{}}
});

// Production: independent Google Sheets inbox; never fall back to volatile storage.
const testContactsPath = path.join(DATA_DIR, 'contactos-dev-tests.json');
const sheetsReady = () => !!(process.env.WV_LEADS_SHEET_ID && process.env.WV_GOOGLE_SERVICE_ACCOUNT_JSON);
let googleToken, googleExpiry=0;
function contactFailure(code){const e=new Error('Contact integration failed');e.contactCode=code;return e;}
function safeContactError(err){return typeof err?.contactCode==='string'&&/^[A-Z0-9_]+$/.test(err.contactCode)?err.contactCode:(err?.name==='TimeoutError'?'TIMEOUT':'UNEXPECTED');}
async function sheetsToken(){
    if(googleToken && googleExpiry>Date.now()+60000) return googleToken;
    let account;try{account=JSON.parse(process.env.WV_GOOGLE_SERVICE_ACCOUNT_JSON);}catch{throw contactFailure('INVALID_JSON');}
    if(!account||account.type!=='service_account'||typeof account.client_email!=='string'||typeof account.private_key!=='string')throw contactFailure('INVALID_ACCOUNT_FIELDS');
    const now=Math.floor(Date.now()/1000);
    const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
    const claims=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iss:account.client_email,scope:'https://www.googleapis.com/auth/spreadsheets',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
    let assertion;try{assertion=claims+'.'+crypto.sign('RSA-SHA256',Buffer.from(claims),account.private_key).toString('base64url');}catch{throw contactFailure('INVALID_PRIVATE_KEY');}
    const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw contactFailure('GOOGLE_TOKEN_HTTP_'+res.status);
    const data=await res.json();if(!data.access_token)throw contactFailure('GOOGLE_TOKEN_MISSING');
    googleToken=data.access_token;googleExpiry=Date.now()+Number(data.expires_in||3600)*1000;return googleToken;
}
async function sheetRequest(range, suffix='', body){
    const rawId=process.env.WV_LEADS_SHEET_ID.trim();if(!/^[A-Za-z0-9_-]{20,100}$/.test(rawId))throw contactFailure('INVALID_SHEET_ID');
    const id=encodeURIComponent(rawId);
    const token=await sheetsToken();
    const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+id+'/values/'+encodeURIComponent(range)+suffix,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(8000)});
    if(!response.ok){let reason='';try{const data=await response.json();const candidate=data?.error?.details?.find(x=>x?.reason)?.reason;if(['SERVICE_DISABLED','ACCESS_TOKEN_SCOPE_INSUFFICIENT','PERMISSION_DENIED','API_DISABLED','RATE_LIMIT_EXCEEDED'].includes(candidate))reason='_'+candidate;}catch{}throw contactFailure('SHEETS_HTTP_'+response.status+reason);}
    return response.json();
}
const contactLimits={nombre:120,empresa:160,email:254,telefono:50,tipo:100,mensaje:3000};
const contactTypes=['Publicidad','Contenido digital','Comunicación corporativa','Postproducción / adaptaciones','Otro'];
const attempts=new Map();
function allowContact(req){
    const now=Date.now();for(const [k,v] of attempts){if(v.until<=now)attempts.delete(k);}
    const key=requestKey(req);let item=attempts.get(key)||{count:0,until:now+600000};
    if(item.count>=10||(!attempts.has(key)&&attempts.size>=5000))return false;
    item.count++;attempts.set(key,item);return true;
}
app.post('/api/contacto',async(req,res)=>{
    res.set('Cache-Control','no-store');
    // Only configured production origins may submit; JSON keeps cross-origin form posts out.
    if(!prod.origins.has(req.get('Origin'))||!req.is('application/json'))return res.status(403).json({error:'Invalid origin'});
    if(!allowContact(req)){res.set('Retry-After','600');return res.status(429).json({error:'Too many requests'});}
    if(!isRecord(req.body))return res.status(400).json({error:'Invalid contact'});
    if(req.body.website)return res.status(400).json({error:'Invalid contact'});
    const lead={id:crypto.randomUUID(),fecha:new Date().toISOString(),estado:'Nuevo'};
    for(const [key,max] of Object.entries(contactLimits)){
        const val=req.body[key]??'';if(typeof val!=='string'||val.length>max)return res.status(400).json({error:'Invalid contact'});lead[key]=val.trim();
    }
    if(!lead.nombre||!lead.mensaje||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)||(lead.tipo&&!contactTypes.includes(lead.tipo)))return res.status(400).json({error:'Invalid contact'});
    try{
        if(sheetsReady()){
            await sheetRequest('Consultas!A1:L',':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',{values:[[lead.id,lead.fecha,lead.nombre,lead.empresa,lead.email,lead.telefono,lead.tipo,lead.mensaje,lead.estado,'','','']]});
            return res.status(201).json({success:true,mode:'sheet'});
        }
        return res.status(503).json({error:'Contact storage unavailable'});
    }catch(err){console.error('Contact integration: '+safeContactError(err));return res.status(503).json({error:'Contact storage unavailable'});}
});
app.get('/api/contactos',async(req,res)=>{
    res.set('Cache-Control','no-store');
    try{
        if(sheetsReady()){
            const data=await sheetRequest('Consultas!A2:L');
            const keys=['id','fecha','nombre','empresa','email','telefono','tipo','mensaje','estado','responsable','accion','observaciones'];
            const rows=(data.values||[]).filter(v=>v[0]).map(v=>Object.fromEntries(keys.map((k,i)=>[k,String(v[i]??'')])));
            return res.json({mode:'sheet',rows,spreadsheetUrl:'https://docs.google.com/spreadsheets/d/'+encodeURIComponent(process.env.WV_LEADS_SHEET_ID)+'/edit'});
        }
        return res.status(503).json({error:'Contact inbox unavailable'});
    }catch(err){console.error('Contact inbox: '+safeContactError(err));return res.status(503).json({error:'Contact inbox unavailable'});}
});

// Invalid/oversized request bodies must never return stack traces or HTML.
app.use((err,req,res,next)=>{
    if(res.headersSent)return next(err);
    res.set('Cache-Control','no-store');
    if(err.type==='entity.too.large')return res.status(413).json({error:'Request too large'});
    if(err.type==='entity.parse.failed')return res.status(400).json({error:'Invalid JSON'});
    console.error('Request failed');
    return res.status(500).json({error:'Request failed'});
});

app.listen(PORT, () => {console.log('Servidor W&V Listo en puerto: '+PORT);if(process.env.WV_R2_ENDPOINT){try{mediaStorage.list(mediaStorage.config()).then(d=>console.log('Media R2 check: OK ('+d.items.length+' assets)')).catch(e=>console.error('Media R2 check: '+(/^R2_HTTP_\d+$/.test(e.message)?e.message:'FAILED')));}catch(e){console.error('Media R2 check: NOT_CONFIGURED');}}if(process.env.WV_R2_ENDPOINT)readMediaUsage().then(d=>console.log('Media usage check: OK ('+Object.keys(d.references).length+' referenced R2 keys)')).catch(()=>console.error('Media usage check: FAILED'));if(process.env.WV_MEDIA_DRIVE_FOLDER_ID)driveConnector.browse().then(d=>console.log('Drive media check: OK ('+d.items.length+' items on first page)')).catch(e=>console.error('Drive media check: '+driveMedia.safeCode(e)));if(sheetsReady())sheetRequest('Consultas!A1:A1').then(data=>console.log('Contact sheet check: '+(data.values?.[0]?.[0]==='ID consulta'?'OK':'HEADER_MISMATCH'))).catch(err=>console.error('Contact sheet check: '+safeContactError(err)));});

