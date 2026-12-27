const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url'),path=require('node:path');
(async()=>{
const b=await chromium.launch({channel:'msedge',headless:true});try{
 const p=await b.newPage({viewport:{width:1180,height:760},acceptDownloads:true});const errors=[];
 p.on('pageerror',e=>errors.push(String(e)));p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
 await p.goto(pathToFileURL(path.resolve(process.argv[2]||'studio.html')).href);
 assert.equal(await p.title(),'S98 Studio');
 assert.equal(await p.evaluate(()=>KEYS.length),96);
 assert.deepEqual(await p.evaluate(()=>keysStudio.snapshot()),{format:'S98-0104/v1',base:{},fn:{}});
 assert.equal(await p.evaluate(()=>studioUI.presets().length),0);
 assert.equal(await p.locator('.kt-key').count(),96);
 assert.equal(await p.locator('.ov-key').count(),96);
 assert.equal(await p.locator('.rgb-key').count(),96);
 for(const name of ['overview','rgb','remap','tester','gif','effects']){
  await p.click(`[data-page=${name}]`,{timeout:3000});assert(await p.locator('#'+name).isVisible());

 }
 await p.click('#send-effect');await p.waitForSelector('#toast:not([hidden])',{timeout:3000});assert.match(await p.innerText('#toast'),/EXE|Windows|Studio/i);
 await p.evaluate(()=>{
  window.calls=[];
  window.pywebview={api:{status:async()=>({usb:false,radio:true,always:true}),radio_charge:async()=>({charge:83,state:'ok'}),radio_effect:async()=>{calls.push('radio');return {state:'ok',charge:81,message:'OK'}},radio_apply:async(action)=>{calls.push(action);return {state:'cancel'}},apply:async()=>calls.push('usb')}};
  window.dispatchEvent(new Event('pywebviewready'));
 });
 await p.waitForSelector('#radio-charge:visible',{timeout:2000});
 await p.click('#radio-charge');await p.waitForFunction(()=>document.querySelector('#radio-charge').textContent.includes('83'));
 await p.click('#send-effect');await p.waitForFunction(()=>document.querySelector('#radio-charge').textContent.includes('81'));
 for(const send of [()=>sendRgb(rgbStudio.snapshot().map),()=>sendLayer('fn',{}),()=>sendGif([],'demo')])assert.equal(await p.evaluate(send),false);
 assert.deepEqual(await p.evaluate(()=>calls),['radio','rgb','keys','gif']);
 await p.evaluate(()=>{window.pywebview.api.status=async()=>({usb:true,radio:false,always:true})});
 await p.click('#send-effect');
 assert.deepEqual(await p.evaluate(()=>calls),['radio','rgb','keys','gif']);
 assert.match(await p.innerText('#toast'),/изменилось/);
 assert.deepEqual(errors,[]); console.log('Shell, offline guard, battery and radio routing and USB switch guard passed');
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});