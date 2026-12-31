'use strict';
// Read-only, short-lived in-process cache. Never cache failures, writes or maintenance.
function createReadCache({ttl=15000,now=Date.now}={}){
 const values=new Map(),pending=new Map(),generation=new Map();
 const version=k=>generation.get(k)||0;
 function invalidate(k){generation.set(k,version(k)+1);values.delete(k);pending.delete(k);}
 function clear(){for(const k of new Set([...values.keys(),...pending.keys()]))invalidate(k);}
 async function get(k,load){
  const hit=values.get(k);if(hit&&hit.until>now())return hit.value;
  if(pending.has(k))return pending.get(k);
  const start=version(k);
  const work=Promise.resolve().then(load).then(value=>{if(version(k)===start)values.set(k,{value,until:now()+ttl});return value;});
  pending.set(k,work);
  try{return await work;}finally{if(pending.get(k)===work)pending.delete(k);}
 }
 return {get,invalidate,clear};
}
module.exports={createReadCache};
