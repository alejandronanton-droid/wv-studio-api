(()=>{'use strict';
const root=document.getElementById('mediaLibrary');if(!root)return;
const $=id=>document.getElementById(id),status=$('mediaStatus'),rows=$('mediaRows'),input=$('mediaFiles'),picker=$('mediaPicker'),pickRows=$('mediaPickRows'),category=$('mediaCategory'),search=$('mediaSearch'),filter=$('mediaFilter'),upload=$('mediaUpload'),refresh=$('mediaRefresh'),preview=$('mediaPreview');
const accepted={'image/jpeg':15,'image/png':15,'image/webp':15,'image/gif':15,'video/mp4':75};
const categories={portfolio:'Portfolio',territory:'Our Territory',people:'People',logos:'Clientes',home:'Home / Reel',other:'Otros'};
let items=[],busy=false,loaded=false,generation=0,usageGeneration=0,target=null,references=null,usageState='idle',truncated=false,previewItem=null;
const unlocked=()=>location.origin===API_BASE&&document.body.classList.contains('cms-unlocked')&&!!$('adminToken').value.trim();
async function api(path,body){
 if(!unlocked())throw Error('Ingresá al CMS.');
 const r=await originalFetch(API_BASE+'/api/admin/media'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+$('adminToken').value.trim(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
 if(!r.ok)throw Error('HTTP '+r.status);return r.json();
}
const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
const normal=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const format=i=>i.key.split('.').pop().toUpperCase();
function button(label,fn){const b=document.createElement('button');b.type='button';b.className='border border-current font-bold';b.textContent=label;b.onclick=fn;return b;}
function element(tag,value,className){const el=document.createElement(tag);if(value!==undefined)el.textContent=value;if(className)el.className=className;return el;}
function refs(i){return references&&Object.hasOwn(references,i.key)?references[i.key]:[];}
function usage(i){if(!references)return 'unknown';const r=refs(i);if(!r.length)return 'free';return r.some(x=>x.visible===true)?'visible':r.some(x=>x.visible===null)?'reference':'hidden';}
const usageNames={unknown:'Uso sin verificar',free:'Sin referencias en CMS',visible:'En uso · visible',reference:'En uso · revisar',hidden:'En uso · ficha oculta'};
function fits(i){
 if(!target)return true;
 if(target.matches('#territoryImage1,#territoryImage2'))return i.type==='image'||i.type==='video';
 if(target.matches('#logoUrl,.crew-foto,[name=posterSrc],#showreelPoster,#approachPoster,#peopleCover'))return i.type==='image';
 if(target.matches('#showreelLoop,#showreelFull,#approachVideo'))return i.type==='video';
 if(target.matches('#cmsForm [name=previewSrc],#cmsForm [name=lightboxSrc]')){
  const type=$('cmsForm').elements.tipo.value;
  if(type==='image'||type==='foto')return i.type==='image';
  if(target.name==='lightboxSrc')return i.type==='video';
 }
 return true;
}
function choose(i){
 if(!target||!target.isConnected||!unlocked()||!fits(i))return;
 const destination=target;
 destination.value=i.url;destination.dispatchEvent(new Event('input',{bubbles:true}));destination.dispatchEvent(new Event('change',{bubbles:true}));
 if(preview.open)preview.close();if(picker.open)picker.close();target=null;destination.focus();
}
function showPreview(i,picking){
 if(!unlocked())return;
 previewItem=i;$('mediaPreviewTitle').textContent=i.name;
 $('mediaPreviewMeta').textContent=(categories[i.category]||i.category)+' · '+format(i)+' · '+size(i.size)+' · '+usageNames[usage(i)];
 const stage=$('mediaPreviewStage');stage.replaceChildren();$('mediaPreviewStatus').textContent='';
 if(i.type==='video'){
  const v=document.createElement('video');v.controls=true;v.playsInline=true;v.preload='metadata';v.src=i.url;v.addEventListener('error',()=>{$('mediaPreviewStatus').textContent='No se pudo reproducir. Verificá el formato y el enlace.';});stage.append(v);
 }else{
  const img=document.createElement('img');img.alt=i.name;img.src=i.url;img.onerror=()=>{$('mediaPreviewStatus').textContent='No se pudo cargar la imagen.';};stage.append(img);
 }
 $('mediaPreviewLink').href=i.url;$('mediaPreviewUse').hidden=!picking||!target||!fits(i);
 preview.showModal();
}
$('mediaPreviewClose').onclick=()=>preview.close();
$('mediaPreviewUse').onclick=()=>{if(previewItem)choose(previewItem);};
preview.addEventListener('close',()=>{const stage=$('mediaPreviewStage');for(const v of stage.querySelectorAll('video')){v.pause();v.removeAttribute('src');v.load();}stage.replaceChildren();previewItem=null;});
function card(i,picking){
 const el=element('article',undefined,'media-card');
 const thumb=button('',()=>showPreview(i,picking));thumb.className='media-thumb media-thumb-button';thumb.setAttribute('aria-label','Previsualizar '+i.name);
 if(i.type==='video'){thumb.append(element('span','▶ MP4'),element('small','Reproducir'));}
 else{const img=document.createElement('img');img.src=i.url;img.alt=i.name;img.loading='lazy';img.onerror=()=>img.replaceWith(element('span','Imagen no disponible'));thumb.append(img);}
 const title=element('strong',i.name),meta=element('small',(categories[i.category]||i.category)+' · '+format(i)+' · '+size(i.size));
 const tag=element('span',usageNames[usage(i)],'media-usage-tag');tag.dataset.usage=usage(i);
 const actions=element('div',undefined,'media-actions');
 actions.append(button('Ver',()=>showPreview(i,picking)));
 if(picking)actions.append(button('Usar archivo',()=>choose(i)));
 else actions.append(button('Copiar URL',async()=>{try{await navigator.clipboard.writeText(i.url);status.textContent='URL copiada: '+i.name;}catch{status.textContent='Abrí la vista previa y copiá el enlace directo.';}}));
 el.append(thumb,title,meta,tag);
 if(refs(i).length){
  const detail=document.createElement('details');detail.className='media-refs';detail.append(element('summary',refs(i).length+' referencia'+(refs(i).length===1?'':'s')));
  const list=document.createElement('ul');for(const r of refs(i)){const li=element('li',r.section+' · '+r.label+' · '+r.field+(r.visible===false?' (oculta)':r.visible===null?' (visibilidad sin verificar)':''));list.append(li);}detail.append(list);el.append(detail);
 }
 el.append(actions);return el;
}
function filtered(picking){
 const q=normal(picking?$('mediaPickSearch').value:search.value),f=picking?$('mediaPickCategory').value:filter.value,t=picking?$('mediaPickType').value:$('mediaType').value,u=picking?'all':$('mediaUsage').value;
 return items.filter(i=>(!picking||fits(i))&&(f==='all'||i.category===f)&&(t==='all'||i.type===t)&&(u==='all'||usage(i)===u)&&(!q||normal(i.name+' '+(categories[i.category]||'')+' '+format(i)).includes(q)));
}
function render(){
 const list=filtered(false);rows.replaceChildren();
 for(const i of list)rows.append(card(i,false));
 if(!list.length)rows.textContent=loaded?'No hay archivos que coincidan con los filtros.':'Actualizá para consultar la biblioteca.';
 const counts=$('mediaCounts');counts.textContent=loaded?list.length+' de '+items.length+' archivos'+(truncated?' · listado parcial (máx. 1000)':''):'';
 $('mediaUsageStatus').textContent=usageState==='ready'?items.filter(i=>refs(i).length>0).length+' en uso · '+items.filter(i=>refs(i).length===0).length+' sin referencias guardadas en el CMS':usageState==='error'?'No se pudo verificar el uso. Los archivos quedan protegidos.':usageState==='loading'?'Verificando referencias guardadas…':'';
}
function renderPicker(){
 if(!picker.open||!target)return;const list=filtered(true);pickRows.replaceChildren();
 for(const i of list)pickRows.append(card(i,true));
 if(!list.length)pickRows.textContent=loaded?'No hay archivos compatibles con estos filtros.':'Consultando biblioteca…';
 $('mediaPickStatus').textContent=loaded?list.length+' archivos compatibles'+(truncated?' · listado parcial':''):'Consultando R2…';
}
function rerender(){render();renderPicker();}
async function refreshUsage(){
 if(!unlocked())return;const run=++usageGeneration;references=null;usageState='loading';rerender();
 try{const d=await api('/usage');if(!d.references||d.scope!=='development-cms')throw Error('Respuesta inválida');if(run!==usageGeneration||!unlocked())return;references=d.references;usageState='ready';}
 catch{if(run!==usageGeneration)return;references=null;usageState='error';}
 if(run===usageGeneration)rerender();
}
async function load(){
 if(!unlocked())return;const run=++generation;status.textContent='Consultando R2…';const usageRequest=refreshUsage();
 try{const d=await api('');if(run!==generation||!unlocked())return;items=d.items.sort((a,b)=>b.modified.localeCompare(a.modified));loaded=true;truncated=d.truncated;rerender();status.textContent='Biblioteca actualizada.';}
 catch(e){if(run===generation){status.textContent='R2 / '+e.message+' · revisá la conexión.';if(picker.open)$('mediaPickStatus').textContent=status.textContent;}}
 await usageRequest;
}
refresh.onclick=load;search.oninput=render;filter.onchange=render;$('mediaType').onchange=render;$('mediaUsage').onchange=render;
$('mediaPickSearch').oninput=renderPicker;$('mediaPickCategory').onchange=renderPicker;$('mediaPickType').onchange=renderPicker;
$('mediaPickRefresh').onclick=load;
document.addEventListener('wv-content-saved',()=>{if(unlocked())refreshUsage();});
$('cmsNav').querySelector('a[href="#mediaLibrary"]')?.addEventListener('click',()=>{if(unlocked())load();});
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
function destinationLabel(field){
 if(field.matches('.crew-foto'))return 'People · '+(field.closest('.crew-item-row')?.querySelector('.crew-nombre')?.value||'Foto');
 if(field.id.startsWith('showreel'))return 'Home / Reel · '+({showreelLoop:'Loop',showreelFull:'Reel completo',showreelPoster:'Portada'})[field.id];
 if(field.id==='peopleCover')return 'Home / Our People · Imagen';
 if(field.id.startsWith('approach'))return 'Home / What we do · '+(field.id==='approachVideo'?'Video':'Portada');
 if(field.id==='logoUrl')return 'Clientes · Logo';
 if(field.id.startsWith('territoryImage'))return 'Our Territory · Fondo '+field.id.slice(-1);
 const section=$('cmsForm').elements.seccion.value==='destacados'?'Home / Reel':'Portfolio';
 return section+' · '+({previewSrc:'Previsualización',lightboxSrc:'Reproducción',posterSrc:'Miniatura'})[field.name];
}
$('mediaPickClose').onclick=()=>picker.close();
picker.addEventListener('close',()=>{target=null;});
function attach(){
 for(const field of document.querySelectorAll('#cmsForm [name=previewSrc],#cmsForm [name=lightboxSrc],#cmsForm [name=posterSrc],#territoryImage1,#territoryImage2,#logoUrl,.crew-foto,#showreelLoop,#showreelFull,#showreelPoster,#approachVideo,#approachPoster,#peopleCover')){
  if(field.dataset.mediaPicker)continue;field.dataset.mediaPicker='1';
  const b=button('Elegir de Media Library',async()=>{
   if(!unlocked())return;target=field;$('mediaPickTitle').textContent='Elegir archivo · '+destinationLabel(field);
   $('mediaPickSearch').value='';$('mediaPickCategory').value='all';$('mediaPickType').value='all';picker.showModal();renderPicker();await load();
  });b.classList.add('media-choose');field.after(b);
 }
}
attach();new MutationObserver(attach).observe($('infoCrewForm'),{childList:true,subtree:true});
$('gateForm').addEventListener('submit',()=>{const timer=setInterval(()=>{if(unlocked()){clearInterval(timer);load();}},300);setTimeout(()=>clearInterval(timer),10000);});
$('cmsLock').addEventListener('click',()=>{if(!unlocked()){generation++;usageGeneration++;items=[];loaded=false;references=null;usageState='idle';if(preview.open)preview.close();if(picker.open)picker.close();render();status.textContent='Ingresá al CMS.';}});
render();
})();
