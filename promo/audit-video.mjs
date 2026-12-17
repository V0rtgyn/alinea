import puppeteer from 'puppeteer-core';
const ROOT='/root/alinea/promo';
const b=await puppeteer.launch({executablePath:'/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files','--font-render-hinting=none']});
for(let v=1;v<=5;v++){
  const p=await b.newPage(); await p.setViewport({width:1080,height:1920,deviceScaleFactor:1});
  await p.goto(`file://${ROOT}/video.html?v=${v}`,{waitUntil:'networkidle0'}); await p.evaluate(()=>window.__ready);
  for(const t of [2,8,12,18,22,28,31,35,39]){
    await p.evaluate(t=>window.renderFrame(t),t);
    const r=await p.evaluate(()=>{
      const st=document.querySelector('#stage').getBoundingClientRect();
      const bad=[]; const texts=[];
      document.querySelectorAll('.scene').forEach(s=>{
        if(+getComputedStyle(s).opacity<0.05) return;
        s.querySelectorAll('*').forEach(e=>{
          const rc=e.getBoundingClientRect(), cs=getComputedStyle(e);
          if(cs.display==='none'||cs.visibility==='hidden'||rc.width<1||rc.height<1) return;
          if(rc.left<-1||rc.right>1081||rc.top<-1||rc.bottom>1921) bad.push({tag:e.tagName,cls:(e.className||'').toString().slice(0,20),l:Math.round(rc.left),r:Math.round(rc.right),t:Math.round(rc.top),b:Math.round(rc.bottom)});
          if(e.children.length===0&&e.textContent.trim().length>1) texts.push({t:e.textContent.trim().slice(0,24),l:rc.left,r:rc.right,top:rc.top,b:rc.bottom,op:+getComputedStyle(e).opacity});
        });
      });
      const ov=[];
      for(let i=0;i<texts.length;i++)for(let j=i+1;j<texts.length;j++){const a=texts[i],c=texts[j];if(a.op<.1||c.op<.1)continue;const ox=Math.min(a.r,c.r)-Math.max(a.l,c.l),oy=Math.min(a.b,c.b)-Math.max(a.top,c.top);if(ox>6&&oy>6)ov.push([a.t,c.t,Math.round(ox),Math.round(oy)]);}
      return {bad:bad.slice(0,5),ov:ov.slice(0,5)};
    });
    if(r.bad.length||r.ov.length) console.log('v'+v,'t'+t,JSON.stringify(r));
  }
  await p.close();
}
await b.close();
