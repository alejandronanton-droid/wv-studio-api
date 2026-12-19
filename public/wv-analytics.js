/* W&V development analytics. No Google requests until opt-in. */
(()=>{
'use strict';
if(location.origin!=='https://wv-studio-dev.onrender.com')return;
const routes={home:'/',portfolio:'/portfolio',studio:'/studio',contact:'/contacto'};
const routeNow=()=>location.pathname==='/portfolio'||location.pathname==='/portfolio.html'?'portfolio':location.pathname==='/studio'?'studio':location.pathname==='/contacto'||location.hash==='#contact'?'contact':'home';
let route=routeNow(), id=null, active=false, loaded=false, lastPage=null, panel, settings;
const allowedEvents={generate_lead:['lead_source'],project_view:['project_title','media_type'],showreel_open:[],showreel_play:[],social_click:['network']};
const clean=v=>typeof v==='string'&&!/[@\r\n]/.test(v)?v.slice(0,100):undefined;
function send(name,params={}){
    if(!active||!id||typeof window.gtag!=='function')return;
    window.gtag('event',name,{...params,send_to:id,page_location:location.origin+routes[route],page_referrer:'',debug_mode:true,environment:'development'});
}
function page(){
    if(!active||lastPage===route)return;lastPage=route;send('page_view',{page_title:document.title});
}
window.WVAnalytics={
    view(next){if(Object.hasOwn(routes,next)){route=next;page();}},
    track(name,params={}){if(!Object.hasOwn(allowedEvents,name))return;const safe={};for(const key of allowedEvents[name]){const val=clean(params[key]);if(val!==undefined)safe[key]=val;}send(name,safe);}
};
const cookieText=(value)=>{const lang=document.documentElement.lang;const phrases={"Preferencias de cookies":["Cookie preferences","Preferências de cookies"],"Uso de cookies":["Use of cookies","Uso de cookies"],"Este sitio web utiliza cookies para mejorar tu experiencia de navegación.":["This site uses cookies to improve your browsing experience.","Este site utiliza cookies para melhorar sua experiência de navegação."],"Rechazar":["Reject","Recusar"],"Aceptar":["Accept","Aceitar"]};return phrases[value]?.[lang==='en'?0:lang==='pt-BR'?1:-1]||value;};
const storageKey=()=> 'wv-analytics-consent-v1-'+id;
function readChoice(){try{return localStorage.getItem(storageKey());}catch{return null;}}
function persist(v){try{localStorage.setItem(storageKey(),v);}catch{}}
function removeCookies(){
    for(const item of document.cookie.split(';')){const key=item.split('=')[0].trim();if(/^(_ga(?:_|$)|_gid$|_gat(?:_|$))/.test(key)){document.cookie=key+'=; Max-Age=0; path=/; SameSite=Lax';document.cookie=key+'=; Max-Age=0; path=/; domain='+location.hostname+'; SameSite=Lax';}}
}
function consent(yes){
    persist(yes?'yes':'no');
    active=yes;
    window['ga-disable-'+id]=!yes;
    if(yes&&!loaded){
        window.dataLayer=window.dataLayer||[];
        window.gtag=function(){window.dataLayer.push(arguments);};
        window.gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
        window.gtag('js',new Date());
        window.gtag('config',id,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+routes[route],page_referrer:'',debug_mode:true});
        const script=document.createElement('script');script.async=true;script.referrerPolicy='no-referrer';script.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(id);
        script.onerror=()=>{loaded=false;active=false;lastPage=null;script.remove();};document.head.append(script);loaded=true;
    }else if(yes&&loaded){window.gtag('consent','update',{analytics_storage:'granted'});}
    else if(loaded){window.gtag('consent','update',{analytics_storage:'denied'});removeCookies();}
    lastPage=null;if(yes)page();if(panel)panel.hidden=true;
}
function controls(){
    panel=document.createElement('section');panel.id='wv-analytics-consent';panel.hidden=true;panel.setAttribute('aria-label',cookieText('Preferencias de cookies'));
    const title=document.createElement('strong');title.textContent=cookieText('Uso de cookies');
    const p=document.createElement('p');p.textContent=cookieText('Este sitio web utiliza cookies para mejorar tu experiencia de navegación.');
    const buttons=document.createElement('div');
    const deny=document.createElement('button');deny.type='button';deny.textContent=cookieText('Rechazar');deny.onclick=()=>consent(false);
    const accept=document.createElement('button');accept.id='wv-analytics-accept';accept.type='button';accept.textContent=cookieText('Aceptar');accept.onclick=()=>consent(true);
    buttons.append(deny,accept);panel.append(title,p,buttons);document.body.append(panel);
    settings=document.createElement('button');settings.id='wv-analytics-settings';settings.type='button';settings.textContent=cookieText('Preferencias de cookies');settings.onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden)deny.focus();};
    const footer=document.querySelector('.footer-zocalo');if(footer)footer.after(settings);else document.body.append(settings);
    const choice=readChoice();if(choice==='yes')consent(true);else if(choice==='no')consent(false);else panel.hidden=false;
}
async function start(){try{const r=await fetch('/api/analytics-config',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!r.ok)return;const d=await r.json();if(!/^G-[A-Z0-9]{6,20}$/.test(d.measurementId||''))return;id=d.measurementId;controls();}catch{}}
start();
})();
