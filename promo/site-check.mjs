import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
for(const [url,sel,out] of [['http://127.0.0.1:8899/index.html','.brand img','/tmp/site-header.png'],['http://127.0.0.1:8899/index.html','.footer-brand img','/tmp/site-footer.png'],['http://127.0.0.1:8899/legal/kebijakan-privasi.html','.legal-brand img','/tmp/legal-header.png']]){
 const p=await b.newPage(); await p.setViewport({width:1440,height:900,deviceScaleFactor:1});
 await p.goto(url,{waitUntil:'networkidle2',timeout:30000});
 const m=await p.evaluate(s=>{const i=document.querySelector(s); if(!i)return null; const r=i.getBoundingClientRect(); const h=document.querySelector('header'); return {w:+r.width.toFixed(1),h:+r.height.toFixed(1),x:+r.left.toFixed(1),y:+r.top.toFixed(1),headerH:h?+h.getBoundingClientRect().height.toFixed(0):null}},sel);
 console.log(url.split('/').pop(),m);
 await p.screenshot({path:out});
 await p.close();
}
await b.close();
