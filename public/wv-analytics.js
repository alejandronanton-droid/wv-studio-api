/* W&V development marketing; no optional tags before consent. */
(()=>{
'use strict';
if(location.origin!=='https://wv-studio-dev.onrender.com')return;
const routes={home:'/',portfolio:'/portfolio',studio:'/studio',contact:'/contacto'};
const routeNow=()=>location.pathname==='/portfolio'||location.pathname==='/portfolio.html'?'portfolio':location.pathname==='/studio'?'studio':location.pathname==='/contacto'||location.hash==='#contact'?'contact':'home';
let route=routeNow(),cfg={},choice={analytics:false,ads:false},lastPage=null,loaded=false,ga=false,ads=false,meta=false,gtm=false,panel,checks={};
const allowedEvents={generate_lead:['lead_source'],project_view:['project_title','media_type'],showreel_open:[],showreel_play:[],social_click:['network']};
const clean=v=>typeof v==='string'&&!/[@\r\n]/.test(v)?v.slice(0,100):undefined;
const campaign=new URLSearchParams();
for(const [key,val] of new URLSearchParams(location.search)){if(/^(utm_(source|medium|campaign|content|id)|gclid|gbraid|wbraid)$/.test(key)&&/^[A-Za-z0-9._~ +\-]{1,100}$/.test(val))campaign.set(key,val);}
function safeLocation(first){const p=new URLSearchParams(campaign);if(!choice.ads)for(const k of ['gclid','gbraid','wbraid'])p.delete(k);return location.origin+routes[route]+(first&&p.size?'?'+p.toString():'');}
function send(name,params={}){
    const data={...params,page_location:safeLocation(name==='page_view'&&lastPage===null),page_referrer:'',environment:'development'};
    if(ga)window.gtag('event',name,{...data,send_to:cfg.measurementId,debug_mode:true});
    if(ads&&name==='generate_lead')window.gtag('event','conversion',{send_to:cfg.adsId+'/'+cfg.adsLabel,page_location:safeLocation(false)});
    if(meta){
        // The pixel natively observes browser history in this SPA. Send only the initial PageView ourselves.
        const event={project_view:'ViewContent',generate_lead:'Lead'}[name]||(name==='page_view'&&lastPage===null?'PageView':null);
        if(event)window.fbq('track',event);
    }
    if(gtm)window.dataLayer.push({event:'wv_'+name,...data});
}
function page(){if(!loaded||lastPage===route)return;send('page_view',{page_title:document.title});lastPage=route;}
window.WVAnalytics={view(next){if(Object.hasOwn(routes,next)){route=next;page();}},track(name,params={}){if(!Object.hasOwn(allowedEvents,name))return;const safe={};for(const key of allowedEvents[name]){const val=clean(params[key]);if(val!==undefined)safe[key]=val;}send(name,safe);}};
const hasAnalytics=()=>!!(cfg.measurementId||cfg.gtmId),hasAds=()=>!!(cfg.adsId||cfg.metaId||cfg.gtmId);
const storageKey=()=> 'wv-marketing-consent-v2-'+[cfg.measurementId,cfg.gtmId,cfg.adsId,cfg.adsLabel,cfg.metaId].map(v=>v||'-').join('_');
function readChoice(){try{const v=JSON.parse(localStorage.getItem(storageKey()));return v&&typeof v.analytics==='boolean'&&typeof v.ads==='boolean'?v:null;}catch{return null;}}
function persist(v){try{localStorage.setItem(storageKey(),JSON.stringify(v));return true;}catch{return false;}}
const consentState=(v)=>({analytics_storage:v.analytics?'granted':'denied',ad_storage:v.ads?'granted':'denied',ad_user_data:v.ads?'granted':'denied',ad_personalization:'denied'});
function removeCookies(v){for(const item of document.cookie.split(';')){const key=item.split('=')[0].trim();if((!v.analytics&&/^(_ga(?:_|$)|_gid$|_gat(?:_|$))/.test(key))||(!v.ads&&/^(_gcl(?:_|$)|_fbp$|_fbc$)/.test(key))){document.cookie=key+'=; Max-Age=0; path=/; SameSite=Lax';document.cookie=key+'=; Max-Age=0; path=/; domain='+location.hostname+'; SameSite=Lax';}}}
function script(src,onError){const el=document.createElement('script');el.async=true;el.referrerPolicy='no-referrer';el.src=src;el.onerror=()=>{onError();el.remove();};document.head.append(el);}
function init(){
    if(loaded)return;
    ga=!!(choice.analytics&&cfg.measurementId);ads=!!(choice.ads&&cfg.adsId&&cfg.adsLabel);meta=!!(choice.ads&&cfg.metaId);gtm=!!(choice.analytics&&choice.ads&&cfg.gtmId);
    if(!(ga||ads||meta||gtm))return;
    if(ga||ads||gtm){window.dataLayer=window.dataLayer||[];window.gtag=function(){window.dataLayer.push(arguments);};window.gtag('consent','default',consentState({analytics:false,ads:false}));window.gtag('consent','update',consentState(choice));}
    if(ga||ads){window.gtag('js',new Date());if(ga)window.gtag('config',cfg.measurementId,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:safeLocation(true),page_referrer:'',debug_mode:true});if(ads)window.gtag('config',cfg.adsId,{send_page_view:false,allow_ad_personalization_signals:false,page_location:safeLocation(true),page_referrer:''});script('https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(ga?cfg.measurementId:cfg.adsId),()=>{ga=ads=false;});}
    if(gtm){window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});script('https://www.googletagmanager.com/gtm.js?id='+encodeURIComponent(cfg.gtmId),()=>{gtm=false;});}
    if(meta){if(!window.fbq){const f=function(){f.callMethod?f.callMethod.apply(f,arguments):f.queue.push(arguments);};f.push=f;f.loaded=true;f.version='2.0';f.queue=[];window.fbq=f;window._fbq=f;}window.fbq('consent','grant');window.fbq('set','autoConfig',false,cfg.metaId);window.fbq('init',cfg.metaId);script('https://connect.facebook.net/en_US/fbevents.js',()=>{meta=false;});}
    loaded=true;page();
}
function apply(v,save){v={analytics:!!(hasAnalytics()&&v.analytics),ads:!!(hasAds()&&v.ads)};const changed=v.analytics!==choice.analytics||v.ads!==choice.ads;const stored=save?persist(v):true;
    if(loaded&&changed){ga=ads=meta=gtm=false;if(window.gtag)window.gtag('consent','update',consentState({analytics:false,ads:false}));if(window.fbq)window.fbq('consent','revoke');if(cfg.measurementId)window['ga-disable-'+cfg.measurementId]=true;removeCookies(v);if(!stored){try{sessionStorage.setItem(storageKey(),JSON.stringify(v));}catch{}}location.reload();return;}
    choice=v;if(cfg.measurementId)window['ga-disable-'+cfg.measurementId]=!v.analytics;removeCookies(v);if(checks.analytics)checks.analytics.checked=v.analytics;if(checks.ads)checks.ads.checked=v.ads;init();if(panel)panel.hidden=true;
}
const tr=(es,en,pt)=>document.documentElement.lang==='en'?en:document.documentElement.lang.toLowerCase().startsWith('pt')?pt:es;
function controls(){
    panel=document.createElement('section');panel.id='wv-analytics-consent';panel.hidden=true;panel.setAttribute('aria-label',tr('Preferencias de cookies','Cookie preferences','Preferências de cookies'));
    const title=document.createElement('strong');title.textContent=tr('Uso de cookies','Use of cookies','Uso de cookies');
    const p=document.createElement('p');p.textContent=tr('Este sitio web utiliza cookies para mejorar tu experiencia de navegación.','This site uses cookies to improve your browsing experience.','Este site utiliza cookies para melhorar sua experiência de navegação.');panel.append(title,p);
    function option(k,label){const wrap=document.createElement('label'),box=document.createElement('input');box.type='checkbox';checks[k]=box;wrap.append(box,document.createTextNode(label));panel.append(wrap);}
    if(hasAnalytics())option('analytics',tr('Estadísticas de uso','Usage analytics','Estatísticas de uso'));
    if(hasAds())option('ads',tr('Medición publicitaria','Advertising measurement','Medição publicitária'));
    const buttons=document.createElement('div');function button(label,action,id){const b=document.createElement('button');b.type='button';if(id)b.id=id;b.textContent=label;b.onclick=action;buttons.append(b);return b;}
    const deny=button(tr('Rechazar','Reject','Recusar'),()=>apply({analytics:false,ads:false},true));
    if(hasAds())button(tr('Guardar preferencias','Save preferences','Salvar preferências'),()=>apply({analytics:checks.analytics?.checked,ads:checks.ads?.checked},true));
    button(tr('Aceptar','Accept','Aceitar'),()=>apply({analytics:true,ads:true},true),'wv-analytics-accept');
    panel.append(buttons);document.body.append(panel);
    const settings=document.createElement('button');settings.id='wv-analytics-settings';settings.type='button';settings.textContent=tr('Preferencias de cookies','Cookie preferences','Preferências de cookies');settings.onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden){if(checks.analytics)checks.analytics.checked=choice.analytics;if(checks.ads)checks.ads.checked=choice.ads;deny.focus();}};
    const footer=document.querySelector('.footer-zocalo');if(footer)footer.after(settings);else document.body.append(settings);
    let saved=readChoice();if(!saved){try{const temp=sessionStorage.getItem(storageKey());sessionStorage.removeItem(storageKey());if(temp)saved=JSON.parse(temp);}catch{}}if(!saved&&!hasAds()&&cfg.measurementId){try{const old=localStorage.getItem('wv-analytics-consent-v1-'+cfg.measurementId);if(old==='yes'||old==='no')saved={analytics:old==='yes',ads:false};}catch{}}
    if(saved)apply(saved,false);else panel.hidden=false;
}
async function start(){try{const r=await fetch('/api/analytics-config',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)return;const d=await r.json();cfg={measurementId:/^G-[A-Z0-9]{6,20}$/.test(d.measurementId||'')?d.measurementId:null,gtmId:/^GTM-[A-Z0-9]{4,20}$/.test(d.gtmId||'')?d.gtmId:null,adsId:/^AW-\d{5,20}$/.test(d.adsId||'')&&/^[A-Za-z0-9_-]{1,100}$/.test(d.adsLabel||'')?d.adsId:null,adsLabel:d.adsLabel,metaId:/^\d{5,25}$/.test(d.metaId||'')?d.metaId:null};if(cfg.gtmId){cfg.measurementId=cfg.adsId=cfg.metaId=null;}if(hasAnalytics()||hasAds())controls();}catch{}}
start();
})();