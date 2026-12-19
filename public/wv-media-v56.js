(()=>{'use strict';
const root=document.getElementById('mediaLibrary');if(!root)return;
const $=id=>document.getElementById(id),status=$('mediaStatus'),rows=$('mediaRows'),input=$('mediaFiles'),picker=$('mediaPicker'),pickRows=$('mediaPickRows'),category=$('mediaCategory'),search=$('mediaSearch'),filter=$('mediaFilter'),upload=$('mediaUpload'),refresh=$('mediaRefresh');
const accepted={'image/jpeg':15,'image/png':15,'image/webp':15,'image/gif':15,'video/mp4':75};
let items=[],busy=false,loaded=false,generation=0,target=null;
const unlocked=()=>location.origin===API_BASE&&document.body.classList.contains('cms-unlocked')&&!!$('adminToken').value.trim();
async function api(path,body){if(!unlocked())throw Error('Ingresá al CMS.');const r=await originalFetch(API_BASE+'/api/admin/media'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+$('adminToken').value.trim(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});if(!r.ok)throw Error('R2 / HTTP '+r.status);return r.json();}
const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
function button(label,fn){const b=document.createElement('button');b.type='button';b.className='border border-current font-bold';b.textContent=label;b.onclick=fn;return b;}
function card(item,picking){const el=document.createElement('article');el.className='media-card';
 const preview=document.createElement(item.type==='video'?'div':'img');preview.className='media-thumb';if(item.type==='video'){preview.textContent='▶ MP4';}else{preview.src=item.url;preview.alt=item.name;preview.loading='lazy';preview.onerror=()=>{preview.replaceWith(document.createTextNode('Imagen no disponible'));};}const title=document.createElement('strong');title.textContent=item.name;const meta=document.createElement('small');meta.textContent=item.category+' · '+size(item.size);
 const actions=document.createElement('div');actions.className='media-actions';const a=document.createElement('a');a.href=item.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Ver ↗';actions.append(a);
 if(picking)actions.append(button('Usar archivo',()=>{if(!target||!unlocked())return;target.value=item.url;target.dispatchEvent(new Event('input',{bubbles:true}));target.dispatchEvent(new Event('change',{bubbles:true}));picker.close();target.focus();target=null;}));
 else actions.append(button('Copiar URL',async()=>{try{await navigator.clipboard.writeText(item.url);status.textContent='URL copiada: '+item.name;}catch{status.textContent='Abrí Ver y copiá la dirección.';}}));
 el.append(preview,title,meta,actions);return el;
}
function render(){rows.replaceChildren();const q=search.value.trim().toLowerCase(),f=filter.value;const list=items.filter(x=>(f==='all'||x.category===f)&&(!q||x.name.toLowerCase().includes(q)));for(const item of list)rows.append(card(item,false));if(!list.length)rows.textContent=loaded?'No hay archivos para mostrar.':'Actualizá para consultar la biblioteca.';}
function renderPicker(){pickRows.replaceChildren();if(!target)return;const imageOnly=target.matches('#territoryImage1,#territoryImage2,#logoUrl,.crew-foto,[name=posterSrc]');const list=items.filter(i=>!imageOnly||i.type==='image');for(const i of list)pickRows.append(card(i,true));if(!list.length)pickRows.textContent='No hay archivos compatibles. Cargalos primero en Media Library.';}
async function load(){const run=++generation;status.textContent='Consultando R2…';try{const d=await api('');if(run!==generation||!unlocked())return;items=d.items.sort((a,b)=>b.modified.localeCompare(a.modified));loaded=true;render();if(picker.open)renderPicker();status.textContent=items.length+' archivos en R2'+(d.truncated?' · se muestran los primeros 1000':'')+'.';}catch(e){if(run===generation)status.textContent=e.message+' · revisá la conexión.';}}
refresh.onclick=()=>load();search.oninput=render;filter.onchange=render;
let selected=[];
function select(files){selected=Array.from(files);$('mediaSelection').textContent=selected.length?selected.length+' archivos seleccionados · '+size(selected.reduce((n,f)=>n+f.size,0)):'Sin archivos seleccionados.';upload.disabled=!selected.length||busy;}
input.onchange=()=>select(input.files);
const drop=$('mediaDrop');for(const event of ['dragenter','dragover'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.add('media-over');});for(const event of ['dragleave','drop'])drop.addEventListener(event,e=>{e.preventDefault();drop.classList.remove('media-over');if(event==='drop'&&!busy)select(e.dataTransfer.files);});
upload.onclick=async()=>{if(busy||!selected.length||!unlocked())return;if(!confirm('Subir '+selected.length+' archivos a un almacenamiento PÚBLICO de desarrollo? Seleccioná solo material autorizado para publicarse.'))return;
 const files=selected.slice(),cat=category.value;busy=true;upload.disabled=true;input.disabled=true;category.disabled=true;let ok=0;const errors=[];
 for(let i=0;i<files.length;i++){const f=files[i];if(!unlocked()){errors.push('Sesión cerrada; carga detenida.');break;}try{
  if(!Object.hasOwn(accepted,f.type)||!f.size||f.size>accepted[f.type]*1048576)throw Error('Formato o tamaño no admitido');
  status.textContent='Subiendo '+(i+1)+'/'+files.length+' · '+f.name+'…';
  const p=await api('/sign',{name:f.name,type:f.type,size:f.size,category:cat});
  if(!unlocked())throw Error('Sesión cerrada');
  const destination=new URL(p.uploadUrl);if(destination.protocol!=='https:'||!destination.hostname.endsWith('.r2.cloudflarestorage.com'))throw Error('Destino inválido');
  const r=await originalFetch(destination.href,{method:'PUT',headers:{'Content-Type':f.type},body:f,credentials:'omit',redirect:'error'});if(!r.ok)throw Error('R2 HTTP '+r.status);ok++;
 }catch(e){errors.push(f.name+': '+e.message);}}
 busy=false;input.disabled=false;category.disabled=false;input.value='';select([]);if(!unlocked())return;await load();status.textContent=ok+' de '+files.length+' cargados.'+(errors.length?' '+errors.join(' · '):'');
};
$('mediaPickClose').onclick=()=>picker.close();picker.addEventListener('close',()=>{target=null;});
function attach(){for(const field of document.querySelectorAll('#cmsForm [name=previewSrc],#cmsForm [name=lightboxSrc],#cmsForm [name=posterSrc],#territoryImage1,#territoryImage2,#logoUrl,.crew-foto')){if(field.dataset.mediaPicker)continue;field.dataset.mediaPicker='1';const b=button('Elegir de Media Library',async()=>{if(!unlocked())return;target=field;picker.showModal();pickRows.textContent='Cargando biblioteca…';await load();renderPicker();});b.classList.add('media-choose');field.after(b);}}
attach();new MutationObserver(attach).observe(document.getElementById('infoCrewForm'),{childList:true,subtree:true});
$('gateForm').addEventListener('submit',()=>{const timer=setInterval(()=>{if(unlocked()){clearInterval(timer);load();}},300);setTimeout(()=>clearInterval(timer),10000);});
$('cmsLock').addEventListener('click',()=>{if(!unlocked()){generation++;items=[];loaded=false;render();status.textContent='Ingresá al CMS.';if(picker.open)picker.close();}});
render();
})();