'use strict';
const approvedOrigins=new Set(['https://wideandvertical.com.ar','https://wvstudio.com.ar']);
const previewOrigin='https://wv-studio-api.onrender.com';
const publicRoutes=['/','/portfolio','/studio','/contacto'];
function config(env=process.env){
 const origin=env.WV_PUBLIC_ORIGIN||'';
 if(origin&&!approvedOrigins.has(origin))throw Error('Invalid WV_PUBLIC_ORIGIN');
 const origins=new Set([previewOrigin,...(origin?[origin]:[])]);
 return {origin,origins,canIndex:env.WV_ALLOW_INDEXING==='1'&&!!origin,canTrack:env.WV_ALLOW_MARKETING==='1'&&!!origin};
}
function canonicalRequest(req,c){return !!c.origin&&req.get('Host')?.toLowerCase()===new URL(c.origin).host;}
function seo(req,c){return c.canIndex&&canonicalRequest(req,c);}
module.exports={config,canonicalRequest,seo,publicRoutes};
