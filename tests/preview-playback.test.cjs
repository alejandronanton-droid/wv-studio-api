'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const html=fs.readFileSync(require('node:path').join(__dirname,'../public/index.html'),'utf8');
const source=html.slice(html.indexOf('        // Load posters independently'),html.indexOf('        let VISTA_ACTUAL_INDICATOR'));
function setup({mobile=true,saveData=false,reduced=false}={}){
 let frame,observer,hidden=false,modal=false,portfolio=false;
 const noop=()=>{},touch={matches:mobile,addEventListener:noop},motion={matches:reduced,addEventListener:noop};
 const events={};const document={get hidden(){return hidden},documentElement:{classList:{contains:()=>modal}},getElementById:()=>({classList:{contains:()=>portfolio}}),addEventListener:(k,fn)=>events[k]=fn};
 const sandbox={document,window:{addEventListener:noop},navigator:{connection:{saveData,addEventListener:noop}},wvMotion:motion,matchMedia:()=>touch,innerHeight:800,requestAnimationFrame:fn=>(frame=fn,1),IntersectionObserver:class{constructor(fn){observer=fn}observe(){}unobserve(){}},MutationObserver:class{observe(){}}};
 vm.createContext(sandbox);vm.runInContext(source+'\nthis.sync=wvSyncPreviews;this.hover=wvPlayPreview;this.leave=wvStopPreview;this.release=wvReleasePreview;',sandbox);
 function video(center,poster=true){return {isConnected:true,error:null,poster:poster?'image.webp':'',dataset:{wvSrc:'video.mp4'},paused:true,src:'',getAttribute(){return this.src},removeAttribute(){this.src=''},load(){},getBoundingClientRect(){return {top:center-100,bottom:center+100}},play(){this.paused=false;return Promise.resolve()},pause(){this.paused=true}};}
 const flush=()=>{if(frame){let f=frame;frame=null;f();}};
 return {video,see:(...v)=>{observer(v.map(([target,intersectionRatio])=>({target,intersectionRatio,isIntersecting:intersectionRatio>0})));flush();},hide:()=>{hidden=true;events.visibilitychange();flush()},modal:()=>{modal=true;sandbox.sync();flush()},hover:v=>{sandbox.hover(v);flush()},leave:v=>{sandbox.leave(v);flush()},release:v=>sandbox.release(v)};
}
test('mobile plays only most visible preview and switches offscreen',()=>{const t=setup(),a=t.video(400),b=t.video(650);t.see([a,1],[b,.6]);assert.equal(a.paused,false);assert.equal(b.paused,true);assert.equal(b.src,'');t.see([a,0],[b,1]);assert.equal(a.paused,true);assert.equal(b.paused,false);t.modal();assert.equal(b.paused,true);});
test('desktop waits for hover when poster is present',()=>{const t=setup({mobile:false}),a=t.video(400);t.see([a,1]);assert.equal(a.src,'');t.hover(a);assert.equal(a.paused,false);t.leave(a);assert.equal(a.paused,true);});
test('data saver and reduced motion keep static posters',()=>{for(const preferences of [{saveData:true},{reduced:true}]){const t=setup(preferences),a=t.video(400);t.see([a,1]);assert.equal(a.src,'');assert.equal(a.paused,true);}});
test('leaving tab and removing cards pauses playback and releases source',()=>{const t=setup(),a=t.video(400);t.see([a,1]);t.hide();assert.equal(a.paused,true);t.release(a);assert.equal(a.src,'');});
