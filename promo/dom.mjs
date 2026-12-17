import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/bin/google-chrome',headless:'new',args:['--no-sandbox','--allow-file-access-from-files']});
const p=await b.newPage(); await p.setViewport({width:794,height:1123,deviceScaleFactor:1});
await p.goto('file:///root/alinea/promo/brochure.html?v=1',{waitUntil:'networkidle0'}); await p.evaluate(()=>document.fonts.ready);
console.log(await p.evaluate(()=>{const m=document.querySelector('main');const pr=document.querySelector('#page').getBoundingClientRect();return [...m.children].map(e=>({tag:e.tagName,cls:e.className.toString(),top:Math.round(e.getBoundingClientRect().top-pr.top),bottom:Math.round(e.getBoundingClientRect().bottom-pr.top),h:Math.round(e.getBoundingClientRect().height)}))}));
console.log(await p.evaluate(()=>({mainHTML:document.querySelector('main').innerHTML.slice(-500)})));
await b.close();
