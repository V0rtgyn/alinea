import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files','--font-render-hinting=none']});
for(let v=1;v<=5;v++){
 const p=await b.newPage(); await p.setViewport({width:1080,height:1920,deviceScaleFactor:1});
 await p.goto(`file:///root/alinea/promo/video.html?v=${v}`,{waitUntil:'networkidle0'}); await p.evaluate(()=>window.__ready);
 for(const t of [10,19,28,36]){ await p.evaluate(t=>window.renderFrame(t),t); await p.screenshot({path:`/tmp/v${v}-${t}.png`}); }
 await p.close();
}
await b.close();
