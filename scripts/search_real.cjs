// Поиск на НАСТОЯЩЕМ каталоге (снимок probe=catdump): для каждого запроса — сколько нашлось, разбивка по категориям, первые 6
const {chromium}=require('playwright');const fs=require('fs');const html=fs.readFileSync(process.argv[2],'utf8');const cat=fs.readFileSync(process.argv[3],'utf8');
const Q=JSON.parse(fs.readFileSync(process.argv[4],'utf8'));
(async()=>{const br=await chromium.launch();const p=await br.newPage({viewport:{width:390,height:844}});const errs=[];p.on("pageerror",e=>errs.push(e.message));
await p.route("**/*",async r=>{const u=r.request().url();
  if(u.startsWith("http://t.local/api/catalog"))return r.fulfill({contentType:"application/json",body:cat});
  if(u.startsWith("http://t.local/api/me"))return r.fulfill({contentType:"application/json",body:JSON.stringify({access:"ok",user:{id:1,name:"T"},profile:{},orders:[]})});
  if(u.startsWith("http://t.local/api/"))return r.fulfill({status:404,body:"{}"});
  if(u==="http://t.local/")return r.fulfill({contentType:"text/html",body:html});return r.abort()});
await p.addInitScript(()=>{localStorage.setItem("tb_signed","1");localStorage.setItem("tb_sp","1")});
await p.goto("http://t.local/");await p.waitForFunction(()=>typeof P!=="undefined"&&P.length>1000,null,{timeout:60000});
const out=await p.evaluate(Q=>Q.map(q=>{runSearch(q);const ids=(SRCH&&SRCH.ids)||[],by={},M=new Map(P.map(x=>[x.id,x]));ids.forEach(id=>{const x=M.get(id);if(x){const k=x.cat+(x.sub?"/"+x.sub:"");by[k]=(by[k]||0)+1}});
  const top=ids.slice(0,6).map(id=>{const x=M.get(id);return x?`${x.brand} ${x.name} · ${x.price}€`:id});
  const br=[...document.querySelectorAll('#sres [data-act=brand] b')].map(b=>b.textContent);
  return {q,n:ids.length,brands:br,by:Object.entries(by).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>k+":"+v).join(" "),top}}),Q);
console.log(JSON.stringify({total:await p.evaluate(()=>P.length),out,errs:errs.slice(0,3)},null,1));await br.close()})();
