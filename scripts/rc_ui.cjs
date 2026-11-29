// Новый заказ в beta: клиент уже есть → на шаге «Доставка» видны прошлые получатели, нажатие подставляет данные
const {chromium}=require('playwright');const fs=require('fs');const html=fs.readFileSync(process.argv[2],'utf8');const out=process.argv[3];
(async()=>{const br=await chromium.launch();const p=await br.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});const errs=[];p.on("pageerror",e=>errs.push(e.message));
const cl=[{id:"customer.o1",name:"Ольга Петренко",insta:"olga.p",n:3,sum:1200,last:"2026-11-20",app:false,dv:{name:"Ольга Петренко",phone:"+380671112233",city:"Київ",npType:"branch",npPoint:"12",address:""},
  rc:[{name:"Ольга Петренко",phone:"+380671112233",city:"Київ",npType:"branch",npPoint:"40",address:"",dest:"ua",n:2,self:true},{name:"Марія Коваль",phone:"+380501234567",city:"Львів",npType:"locker",npPoint:"5",address:"",dest:"ua",n:1,self:false},{name:"Olga Petrenko",phone:"+491701234567",city:"Düsseldorf",npType:"courier",address:"Königsallee 1, 40212",dest:"eu",n:1,self:true}]}];
await p.route("**/*",async r=>{const u=r.request().url();
  if(u.startsWith("http://t.local/api/catalog"))return r.fulfill({contentType:"application/json",body:JSON.stringify({products:[],collections:[],content:{banners:[],rails:[],news:[],stories:[],site:{}}})});
  if(u.startsWith("http://t.local/api/me")){let b={};try{b=JSON.parse(r.request().postData()||"{}")}catch(e){}
    if(b.a==="st")return r.fulfill({contentType:"application/json",body:JSON.stringify(b.op==="clients"?{clients:cl}:{})});
    return r.fulfill({contentType:"application/json",body:JSON.stringify({staff:true,access:"ok",user:{id:1,name:"Дмитрий"},profile:{name:"Дмитрий"},orders:[]})})}
  if(u.startsWith("http://t.local/api/"))return r.fulfill({status:404,body:"{}"});
  if(u==="http://t.local/")return r.fulfill({contentType:"text/html",body:html});return r.continue()});
await p.addInitScript(()=>{localStorage.setItem("tb_signed","1");localStorage.setItem("tb_sp","1")});
await p.goto("http://t.local/");await p.waitForTimeout(2500);await p.evaluate(()=>document.querySelectorAll(".gate,#splash").forEach(x=>x.remove()));
await p.evaluate(async()=>{meCall=async b=>{const r=await fetch("/api/me",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b||{})});return r.json()};try{await loadMe()}catch(e){}});
await p.evaluate(()=>{try{localStorage.removeItem(SN_DRAFT)}catch(e){}soNew(()=>{},true)});await p.waitForTimeout(800);
await p.fill("#snQ","olga");await p.waitForTimeout(300);await p.evaluate(()=>document.querySelector("[data-cid]").click());await p.waitForTimeout(200);
// шаг 2: вещь вручную через состояние — проще: вписать вещь в черновик нельзя, поэтому кликаем «Дальше» и добавляем вещь через форму, если есть
await p.evaluate(()=>document.querySelector("[data-nx]").click());await p.waitForTimeout(400);
const res={};await p.evaluate(()=>{const m=document.querySelector("[data-md=man]");m&&m.click()});await p.waitForTimeout(300);
await p.fill(".mB","Hermès");await p.fill(".mT","Kelly 25");const pr=await p.$(".mP");if(pr)await pr.fill("12000");
await p.evaluate(()=>document.querySelector("[data-madd]").click());await p.waitForTimeout(300);
await p.evaluate(()=>document.querySelector("[data-nx]").click());await p.waitForTimeout(400);
await p.screenshot({path:out+"/1_delivery_auto.png",fullPage:true});
res.auto=await p.evaluate(()=>["#dN","#dP","#dC","#dB"].map(s=>(document.querySelector(s)||{}).value));
res.chips=await p.evaluate(()=>[...document.querySelectorAll(".sn-rcp")].map(b=>b.innerText.replace(/\n/g," | ")));
await p.evaluate(()=>document.querySelector('[data-rp="1"]').click());await p.waitForTimeout(300);
res.other=await p.evaluate(()=>[document.querySelector('[data-rc].on').dataset.rc,...["#dN","#dP","#dC","#dB"].map(s=>(document.querySelector(s)||{}).value)]);
await p.screenshot({path:out+"/2_delivery_other.png",fullPage:true});
await p.evaluate(()=>document.querySelector('[data-rp="2"]').click());await p.waitForTimeout(300);
res.eu=await p.evaluate(()=>[document.querySelector('[data-ds].on')?.dataset.ds,...["#dN","#dC","#dA"].map(s=>(document.querySelector(s)||{}).value)]);
// карточка заказа без адреса: прошлые получатели + автоподстановка при выборе Європа
await p.evaluate(()=>closeSheet&&closeSheet());await p.waitForTimeout(400);
await p.evaluate(()=>{const o=(id,dt,dest,dv,x)=>({_id:id,number:id,cust:"customer.o1",status:"delivered",createdAt:dt,dest,delivery:dv,items:[{brand:"Dior",title:"Bag",price:1000}],...(x||{})});
  const all=[o("lead.1","2026-10-01","ua",{name:"Ольга Петренко",phone:"+380671112233",city:"Київ",npType:"branch",npPoint:"40"}),
    o("lead.2","2026-11-01","eu",{name:"Olga Petrenko",phone:"+491701234567",country:"Deutschland",city:"Düsseldorf",npType:"branch",npPoint:"3",carrier:"np"}),
    o("lead.3","2026-11-28","ua",null,{status:"work",noAddress:true})];
  soOrder(all[2],()=>{},all)});await p.waitForTimeout(700);
res.card_ua=await p.evaluate(()=>[...document.querySelectorAll('.so-dv [data-dk]')].map(x=>x.dataset.dk+"="+x.value).filter(x=>!/=$/.test(x)));
await p.evaluate(()=>document.querySelector('[data-odst="eu"]').click());await p.waitForTimeout(300);
res.card_eu=await p.evaluate(()=>[...document.querySelectorAll('.so-dv [data-dk],.so-dv [data-dn]')].map(x=>(x.dataset.dk||x.dataset.dn)+"="+x.value).filter(x=>!/=$/.test(x)).concat([document.querySelector(".so-car .on")?.innerText||"-"]));
await p.evaluate(()=>document.querySelector(".so-dv").scrollIntoView());await p.waitForTimeout(200);await p.screenshot({path:out+"/3_card_eu.png"});
console.log(JSON.stringify({res,errs},null,1));await br.close()})();
