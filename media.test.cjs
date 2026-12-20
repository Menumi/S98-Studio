const test=require('node:test'),assert=require('node:assert/strict');
test('export animation, read palette and timing',()=>{
 const {encodeGif,decodePatches}=require('./media.cjs');
 const fr=(r,ms)=>({rgb:Buffer.alloc(240*135*3,Buffer.from([r,0,20])).toString('base64'),ms});
 const bytes=encodeGif([fr(255,60), fr(0,100)]);
 const {width,height,patches}=decodePatches(bytes.slice().buffer);
 assert.deepEqual([width,height,patches.length],[240,135,2]);
 assert.deepEqual(patches.map(p=>p.delay),[60,100]);assert.equal(patches[0].patch[0],255);assert.equal(patches[1].patch[0],0);
});