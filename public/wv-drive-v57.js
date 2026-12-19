(()=>{'use strict';
const $=id=>document.getElementById(id),root=$('mediaLibrary');if(!root)return;
const dialog=$('drivePicker'),status=$('driveStatus'),list=$('driveRows'),crumbs=$('driveCrumbs'),choose=$('driveImport'),all=$('driveSelectAll'),next=$('driveNext'),prev=$('drivePrevious'),cat=$('driveCategory'),close=$('driveClose'),open=$('driveOpen');
let items=[],path=[],pageStack=[],pageToken=null,nextToken=null,folder=null,busy=false,loading=false,generation=0;
const checked=new Set();
const unlocked=()=>location.origin===API_BASE&&document.body.classList.contains('cms-unlocked')&&!!$('adminToken').value.trim();
const size=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
function control(name,fn){const b=document.createElement('button');b.type='button';b.className='border border-current font-bold';b.textContent=name;b.onclick=fn;return b;}
async function api(suffix,body){
 if(!unlocked())throw Error('Ingresá al CMS.');
 const res=await originalFetch(API_BASE+'/api/admin/media/drive'+suffix,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+$('adminToken').value.trim(),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
 let data;try{data=await res.json();}catch{throw Error('HTTP '+res.status);}
 if(!res.ok)throw Error(data.error||'HTTP '+res.status);return data;
}
function controls(){
 const available=items.filter(f=>f.eligible);
 choose.disabled=busy||loading||!checked.size;
 choose.textContent=checked.size?'Importar '+checked.size+' archivo'+(checked.size===1?'':'s')+' a R2':'Importar a R2';
 all.disabled=busy||loading||!available.length;all.checked=available.length>0&&available.every(f=>checked.has(f.id));all.indeterminate=checked.size>0&&!all.checked;
 next.disabled=busy||loading||!nextToken;prev.disabled=busy||loading||!pageStack.length;cat.disabled=busy;close.disabled=busy;
 for(const el of [...crumbs.querySelectorAll('button'),...list.querySelectorAll('button,input')])el.disabled=busy||loading||el.dataset.ineligible==='1';
}
function render(){
 crumbs.replaceChildren();
 for(const p of path){const b=control(p.name,()=>navigate(p.id));crumbs.append(b);}
 list.replaceChildren();
 for(const f of items){
  const row=document.createElement('div');row.className='drive-file';
  if(f.folder)row.append(control('📁 '+f.name,()=>navigate(f.id)));
  else{
   const label=document.createElement('label');const cb=document.createElement('input');cb.type='checkbox';cb.checked=checked.has(f.id);cb.dataset.ineligible=f.eligible?'0':'1';
   cb.onchange=()=>{if(cb.checked)checked.add(f.id);else checked.delete(f.id);controls();};
   const name=document.createElement('span');name.textContent=f.name;
   label.append(cb,name);row.append(label);
   const detail=document.createElement('small');detail.textContent=size(f.size)+(f.eligible?' · '+(f.type==='video/mp4'?'Video':'Imagen'):' · No importable (tamaño o permisos)');row.append(detail);
  }
  list.append(row);
 }
 if(!items.length)list.textContent='No hay imágenes, videos MP4 o subcarpetas en esta página.';
 controls();
}
async function load(id,token,back){
 if(!unlocked()||busy||loading)return;
 const run=++generation;
 loading=true;checked.clear();items=[];path=[];nextToken=null;status.textContent='Consultando Drive…';render();
 try{
  const q=new URLSearchParams();if(id)q.set('folder',id);if(token)q.set('page',token);
  const data=await api('?'+q.toString());
  if(run!==generation||!unlocked())return;
  path=data.path;folder=path[path.length-1].id;items=data.items;pageToken=token||null;pageStack=back;nextToken=data.nextPageToken;
  status.textContent=items.filter(x=>x.eligible).length+' archivos disponibles en esta página.';
 }catch(e){if(run===generation){status.textContent=e.message;items=[];pageStack=[];}}
 finally{if(run===generation){loading=false;render();}}
}
function navigate(id){load(id,null,[]);}
open.onclick=()=>{if(!unlocked()||busy)return;cat.value=$('mediaCategory').value;dialog.showModal();navigate(null);};
close.onclick=()=>{if(!busy)dialog.close();};
dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
dialog.addEventListener('close',()=>{generation++;loading=false;checked.clear();items=[];path=[];render();});
next.onclick=()=>{if(nextToken)load(folder,nextToken,[...pageStack,pageToken]);};
prev.onclick=()=>{if(pageStack.length)load(folder,pageStack[pageStack.length-1],pageStack.slice(0,-1));};
all.onchange=()=>{checked.clear();if(all.checked)for(const f of items)if(f.eligible)checked.add(f.id);render();};
choose.onclick=async()=>{
 if(busy||loading||!checked.size||!unlocked())return;
 const files=items.filter(f=>checked.has(f.id)&&f.eligible),category=cat.value;
 if(!confirm('Copiar '+files.length+' archivo(s) a R2 público? Usá solo material autorizado para publicación. Los originales de Drive no se modifican.'))return;
 busy=true;controls();const errors=[];let count=0;
 for(let i=0;i<files.length;i++){
  if(!unlocked()){errors.push('Sesión cerrada. Importación detenida.');break;}
  const f=files[i];status.textContent='Importando '+(i+1)+'/'+files.length+' · '+f.name+'…';
  try{await api('/import',{id:f.id,category});checked.delete(f.id);count++;}catch(e){errors.push(f.name+': '+e.message);}
 }
 busy=false;
 if(!unlocked()){if(dialog.open)dialog.close();return;}
 status.textContent=count+' de '+files.length+' importados.'+(errors.length?' '+errors.join(' · '):' Ya están en Media Library.');
 render();$('mediaRefresh').click();
};
$('cmsLock').addEventListener('click',()=>{generation++;loading=false;checked.clear();items=[];path=[];if(dialog.open&&!busy)dialog.close();});
})();
