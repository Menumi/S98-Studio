// Rasterize the original vector locally. No font or network dependency.
const {chromium}=require('playwright-core'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1024,height:1024}});
  const mark=fs.readFileSync('brand/S98.svg').toString('base64');
  await page.setContent(`<style>body{margin:0}img{display:block;width:1024px;height:1024px}</style><img src="data:image/svg+xml;base64,${mark}">`);
  await page.evaluate(()=>document.images[0].decode());
  await page.screenshot({path:'brand/S98.png',omitBackground:true});
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
