(()=>{'use strict';
const form=document.getElementById('cmsForm'),list=document.getElementById('projectRows');
if(!form||!list)return;
const $=id=>document.getElementById(id),cap=960,bitrate=650000;
const authorized=()=>location.origin===API_BASE&&document.body.classList.contains('cms-unlocked')&&!!$('adminToken').value.trim();
const assertAuth=()=>{if(!authorized())throw Error('Ingresá al CMS.');};
const allowed=new Set(['media.wvstudio.com.ar']);
function sourceURL(value){try{const u=new URL(value);return u.protocol==='https:'&&allowed.has(u.hostname)&&!u.username&&!u.password&&!u.port&&/^\/media\/portfolio\/[a-z0-9-]+\.mp4$/i.test(u.pathname)?u.href:null;}catch{return null;}}
function waitEvent(el,event,timeout=12000){return new Promise((ok,fail)=>{let timer;const clear=()=>{clearTimeout(timer);el.removeEventListener(event,done);el.removeEventListener('error',error);};const done=()=>{clear();ok();};const error=()=>{clear();fail(Error('No se pudo leer el video.'));};el.addEventListener(event,done,{once:true});el.addEventListener('error',error,{once:true});timer=setTimeout(()=>{clear();fail(Error('No se pudo preparar el video a tiempo.'));},timeout);});}
const mime=()=>typeof MediaRecorder==='undefined'?'':['video/mp4;codecs=avc1.42001f','video/mp4;codecs=avc1','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t))||'';
const asBlob=(canvas,type,quality)=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('No se pudo generar la portada.')),type,quality));
async function encode(file,progress){
 const url=URL.createObjectURL(file),v=document.createElement('video');
 v.muted=true;v.defaultMuted=true;v.playsInline=true;v.preload='auto';
 v.style.cssText='position:fixed;left:0;top:0;width:2px;height:2px;opacity:.001;pointer-events:none;';
 document.body.append(v);
 let stream,recorder,frame=0,stopTimer,recordingInterrupted=false;const interrupted=()=>{if(document.hidden&&recorder?.state==='recording'){recordingInterrupted=true;recorder.stop();v.pause();}};document.addEventListener('visibilitychange',interrupted);
 try{
  const loaded=waitEvent(v,'loadeddata');v.src=url;await loaded;
  if(!Number.isFinite(v.duration)||v.duration<.4||!v.videoWidth||!v.videoHeight)throw Error('Formato de video no compatible.');
  const scale=Math.min(1,cap/Math.max(v.videoWidth,v.videoHeight));
  const canvas=document.createElement('canvas');canvas.width=Math.max(2,Math.round(v.videoWidth*scale/2)*2);canvas.height=Math.max(2,Math.round(v.videoHeight*scale/2)*2);
  const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Canvas no disponible.');
  const draw=()=>ctx.drawImage(v,0,0,canvas.width,canvas.height);
  const seek=async time=>{if(Math.abs(v.currentTime-time)<.02)return;const done=waitEvent(v,'seeked');v.currentTime=time;await done;};
  await seek(Math.min(.5,v.duration*.15));draw();let poster=await asBlob(canvas,'image/webp',.8);
  if(poster.type!=='image/webp')poster=await asBlob(canvas,'image/jpeg',.84);
  const originalUsable=file.type==='video/mp4'&&file.size<=1024*1024&&v.duration<=5.15;
  const type=mime();if(!type||!canvas.captureStream)return {poster,video:null,originalUsable,note:'El navegador no puede codificar MP4; se generó solo la portada.'};
  await seek(0);draw();stream=canvas.captureStream(24);
  try{recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:bitrate});}catch{return {poster,video:null,originalUsable,note:'Codificador MP4 no disponible; se generó solo la portada.'};}
  progress('Comprimiendo video (hasta 5 segundos)…');
  const parts=[];const limit=Math.min(5,v.duration);
  const result=new Promise((ok,fail)=>{recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};recorder.onerror=()=>fail(Error('No se pudo codificar MP4.'));recorder.onstop=()=>ok(new Blob(parts,{type:'video/mp4'}));});
  const stop=()=>{if(recorder.state!=='inactive')recorder.stop();v.pause();};
  const tick=()=>{draw();if(v.currentTime>=limit-.035||v.ended){stop();return;}frame=requestAnimationFrame(tick);};
  recorder.start();try{await v.play();}catch{stop();await result;return {poster,video:null,originalUsable,note:'El navegador bloqueó la reproducción; se generó solo la portada.'};}
  frame=requestAnimationFrame(tick);stopTimer=setTimeout(stop,(limit+2)*1000);
  const output=await result;
  if(recordingInterrupted)return {poster,video:null,originalUsable,note:'La pestaña pasó a segundo plano; se conservó el original.'};
  if(output.size<2000||output.size>=file.size)return {poster,video:null,originalUsable,note:'Se conservó el preview original; no se obtuvo una versión más liviana.'};
  // Validate a decoded frame before making a new file available for publication.
  const verify=document.createElement('video'),outURL=URL.createObjectURL(output);
  try{verify.muted=true;verify.preload='auto';const ready=waitEvent(verify,'loadeddata',8000);verify.src=outURL;await ready;if(!verify.videoWidth)throw Error('MP4 sin imagen.');}
  catch{return {poster,video:null,originalUsable,note:'No se pudo verificar el MP4 generado; se conservó el original.'};}
  finally{verify.removeAttribute('src');verify.load();URL.revokeObjectURL(outURL);}
  return {poster,video:output,note:Math.round(output.size/1024)+' KB de video'};
 }finally{document.removeEventListener('visibilitychange',interrupted);clearTimeout(stopTimer);cancelAnimationFrame(frame);if(recorder&&recorder.state!=='inactive')recorder.stop();stream?.getTracks().forEach(t=>t.stop());v.pause();v.removeAttribute('src');v.load();v.remove();URL.revokeObjectURL(url);}
}
async function fetchVideo(url){const r=await originalFetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(45000)});if(!r.ok)throw Error('No se pudo descargar el video (HTTP '+r.status+').');const bytes=Number(r.headers.get('Content-Length'));if(bytes>75*1048576)throw Error('El video supera 75 MB.');const b=await r.blob();if(!b.size||b.size>75*1048576||!b.type.startsWith('video/'))throw Error('Video no admitido.');return b;}
async function upload(blob,name,category){
 assertAuth();
 const r=await originalFetch(API_BASE+'/api/admin/media/sign',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+$('adminToken').value.trim()},body:JSON.stringify({name,type:blob.type,size:blob.size,category}),cache:'no-store'});
 if(!r.ok)throw Error('Firma R2 HTTP '+r.status);
 const p=await r.json(),dest=new URL(p.uploadUrl),pub=new URL(p.url);
 if(dest.protocol!=='https:'||!dest.hostname.endsWith('.r2.cloudflarestorage.com')||pub.protocol!=='https:'||!allowed.has(pub.hostname))throw Error('Destino R2 inválido.');
 assertAuth();
 const put=await originalFetch(dest.href,{method:'PUT',headers:{'Content-Type':blob.type},body:blob,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(90000)});
 if(!put.ok)throw Error('R2 HTTP '+put.status);
 const check=await originalFetch(pub.href,{method:'HEAD',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!check.ok||Number(check.headers.get('Content-Length'))!==blob.size)throw Error('No se pudo verificar el archivo publicado.');
 return pub.href;
}
function make(tag,label){const e=document.createElement(tag);if(label)e.textContent=label;return e;}
function button(label){const b=make('button',label);b.type='button';b.className='border border-current font-bold';return b;}
const box=make('fieldset');box.className='border p-3 grid gap-3';box.append(make('legend','Preview optimizado · 5 segundos'));
const file=make('input');file.type='file';file.accept='video/mp4,video/quicktime,.mp4,.mov';
const single=button('Generar preview y portada desde archivo o URL actual');
const info=make('p','Seleccioná un clip o usá la URL R2 actual. La compresión se hace en tu navegador, sin modificar el video completo. Revisá los campos y guardá la ficha.');info.className='upload-hint';
const status=make('p');status.setAttribute('role','status');status.className='upload-hint';
box.append(info,file,single,status);form.elements.previewSrc.closest('div').append(box);
const batch=button('Optimizar previews publicados sin portada');
const batchStatus=make('p','Genera portadas y versiones más livianas de los videos R2 que todavía no tienen portada. Conserva los originales y los datos de las fichas.');batchStatus.className='upload-hint';batchStatus.setAttribute('role','status');
list.before(batch,batchStatus);
let busy=false;
function locked(on){busy=on;single.disabled=batch.disabled=file.disabled=on;}
single.onclick=async()=>{
 if(busy||!authorized())return;
 const source=file.files?.[0],url=sourceURL(form.elements.previewSrc.value);
 if(!source&&!url){status.textContent='Seleccioná un video local o una URL de preview R2 de producción.';return;}
 if(source&&(source.size>75*1048576||!source.size)){status.textContent='Seleccioná un video de hasta 75 MB.';return;}
 if(form.elements.tipo.value!=='video'){status.textContent='Elegí tipo Video en la ficha.';return;}
 if(!confirm('Generar y subir archivos públicos a R2 de producción? El preview nuevo usa los primeros 5 segundos; el video completo no se toca.'))return;
 const edit=editingIndex,current=form.elements.previewSrc.value,title=form.elements.titulo.value,oldPoster=form.elements.posterSrc.value;
 locked(true);
 try{
  status.textContent='Preparando…';const input=source||await fetchVideo(url);const out=await encode(input,v=>status.textContent=v);
  if(source&&!out.video&&!out.originalUsable)throw Error(out.note+' Para un video nuevo, usá un navegador con codificación MP4 o subí el preview ya preparado desde la biblioteca.');
  const name=title||source?.name||'proyecto',cat=form.elements.seccion.value==='destacados'?'home':'portfolio';
  status.textContent='Subiendo y verificando…';const preview=out.video?await upload(out.video,name+'-preview-web-5s.mp4',cat):source?await upload(input,name+'-preview-web-5s.mp4',cat):current;
  const poster=await upload(out.poster,name+'-poster.'+(out.poster.type==='image/webp'?'webp':'jpg'),cat);
  if(edit!==editingIndex||current!==form.elements.previewSrc.value||title!==form.elements.titulo.value||oldPoster!==form.elements.posterSrc.value)throw Error('La ficha cambió durante la carga; los archivos nuevos quedaron en la biblioteca.');
  assertAuth();form.elements.previewSrc.value=preview;form.elements.posterSrc.value=poster;status.textContent='Listo: '+out.note+'. Guardá la ficha para publicar. No se modificó el original.';file.value='';
  document.dispatchEvent(new Event('wv-content-saved'));
 }catch(e){status.textContent=e.message;}finally{locked(false);}
};
batch.onclick=async()=>{
 if(busy||!authorized())return;
 if(editingIndex!==-1||inventoryDirty){batchStatus.textContent='Guardá o cancelá la edición primero.';return;}
 locked(true);const errors=[];
 try{
  // Fetch a fresh inventory and use the exact revision on the conditional update.
  const r=await fetch(API_BASE+'/api/proyectos',{cache:'no-store'});if(!r.ok)throw Error('No se pudo leer el inventario.');
  const rev=r.headers.get('ETag'),rows=await r.json();if(!rev||!Array.isArray(rows))throw Error('No se pudo verificar la revisión.');
  const targets=rows.map((p,i)=>({p,i,url:sourceURL(p.previewSrc)})).filter(({p,url})=>p.visible!==false&&p.seccion==='portfolio'&&p.tipo==='video'&&!p.posterSrc&&url);
  if(!targets.length){batchStatus.textContent='No hay previews publicados sin portada para procesar.';return;}
  if(!confirm('Optimizar '+targets.length+' previews públicos? Se crearán nuevos archivos. Los originales quedan intactos; solo se reemplazarán los enlaces de las fichas verificadas. Mantené esta pestaña abierta.'))return;
  let count=0,saved=0,bytes=0;
  for(const {p,i,url} of targets){
   try{assertAuth();batchStatus.textContent=(count+1)+'/'+targets.length+' · '+p.titulo+' · descargando…';const src=await fetchVideo(url),out=await encode(src,m=>batchStatus.textContent=(count+1)+'/'+targets.length+' · '+p.titulo+' · '+m);
    batchStatus.textContent=(count+1)+'/'+targets.length+' · subiendo y verificando…';
    const preview=out.video?await upload(out.video,p.titulo+'-preview-web-5s.mp4','portfolio'):p.previewSrc;
    const poster=await upload(out.poster,p.titulo+'-poster.'+(out.poster.type==='image/webp'?'webp':'jpg'),'portfolio');
    rows[i]={...p,previewSrc:preview,posterSrc:poster};saved++;if(out.video)bytes+=src.size-out.video.size;
   }catch(e){errors.push(p.titulo+': '+e.message);}finally{count++;}
  }
  if(saved){assertAuth();if(editingIndex!==-1||inventoryDirty)throw Error('El editor cambió. Los nuevos archivos están en la biblioteca, pero no se publicaron.');const write=await fetch(API_BASE+'/api/proyectos',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':rev},body:JSON.stringify(rows)});if(!write.ok)throw Error(write.status===409?'Otro usuario cambió el inventario. No se publicaron los enlaces nuevos.':'No se publicaron los enlaces (HTTP '+write.status+').');await loadInventory();}
  batchStatus.textContent=saved+'/'+targets.length+' fichas actualizadas. Ahorro de video: '+(bytes/1048576).toFixed(1)+' MB. Originales intactos.'+(errors.length?' Errores: '+errors.join(' · '):'');
 }catch(e){batchStatus.textContent=e.message;}finally{locked(false);}
};
})();
