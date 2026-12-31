const {test}=require('node:test'),assert=require('node:assert/strict');
const {createReadCache}=require('./read-cache');
test('deduplicates concurrent reads and expires',async()=>{let time=0,n=0;const c=createReadCache({ttl:10,now:()=>time});const read=()=>++n;assert.deepEqual(await Promise.all([c.get('a',read),c.get('a',read)]),[1,1]);assert.equal(await c.get('a',read),1);time=11;assert.equal(await c.get('a',read),2);});
test('invalidating a pending read cannot repopulate cache',async()=>{const c=createReadCache();let finish;const old=c.get('a',()=>new Promise(r=>finish=r));await Promise.resolve();c.invalidate('a');assert.equal(await c.get('a',()=>2),2);finish(1);assert.equal(await old,1);assert.equal(await c.get('a',()=>3),2);c.clear();assert.equal(await c.get('a',()=>3),3);});
test('failure is not cached',async()=>{const c=createReadCache();await assert.rejects(c.get('a',()=>{throw Error('failed')}));assert.equal(await c.get('a',()=>1),1);});
