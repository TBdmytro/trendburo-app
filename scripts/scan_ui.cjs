// Новый заказ по скрину (beta): кнопка «Заполнить по скрину» → форма заполнена → «Итог»
const {chromium}=require('playwright');const fs=require('fs');const html=fs.readFileSync(process.argv[2],'utf8');const out=process.argv[3];
(async()=>{const br=await chromium.launch();const p=await br.newPage({viewport:{width:390,height:1000},deviceScaleFactor:2});const errs=[];p.on("pageerror",e=>errs.push(e.message));
const mk=(id,bk,brand,title,cat,ua,g,sizes)=>({id,bk,brand,title,cat,g:g||"w",price:{ua,eu:ua,dxb:ua},sizes:sizes||[]});
const prods=[mk("p1","dior","Dior","Saddle Bag Oblique","bags",4510),mk("p2","dior","Dior","Lady Dior Mini","bags",5900),mk("p3","dior","Dior","Book Tote Medium","bags",3900),mk("p4","lv","Louis Vuitton","Neverfull MM","bags",2310),mk("p5","lv","Louis Vuitton","LV Trainer Sneaker","shoes",1200,"m",["40","41","42","43","44"]),mk("p6","gg","Golden Goose","Women's Super-Star in white leather","shoes",585,"w",["35","36","37","38","39","40"]),mk("p7","hermes","Hermès","Picotin Lock 18","bags",2600),mk("p8","bv","Bottega Veneta","Andiamo Clutch","bags",3410)];
const cl=[{id:"customer.o1",name:"Ольга Петренко",insta:"olga.p",n:3,sum:12000,last:"2026-11-20",app:false,rc:[{name:"Ольга Петренко",phone:"+380671112233",city:"Київ",npType:"branch",npPoint:"40",dest:"ua",n:2,self:true}]},{id:"customer.o2",name:"@osmikk_24",insta:"osmikk_24",n:4,sum:9300,last:"2026-11-28",app:false,rc:[]},{id:"customer.o3",name:"Юлия",tgu:"u0001m",n:2,sum:20500,last:"2026-11-25",app:true,rc:[]}];
await p.route("**/*",async r=>{const u=r.request().url();
  if(u.startsWith("http://t.local/api/catalog"))return r.fulfill({contentType:"application/json",body:JSON.stringify({products:prods,collections:[],content:{banners:[],rails:[],news:[],stories:[],site:{}}})});
  if(u.startsWith("http://t.local/api/me")){let b={};try{b=JSON.parse(r.request().postData()||"{}")}catch(e){}
    if(b.a==="st"){if(b.op==="scan"){await new Promise(z=>setTimeout(z,600));return r.fulfill({contentType:"application/json",body:JSON.stringify({client:{name:"Ольга",instagram:"olga.p",telegram:"",phone:""},items:[{brand:"Dior",title:"Saddle Bag",color:"Black",size:"",qty:1,price:4510,cost:4100},{brand:"Golden Goose",title:"Super-Star",color:"White",size:"38",qty:1,price:585,cost:0}],delivery:{name:"Марія Коваль",phone:"+380501234567",city:"Львів",npType:"branch",npPoint:"5",address:""},dest:"ua",note:"подарок, к пятнице"})})}return r.fulfill({contentType:"application/json",body:JSON.stringify(b.op==="clients"?{clients:cl}:{})})}
    return r.fulfill({contentType:"application/json",body:JSON.stringify({staff:true,access:"ok",user:{id:1,name:"Дмитрий"},profile:{name:"Дмитрий"},orders:[]})})}
  if(u.startsWith("http://t.local/api/"))return r.fulfill({status:404,body:"{}"});
  if(u==="http://t.local/")return r.fulfill({contentType:"text/html",body:html});return r.abort()});
await p.addInitScript(()=>{localStorage.setItem("tb_signed","1");localStorage.setItem("tb_sp","1")});
await p.goto("http://t.local/");await p.waitForFunction(()=>typeof P!=="undefined"&&P.length>3,null,{timeout:20000});await p.waitForTimeout(2500);await p.evaluate(()=>document.querySelectorAll(".gate,#splash").forEach(x=>x.remove()));
await p.evaluate(async()=>{meCall=async b=>{const r=await fetch("/api/me",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b||{})});return r.json()};try{await loadMe()}catch(e){}});
await p.evaluate(()=>{try{localStorage.removeItem(SN_DRAFT)}catch(e){}soNew(()=>{},true)});await p.waitForTimeout(900);
const shot=async n=>{await p.waitForTimeout(300);await p.screenshot({path:out+"/"+n+".png"})};const sel=0;
await shot("s0_client");
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==","base64");
await p.setInputFiles("#snScan",[{name:"a.png",mimeType:"image/png",buffer:png}]);await p.waitForTimeout(150);await shot("s1_busy");
await p.waitForTimeout(1500);await shot("s2_total");
const st=await p.evaluate(()=>({h:document.querySelector(".sh-h h3").textContent,txt:document.querySelector(".sn").innerText.slice(0,500)}));console.log(JSON.stringify(st));
console.log(JSON.stringify({sel,errs}));await br.close()})();
