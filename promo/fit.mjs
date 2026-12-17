import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files']});
for(const [f,w,h] of [['brochure.html',794,1123],['status.html',1080,1920]]) for(let v=1;v<=5;v++){
 const p=await b.newPage(); await p.setViewport({width:w,height:h,deviceScaleFactor:1});
 await p.goto(`file:///root/alinea/promo/${f}?v=${v}`,{waitUntil:'networkidle0'}); await p.evaluate(()=>document.fonts.ready);
 const r=await p.evaluate(()=>{const e=document.querySelector('#page'),ft=e.querySelector('footer'),m=e.querySelector('main');const er=e.getBoundingClientRect(),fr=ft.getBoundingClientRect(),mr=m.getBoundingClientRect();return{pageH:Math.round(er.height),footerBottom:Math.round(fr.bottom-er.top),mainH:Math.round(mr.height),mainBottom:Math.round(mr.bottom-er.top),footerTop:Math.round(fr.top-er.top)}});
 console.log(f.split('.')[0],'v'+v,JSON.stringify(r)); await p.close();
}
await b.close();
