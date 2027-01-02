'use strict';
// The report is deliberately read-only: an absent CMS reference is not proof
// that a public file is unused elsewhere, including a past backup or external site.
const KEY=/^media\/(portfolio|territory|people|logos|home|other)\/[a-f0-9-]{36}-[a-z0-9-]{1,70}\.(jpg|png|webp|gif|mp4)$/;
function keyFrom(value,base){
 try{const u=new URL(value.trim());if(u.protocol!=='https:'||u.origin!==base||u.username||u.password)return null;const key=decodeURIComponent(u.pathname.slice(1));return KEY.test(key)?key:null;}catch{return null;}
}
function buildUsage(content,base){
 if(!Array.isArray(content?.proyectos)||!content.info||typeof content.info!=='object'||Array.isArray(content.info))throw Error('INVALID_CMS_DATA');
 const origin=new URL(base).origin,refs=Object.create(null);
 const add=(key,data)=>{if(!key)return;const list=refs[key]||(refs[key]=[]);if(!list.some(x=>x.section===data.section&&x.label===data.label&&x.field===data.field&&x.index===data.index))list.push(data);};
 const walk=(value,meta,field)=>{
  if(typeof value==='string'){
   // Normal URL fields, and URLs inside older or unstructured text fields.
   const candidates=[value,...(value.match(/https:\/\/[^\s<>"'\x60]+/g)||[])];
   for(const candidate of candidates)add(keyFrom(candidate,origin)||keyFrom(candidate.replace(/[),.;\]}]+$/,''),origin),{...meta,field});
  }else if(Array.isArray(value)){value.forEach((item,i)=>walk(item,meta,field+' ['+(i+1)+']'));}
  else if(value&&typeof value==='object'){for(const [k,v] of Object.entries(value))walk(v,meta,field?field+' · '+k:k);}
 };
 const fields={previewSrc:'Previsualización',lightboxSrc:'Reproducción',posterSrc:'Miniatura'};
 content.proyectos.forEach((p,i)=>{
  if(!p||typeof p!=='object')throw Error('INVALID_PROJECT_DATA');
  const meta={section:p.seccion==='ambos'?'Home + Portfolio':p.seccion==='destacados'?'Home / Destacados':'Portfolio',label:String(p.titulo||'Pieza sin título'),visible:p.visible!==false,index:i};
  for(const [k,v] of Object.entries(p))walk(v,meta,fields[k]||k);
 });
 const info=content.info;
 if(Array.isArray(info.crew))info.crew.forEach((p,i)=>walk(p,{section:'People',label:String(p?.nombre||'Integrante'),visible:p?.visible!==false,index:i},'Equipo'));
 if(Array.isArray(info.logos))info.logos.forEach((v,i)=>walk(v,{section:'Clientes',label:'Logo '+(i+1),visible:true,index:i},'Logo'));
 if(info.webTerritory){const meta={section:'Our Territory',label:'Fondos y contenido',visible:true,index:0};for(const [k,v] of Object.entries(info.webTerritory))walk(v,meta,({image1:'Fondo 1',image2:'Fondo 2'})[k]||k);}
 if(info.webShowreel){const meta={section:'Home / Reel',label:'Showreel',visible:true,index:0};for(const [k,v] of Object.entries(info.webShowreel))walk(v,meta,({loopSrc:'Loop',lightboxSrc:'Reel completo',posterSrc:'Portada'})[k]||k);}
 if(info.webApproach){const meta={section:'Home / What we do',label:'Fondo',visible:true,index:0};for(const [k,v] of Object.entries(info.webApproach))walk(v,meta,({videoSrc:'Video',posterSrc:'Portada'})[k]||k);}
 if(info.webPeopleCover)walk(info.webPeopleCover,{section:'Home / Our People',label:'Imagen',visible:true,index:0},'Portada');
 for(const [k,v] of Object.entries(info))if(!['crew','logos','webTerritory','webShowreel','webApproach','webPeopleCover'].includes(k))walk(v,{section:'Studio / Home',label:'Contenido web',visible:null,index:0},k);
 if(content.redes)walk(content.redes,{section:'Redes',label:'Enlaces',visible:null,index:0},'');
 if(content.colores)walk(content.colores,{section:'Identidad',label:'Configuración',visible:null,index:0},'');
 return {references:refs,checkedAt:new Date().toISOString(),scope:'production-cms'};
}
module.exports={buildUsage,keyFrom};
