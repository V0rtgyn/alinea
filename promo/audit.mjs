import puppeteer from 'puppeteer-core';
const ROOT='/root/alinea/promo';
const browser=await puppeteer.launch({executablePath:'/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files']});
for (const [file,w,h,sel] of [['brochure.html',794,1123,'#page'],['status.html',1080,1920,'#page']]) {
  for (let v=1;v<=5;v++){
    const page=await browser.newPage();
    await page.setViewport({width:w,height:h,deviceScaleFactor:1});
    await page.goto(`file://${ROOT}/${file}?v=${v}`,{waitUntil:'networkidle0'});
    await page.evaluate(()=>document.fonts.ready);
    const res=await page.evaluate((sel)=>{
      const p=document.querySelector(sel); const pr=p.getBoundingClientRect();
      const out=[]; const texts=[];
      p.querySelectorAll('*').forEach(e=>{
        const r=e.getBoundingClientRect(); const cs=getComputedStyle(e);
        if(cs.display==='none'||cs.visibility==='hidden'||r.width<1||r.height<1) return;
        if(r.right>pr.right-1||r.left<pr.left+1||r.bottom>pr.bottom-1) out.push({tag:e.tagName,cls:e.className.toString().slice(0,30),l:Math.round(r.left-pr.left),r:Math.round(r.right-pr.left),b:Math.round(r.bottom-pr.top)});
        if(e.children.length===0 && e.textContent.trim().length>1 && r.width>0){ texts.push({t:e.textContent.trim().slice(0,28),l:r.left,r:r.right,t0:r.top,b:r.bottom}); }
      });
      let overlaps=[];
      for(let i=0;i<texts.length;i++)for(let j=i+1;j<texts.length;j++){
        const a=texts[i],b=texts[j];
        const ox=Math.min(a.r,b.r)-Math.max(a.l,b.l), oy=Math.min(a.b,b.b)-Math.max(a.t0,b.t0);
        if(ox>4&&oy>4) overlaps.push([a.t,b.t,Math.round(ox),Math.round(oy)]);
      }
      return {out:out.slice(0,6),overlaps:overlaps.slice(0,6),pageW:pr.width,pageH:pr.height};
    },sel);
    console.log(file.replace('.html',''),'v'+v,JSON.stringify(res));
    await page.close();
  }
}
await browser.close();
