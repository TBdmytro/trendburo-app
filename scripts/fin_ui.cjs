// Финансы (beta): обзор недели, листание, расходы, добавление через шторку, годы — скриншоты 390 px
const {chromium}=require('playwright');const fs=require('fs');const html=fs.readFileSync(process.argv[2],'utf8');const out=process.argv[3];
(async()=>{const br=await chromium.launch();const p=await br.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});const errs=[];p.on("pageerror",e=>errs.push(e.message));
let FIN={2026:{list:[{id:"a1",cat:"driver",a:120,d:"2026-11-27",note:"Киев"},{id:"a2",cat:"gift",a:85,d:"2026-11-26",note:"Юлия"},{id:"a3",cat:"pack",a:45.5,d:"2026-11-25"}],giftBudget:500}};
await p.route("**/*",async r=>{const u=r.request().url();
  if(u.startsWith("http://t.local/api/catalog"))return r.fulfill({contentType:"application/json",body:JSON.stringify({products:[],collections:[],content:{banners:[],rails:[],news:[],stories:[],site:{}}})});
  if(u.startsWith("http://t.local/api/me")){let b={};try{b=JSON.parse(r.request().postData()||"{}")}catch(e){}
    if(b.a==="st"){const d=b.d||{};let res={};
      if(b.op==="fin")res={years:FIN};
      if(b.op==="finAdd"){const y=+d.d.slice(0,4);(FIN[y]=FIN[y]||{list:[],giftBudget:0}).list.push({id:d.id||"n"+Date.now(),cat:d.cat,a:+d.a,d:d.d,note:d.note||""});res={ok:1}}
      if(b.op==="finDel"){const L=FIN[d.y].list,it=L.find(x=>x.id===d.id);FIN[d.y].list=L.filter(x=>x.id!==d.id);res={item:it}}
      if(b.op==="finSet"){FIN[d.y].giftBudget=d.giftBudget;res={ok:1}}
      return r.fulfill({contentType:"application/json",body:JSON.stringify(res)})}
    return r.fulfill({contentType:"application/json",body:JSON.stringify({staff:true,access:"ok",user:{id:1,name:"Дмитрий"},profile:{name:"Дмитрий"},orders:[]})})}
  if(u.startsWith("http://t.local/api/"))return r.fulfill({status:404,body:"{}"});
  if(u==="http://t.local/")return r.fulfill({contentType:"text/html",body:html});return r.continue()});
await p.addInitScript(()=>{localStorage.setItem("tb_signed","1");localStorage.setItem("tb_sp","1")});
await p.goto("http://t.local/");await p.waitForTimeout(2500);await p.evaluate(()=>document.querySelectorAll(".gate,#splash").forEach(x=>x.remove()));
await p.evaluate(async()=>{meCall=async b=>{const r=await fetch("/api/me",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b||{})});return r.json()}});
await p.evaluate(()=>{const O=(id,dt,t,c,st,x)=>({_id:id,number:id,status:st||"delivered",createdAt:dt,total:t,cost:c,items:[{brand:"Dior",title:"Bag",price:t}],...(x||{})});
  window.__all=[O("a","2026-11-19T10:00:00Z",2805,2550),O("b","2026-11-20T10:00:00Z",20200,19450),O("c","2026-11-21T10:00:00Z",7055,6741),O("d","2026-11-22T10:00:00Z",8945,8550),
    O("e","2026-11-24T10:00:00Z",2005,1800,"bought"),O("f","2026-11-25T10:00:00Z",6050,5500,"shipping"),O("g","2026-11-26T10:00:00Z",6425,5850,"shipping"),O("h","2026-11-28T10:00:00Z",6740,5943,"shipping"),O("i","2026-11-28T10:00:00Z",1027,860,"packed",{shipFee:72}),O("j","2026-11-29T10:00:00Z",4100,3950)];
  soFin(window.__all)});await p.waitForTimeout(700);
const shot=async n=>{await p.waitForTimeout(350);await p.screenshot({path:out+"/"+n+".png"})};
const res={};res.week=await p.evaluate(()=>[document.querySelector(".fn-nav b").textContent,document.querySelector(".fn-big b").textContent]);await shot("1_week");
await p.click("[data-fnprev]");res.prev=await p.evaluate(()=>[document.querySelector(".fn-nav b").textContent,document.querySelector(".fn-big b").textContent]);
await p.click('[data-fnseg="p4"]');res.p4=await p.evaluate(()=>[document.querySelector(".fn-nav b").textContent,document.querySelector(".fn-nav small").textContent,document.querySelector(".fn-big b").textContent]);await shot("2_p4");
await p.click('[data-fnseg="year"]');res.year=await p.evaluate(()=>[document.querySelector(".fn-nav b").textContent,document.querySelector(".fn-big b").textContent]);
await p.click('[data-fnseg="week"]');await p.click("[data-fnnext]");await p.click('[data-fntab="ex"]');await shot("3_exp");
res.ex=await p.evaluate(()=>[...document.querySelectorAll(".fn-ex")].map(x=>x.innerText.replace(/\n/g," ")));
await p.click("[data-fnadd]");for(const k of ["3","5",",","5"])await p.click(`[data-fnkey="${k}"]`);await p.click('[data-fncat="sweet"]');await p.fill("#fnNote","конфеты Юлии");await shot("4_sheet");
await p.click("[data-fnsave]");await p.waitForTimeout(500);res.after=await p.evaluate(()=>[...document.querySelectorAll(".fn-ex")].map(x=>x.innerText.replace(/\n/g," ")));
console.log(JSON.stringify(res));await p.click('[data-fndel]',{timeout:4000});await p.waitForTimeout(400);res.del=await p.evaluate(()=>[document.querySelectorAll(".fn-ex").length,!!document.querySelector(".fn-toast")]);await shot("5_undo");
await p.click("[data-fnundo]");await p.waitForTimeout(400);res.undo=await p.evaluate(()=>document.querySelectorAll(".fn-ex").length);
await p.click('[data-fntab="yr"]');await shot("6_years");res.years=await p.evaluate(()=>[...document.querySelectorAll(".fn-yr")].map(x=>x.innerText.replace(/\n/g," ")));
console.log(JSON.stringify({res,errs},null,1));await br.close()})();
