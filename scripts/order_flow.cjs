// Проход по форме «Новый заказ» (beta) как менеджер: скриншоты каждого шага — для разбора, что неудобно
const {chromium}=require('playwright');const fs=require('fs');const html=fs.readFileSync(process.argv[2],'utf8');const out=process.argv[3];
(async()=>{const br=await chromium.launch();const p=await br.newPage({viewport:{width:390,height:1000},deviceScaleFactor:2});const errs=[];p.on("pageerror",e=>errs.push(e.message));
const mk=(id,bk,brand,title,cat,ua,g,sizes)=>({id,bk,brand,title,cat,g:g||"w",price:{ua,eu:ua,dxb:ua},sizes:sizes||[]});
const prods=[mk("p1","dior","Dior","Saddle Bag Oblique","bags",4510),mk("p2","dior","Dior","Lady Dior Mini","bags",5900),mk("p3","dior","Dior","Book Tote Medium","bags",3900),mk("p4","lv","Louis Vuitton","Neverfull MM","bags",2310),mk("p5","lv","Louis Vuitton","LV Trainer Sneaker","shoes",1200,"m",["40","41","42","43","44"]),mk("p6","gg","Golden Goose","Women's Super-Star in white leather","shoes",585,"w",["35","36","37","38","39","40"]),mk("p7","hermes","Hermès","Picotin Lock 18","bags",2600),mk("p8","bv","Bottega Veneta","Andiamo Clutch","bags",3410)];
const cl=[{id:"customer.o1",name:"Ольга Петренко",insta:"olga.p",n:3,sum:12000,last:"2026-11-20",app:false,rc:[{name:"Ольга Петренко",phone:"+380671112233",city:"Київ",npType:"branch",npPoint:"40",dest:"ua",n:2,self:true}]},{id:"customer.o2",name:"@osmikk_24",insta:"osmikk_24",n:4,sum:9300,last:"2026-11-28",app:false,rc:[]},{id:"customer.o3",name:"Юлия",tgu:"u0001m",n:2,sum:20500,last:"2026-11-25",app:true,rc:[]}];
await p.route("**/*",async r=>{const u=r.request().url();
  if(u.startsWith("http://t.local/api/catalog"))return r.fulfill({contentType:"application/json",body:JSON.stringify({products:prods,collections:[],content:{banners:[],rails:[],news:[],stories:[],site:{}}})});
  if(u.startsWith("http://t.local/api/me")){let b={};try{b=JSON.parse(r.request().postData()||"{}")}catch(e){}
    if(b.a==="st")return r.fulfill({contentType:"application/json",body:JSON.stringify(b.op==="clients"?{clients:cl}:{})});
    return r.fulfill({contentType:"application/json",body:JSON.stringify({staff:true,access:"ok",user:{id:1,name:"Дмитрий"},profile:{name:"Дмитрий"},orders:[]})})}
  if(u.startsWith("http://t.local/api/"))return r.fulfill({status:404,body:"{}"});
  if(u==="http://t.local/")return r.fulfill({contentType:"text/html",body:html});return r.abort()});
await p.addInitScript(()=>{localStorage.setItem("tb_signed","1");localStorage.setItem("tb_sp","1")});
await p.goto("http://t.local/");await p.waitForFunction(()=>typeof P!=="undefined"&&P.length>3,null,{timeout:20000});await p.waitForTimeout(2500);await p.evaluate(()=>document.querySelectorAll(".gate,#splash").forEach(x=>x.remove()));
await p.evaluate(async()=>{meCall=async b=>{const r=await fetch("/api/me",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b||{})});return r.json()};try{await loadMe()}catch(e){}});
await p.evaluate(()=>{try{localStorage.removeItem(SN_DRAFT)}catch(e){}soNew(()=>{},true)});await p.waitForTimeout(900);
const shot=async n=>{await p.waitForTimeout(300);await p.screenshot({path:out+"/"+n+".png"})};
await shot("a_client");
await p.fill("#snQ","ольг");await shot("b_client_typed");
await p.evaluate(()=>document.querySelector("[data-cid]").click());await p.waitForTimeout(300);await shot("c_client_picked");
await p.evaluate(()=>document.querySelector("[data-nx]").click());await p.waitForTimeout(400);await shot("d_items");
const inp=await p.$(".sn input[type=search], .sn input:not([type=hidden])");const sel=await p.evaluate(()=>{const i=[...document.querySelectorAll(".sn input")].find(x=>x.offsetParent);return i?(i.id||i.className||i.placeholder):null});
await p.evaluate(()=>{const i=[...document.querySelectorAll(".sn input")].find(x=>x.offsetParent);if(i){i.focus()}});await p.keyboard.type("dior");await p.waitForTimeout(500);await shot("e_items_search");
await p.evaluate(()=>{const b=document.querySelector("[data-pid]");b&&b.click()});await p.waitForTimeout(400);await shot("f_item_open");
await p.evaluate(()=>{const b=document.querySelector("[data-pidadd]");b&&b.click()});await p.waitForTimeout(400);await shot("g_item_added");
await p.evaluate(()=>{const m=document.querySelector("[data-md=man]");m&&m.click()});await p.waitForTimeout(400);await shot("h_manual");
await p.evaluate(()=>{const m=document.querySelector("[data-md=cat]");m&&m.click()});
await p.evaluate(()=>document.querySelector("[data-nx]").click());await p.waitForTimeout(500);await shot("i_delivery");
await p.evaluate(()=>document.querySelector("[data-nx]").click());await p.waitForTimeout(500);await shot("j_total");
await p.screenshot({path:out+"/j_total_full.png",fullPage:true});
await p.evaluate(()=>closeSheet&&closeSheet());await p.waitForTimeout(500);
await p.evaluate(()=>{const l={_id:"lead.x1",number:1042,code:"7KQ4",cust:"customer.o1",status:"paid",createdAt:"2026-11-29T10:00:00Z",dest:"ua",total:4510,cost:4100,delivery:{name:"Ольга Петренко",phone:"+380671112233",city:"Київ",npType:"branch",npPoint:"40"},items:[{brand:"Dior",title:"Saddle Bag Oblique",price:4510,cost:4100},{brand:"Golden Goose",title:"Super-Star white",size:"38",price:585,cost:520}]};soOrder(l,()=>{},[l])});await p.waitForTimeout(800);
for(let i=0;i<4;i++){await p.screenshot({path:out+"/k_card_"+i+".png"});await p.evaluate(()=>{const sc=[...document.querySelectorAll(".sheet .scroll,.sheet .sh-b,.sheet [class*=scroll]")].find(x=>x.scrollHeight>x.clientHeight)||document.querySelector(".sheet");if(sc)sc.scrollTop+=700})}
console.log(JSON.stringify({sel,errs}));await br.close()})();
