const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url'),path=require('node:path');
(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true});try{
 const p=await b.newPage({viewport:{width:1220,height:860}}), errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(pathToFileURL(path.resolve(process.argv[2]||'studio.html')).href);
 await p.click('[data-page=rgb]');
 const chips=p.locator('.rgb-gallery-item:visible');
 assert.equal(await chips.count(),12);
 const palettes=new Set();
 for(let i=0;i<12;i++){
  const chip=chips.nth(i);await chip.click();
  const {params,map}=await p.evaluate(()=>rgbStudio.snapshot());
  const colors=Object.values(map);assert.equal(colors.length,96);
  assert.equal(params.stops.length,2);
  const ends=params.stops.map(s=>s.color.toLowerCase());
  assert.equal(await chip.getAttribute('aria-pressed'),'true');
  for(const end of ends)assert(colors.filter(c=>c.toLowerCase()===end).length>=4,await chip.innerText()+': '+end);
  const rgb=ends.map(s=>s.slice(1).match(/../g).map(x=>parseInt(x,16)));
  assert(Math.hypot(...rgb[0].map((x,i)=>x-rgb[1][i]))>160);
  assert(new Set(colors).size>=6);
  palettes.add(ends.sort().join(':'));
 }
 assert.equal(palettes.size,12);
 await p.click('[data-gallery=classic]');assert.equal(await chips.count(),7);
 await p.selectOption('.rgb-preset',{label:'Синтвейв'});assert.equal(await chips.count(),12);
 assert.equal(await p.locator('.rgb-gallery-item[aria-pressed=true]').innerText(),'Синтвейв');
 const before=await p.evaluate(()=>rgbStudio.snapshot().map);
 await p.click('[data-gallery=classic]');await chips.first().click();
 await p.evaluate(()=>rgbStudio.undo());
 assert.deepEqual(await p.evaluate(()=>rgbStudio.snapshot().map),before);
 assert.equal(await p.locator('.rgb-preset option:checked').innerText(),'Синтвейв');
 assert.equal(await chips.count(),12);
 await p.evaluate(()=>rgbStudio.redo());assert.equal(await chips.count(),7);
 await p.evaluate(()=>rgbStudio.undo());
 if(process.env.S98_SHOT)await p.screenshot({path:process.env.S98_SHOT});
 await p.click('#save-preset');await p.fill('#preset-name','Мой дуэт');await p.click('#preset-ok');
 await p.click('[data-gallery=mine]');assert.equal(await chips.count(),1);await chips.first().click();
 assert.equal(await p.inputValue('.rgb-preset'),'user:Мой дуэт');
 await p.setViewportSize({width:860,height:640});await p.click('[data-gallery=duo]');
 assert.equal(await chips.count(),12);
 await p.evaluate(()=>document.documentElement.dataset.theme='light');
 if(process.env.S98_LIGHT)await p.screenshot({path:process.env.S98_LIGHT});
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 console.log('12 contrasting duos x 96 keys, classic 7, personal library and compact width OK');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
