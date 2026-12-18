const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;
const crypto = require('crypto');
const DATA_DIR = process.env.WV_DATA_DIR || path.join(__dirname, '.development-data');
fs.mkdirSync(DATA_DIR, {recursive:true});
for (const name of ['proyectos.json','colores.json','redes.json','info.json']) {
    const target = path.join(DATA_DIR,name);
    if (!fs.existsSync(target) && fs.existsSync(path.join(__dirname,name))) fs.copyFileSync(path.join(__dirname,name),target,fs.constants.COPYFILE_EXCL);
}


const pathProyectos = path.join(DATA_DIR, 'proyectos.json');
const pathColores = path.join(DATA_DIR, 'colores.json'); 
const pathRedes = path.join(DATA_DIR, 'redes.json'); 
const pathInfo = path.join(DATA_DIR, 'info.json');
const pathContacto = path.join(DATA_DIR, 'contactos.json'); // ? Archivo para guardar mensajes

// Puerta de enlace CORS Nativa e Infalible
app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-Match');
    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use('/api', (req,res,next)=>{
    if (['GET','HEAD','OPTIONS'].includes(req.method) || (req.method==='POST' && req.path==='/contacto')) return next();
    const token=process.env.WV_ADMIN_TOKEN;
    if (!token) return res.status(503).json({error:'Administrative writes disabled'});
    const expected=Buffer.from('Bearer '+token);
    const actual=Buffer.from(req.get('Authorization')||'');
    if(actual.length!==expected.length || !crypto.timingSafeEqual(actual,expected)) return res.status(401).json({error:'Unauthorized'});
    next();
});
app.post('/api/admin/validate', (req,res)=>{res.set('Cache-Control','no-store');res.json({success:true});});
app.use(express.static(path.join(__dirname, 'public')));

const defaultInfo = {
    textoDestacado: "Desafiando proporciones de forma matemática. Pensamos en grande, producimos en vertical.",
    textoManifiesto: "No creemos en los formatos rígidos. Creamos narrativas cinemáticas adaptadas a la velocidad del consumo digital. W&V opera desde Latam hacia el mundo.",
    logos: [
        "https://upload.wikimedia.org/wikipedia/commons/7/75/Sony_Music_logo.svg",
        "https://upload.wikimedia.org/wikipedia/commons/2/24/Adidas_logo.svg",
        "https://upload.wikimedia.org/wikipedia/commons/d/d2/Warner_Bros._Discovery_logo.svg"
    ],
    servicios: [
        { titulo: "Dirección & Idea", descripcion: "Guión, desarrollo de conceptos híbridos..." },
        { titulo: "Producción Rígida", descripcion: "Logística técnica de alta fidelidad..." },
        { titulo: "Post & VFX", descripcion: "Montaje rítmico acelerado por hardware..." },
        { titulo: "Diseño Cromático", descripcion: "Corrección cromática cinematográfica avanzada..." }
    ],
    crew: [
        { foto: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=800", nombre: "Aleksander W.", cargo: "Director de Arte / Founder", bio: "Trayectoria audiovisual..." },
        { foto: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=80&w=800", nombre: "Valentin V.", cargo: "Realizador VFX / Fullstack", bio: "Sistemas multimedia..." }
    ]
};

// Rutas de API
app.get('/api/info',(req,res)=>{try{const info=readJson(pathInfo,{});if(!isRecord(info))throw Error('Invalid stored info');res.json({...defaultInfo,...info});}catch(err){writeFailure(res,err);}});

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
function writeFailure(res, err) { console.error('CMS storage:', err.message); return res.status(500).json({error:'Storage failed'}); }
const isRecord = v => !!v && typeof v === 'object' && !Array.isArray(v);
const validProject = p => isRecord(p) && typeof p.titulo === 'string' && !!p.titulo.trim();
function revision(value) { return '"' + crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex') + '"'; }

app.post('/api/info', (req, res) => {
    const body=req.body;
    if(!isRecord(body)) return res.status(400).json({error:'Invalid info'});
    if('webCopy' in body && (!isRecord(body.webCopy) || Object.values(body.webCopy).some(v=>typeof v!=='string'||v.length>1500))) return res.status(400).json({error:'Invalid copy'});
    if('webTerritory' in body){const t=body.webTerritory;const https=v=>{try{return new URL(v).protocol==='https:'}catch{return false;}};if(!isRecord(t)||typeof t.title!=='string'||!t.title.trim()||t.title.length>300||typeof t.description!=='string'||!t.description.trim()||t.description.length>1500||typeof t.image1!=='string'||t.image1.length>2048||!https(t.image1)||typeof t.image2!=='string'||t.image2.length>2048||(t.image2&&!https(t.image2)))return res.status(400).json({error:'Invalid territory'});}
    if('webCapabilities' in body && (!Array.isArray(body.webCapabilities)||body.webCapabilities.length!==4||body.webCapabilities.some(v=>!isRecord(v)||typeof v.titulo!=='string'||typeof v.descripcion!=='string'||!v.titulo.trim()||!v.descripcion.trim()))) return res.status(400).json({error:'Invalid capabilities'});
    if('logos' in body && (!Array.isArray(body.logos)||body.logos.some(v=>typeof v!=='string'))) return res.status(400).json({error:'Invalid logos'});
    if('crew' in body && (!Array.isArray(body.crew)||body.crew.some(v=>!isRecord(v)||typeof v.nombre!=='string'))) return res.status(400).json({error:'Invalid crew'});
    try { const old=readJson(pathInfo,{});if(!isRecord(old))throw Error('Invalid stored info');const next={...defaultInfo,...old,...body};if('webCopy' in body)next.webCopy={...(isRecord(old.webCopy)?old.webCopy:{}),...body.webCopy};saveJson(pathInfo,next);res.json({success:true}); } catch(err){writeFailure(res,err);}
});

app.get('/api/redes', (req,res)=>{try{res.json(readJson(pathRedes,{instagram:'',behance:'',linkedin:'',twitter:''}));}catch(err){writeFailure(res,err);}});
app.post('/api/redes', (req,res)=>{if(!isRecord(req.body)||Object.values(req.body).some(v=>typeof v!=='string'))return res.status(400).json({error:'Invalid URLs'});try{saveJson(pathRedes,req.body);res.json({success:true});}catch(err){writeFailure(res,err);}});
app.get('/api/colores', (req,res)=>{try{res.json(readJson(pathColores,[{claro:'#FAF9F6',oscuro:'#1A1A1A'}]));}catch(err){writeFailure(res,err);}});
app.post('/api/colores', (req,res)=>{if(!Array.isArray(req.body)||req.body.some(p=>!isRecord(p)||!/^#[0-9a-f]{6}$/i.test(p.claro)||!/^#[0-9a-f]{6}$/i.test(p.oscuro)))return res.status(400).json({error:'Invalid colors'});try{saveJson(pathColores,req.body);res.json({success:true});}catch(err){writeFailure(res,err);}});

app.get('/api/proyectos',(req,res)=>{try{const rows=readJson(pathProyectos,[]);if(!Array.isArray(rows))throw Error('Invalid stored projects');res.set('ETag',revision(rows));res.set('Cache-Control','no-store');res.json(rows);}catch(err){writeFailure(res,err);}});
app.post('/api/proyectos',(req,res)=>{if(!validProject(req.body))return res.status(400).json({error:'Invalid project'});try{const rows=readJson(pathProyectos,[]);if(!Array.isArray(rows))throw Error('Invalid stored projects');rows.push(req.body);saveJson(pathProyectos,rows);res.json({success:true});}catch(err){writeFailure(res,err);}});
app.put('/api/proyectos',(req,res)=>{if(!Array.isArray(req.body)||req.body.some(p=>!validProject(p)))return res.status(400).json({error:'Invalid projects'});try{const rows=readJson(pathProyectos,[]);if(!Array.isArray(rows))throw Error('Invalid stored projects');const match=req.get('If-Match');if(match&&match!==revision(rows))return res.status(409).json({error:'Inventory changed. Reload before saving.'});saveJson(pathProyectos,req.body);res.json({success:true});}catch(err){writeFailure(res,err);}});
app.delete('/api/proyectos/:index',(req,res)=>{try{const rows=readJson(pathProyectos,[]);const index=Number(req.params.index);if(!Array.isArray(rows)||!Number.isInteger(index)||index<0||index>=rows.length)return res.status(400).json({error:'Invalid index'});rows.splice(index,1);saveJson(pathProyectos,rows);res.json({success:true});}catch(err){writeFailure(res,err);}});

// ? NUEVA RUTA: Recibir y almacenar datos del formulario de contacto
app.post('/api/contacto', (req, res) => {
    fs.readFile(pathContacto, 'utf8', (err, data) => {
        let mensajes = [];
        if (!err && data) { try { mensajes = JSON.parse(data); } catch(e){} }
        
        // Empuja el nuevo mensaje recibido
        mensajes.push({
            nombre: req.body.nombre,
            email: req.body.email,
            mensaje: req.body.mensaje,
            fecha: new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
        });
        
        fs.writeFile(pathContacto, JSON.stringify(mensajes, null, 2), (writeErr) => {
            if (writeErr) return res.status(500).json({ error: "Error al guardar el mensaje" });
            res.json({ success: true });
        });
    });
});

app.listen(PORT, () => console.log(`? Servidor W&V Listo en puerto: ${PORT}`));