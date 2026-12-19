/* Прогон «как сотрудник» (QA-агент, 13.12.2026): открывает index.html и beta.html на ширине iPhone (390),
   сервер подменён (meCall), проходит сценарии заказа и финансов, снимает экран на каждом шаге.
   Запуск: NODE_PATH=$(npm root -g) node scripts/qa/run.cjs [index.html|beta.html] → qa-out/<файл>/report.json + PNG.
   Каждая проверка: ok/fail + что видно. Ошибки страницы (pageerror) — всегда fail. */
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../.."), FILES = process.argv.slice(2).length ? process.argv.slice(2) : ["index.html", "beta.html"];

const MOCK = () => {
  window.SENT = [];
  window.meCall = async x => { const op = x.op, d = x.d || {}; SENT.push([op, JSON.parse(JSON.stringify(d))]);
    if (op === "clients") return { clients: [{ id: "c1", name: "Ольга Петренко", insta: "olga.p", phone: "+380671112233", n: 2, sum: 3000, last: "2026-12-01", dv: { name: "Ольга Петренко", city: "Київ", npPoint: "12", phone: "+380671112233" }, rc: [{ name: "Ольга Петренко", phone: "+380671112233", city: "Київ", npType: "branch", npPoint: "12", dest: "ua", self: true, n: 2 }] }] };
    if (op === "client") return { id: "cNew" };
    if (op === "order") return { id: "o1", link: "https://t.me/x?startapp=o_test" };
    if (op === "save") return { lead: { items: d.items } };
    if (op === "costs") return { costs: {}, bq: {} };
    if (op === "fin") return { years: {} };
    return {}; };
};

async function main() {
  const b = await chromium.launch(), all = {};
  for (const F of FILES) {
    const out = path.join(ROOT, "qa-out", F.replace(".html", "")); fs.mkdirSync(out, { recursive: true });
    const R = { file: F, at: new Date().toISOString(), checks: [], errors: [], shots: [] };
    const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: "Europe/Kyiv" }); // 18.12: команда в Киеве, время напоминаний — по Германии
    p.on("pageerror", e => R.errors.push(((R.cur ? "[" + R.cur + "] " : "") + (e.stack || e.message)).slice(0, 500)));
    await p.route("**/*", r => r.request().url().startsWith("file:") ? r.continue() : r.abort());
    const ok = (name, cond, info = "") => R.checks.push({ name, ok: !!cond, info: String(info).slice(0, 300) });
    const shot = async n => { const f = path.join(out, n + ".png"); await p.screenshot({ path: f }); R.shots.push(n + ".png"); };
    const vis = sel => p.evaluate(s => { const e = document.querySelector(s); if (!e) return "нет"; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width && r.height ? (top && (e === top || e.contains(top)) ? "ok" : "закрыта: " + (top ? top.className || top.tagName : "?")) : "нулевой размер"; }, sel);
    const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, " ").trim() : ""; }, sel);
    const fresh = async () => { await p.goto("file://" + path.join(ROOT, F)); await p.waitForTimeout(2500); await p.evaluate(() => { const a = [...document.querySelectorAll("a,button")].find(b => /Дивитися без входу/.test(b.textContent)); a && a.click(); }); await p.waitForTimeout(1000); await p.evaluate(() => { const s = document.getElementById("skel"); s && s.remove(); }); await p.evaluate(MOCK); await p.evaluate(() => { try { ME = Object.assign(ME || {}, { fin: true }); } catch (e) {} }); await p.evaluate(() => { try { localStorage.clear(); } catch (e) {} }); };
    // Экраны команды — по-русски: украинские слова в тексте и подсказках полей (allow — имена и места, которые видит клиент)
    const uaWords = (sel, allow = "") => p.evaluate(([s, al]) => { const e = [...document.querySelectorAll(s)].pop(); if (!e) return "нет экрана";
      const t = [e.innerText, ...[...e.querySelectorAll("[placeholder],[aria-label]")].map(x => (x.placeholder || "") + " " + (x.getAttribute("aria-label") || ""))].join("\n");
      return (t.match(/[а-яё'’ʼіїєґ]*[іїєґ][а-яё'’ʼіїєґ]*/gi) || []).filter(w => !al.split(" ").includes(w)).join(" "); }, [sel, allow]);
    const step = async (name, fn) => { R.cur = name; try { await fn(); } catch (e) { ok(name, false, "сценарий упал: " + e.message.split("\n")[0]); } };

    // 1. Новый заказ: новый клиент → вещь вручную ×4 → доставка → итог → создать
    await step("новый заказ", async () => {
      await fresh(); await p.evaluate(() => soNew(() => {}, true)); await p.waitForTimeout(500); await shot("1-клиент");
      ok("«Дальше» выключена без клиента", await p.evaluate(() => document.querySelector("[data-nx]").disabled));
      await p.fill("#snQ", "@new.client"); await p.waitForTimeout(200);
      ok("«Дальше» включилась после ника", !(await p.evaluate(() => document.querySelector("[data-nx]").disabled)));
      await p.click("[data-nx]"); await p.waitForTimeout(300); await p.click("[data-md=man]"); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelectorAll(".snm-x").forEach(d => d.open = true)); await p.fill(".mB", "Alo Yoga"); await p.fill(".mT", "Airlift legging"); await p.fill(".mS", "S"); await p.fill(".mP", "120");
      ok("кнопка «Добавить вещь» видна и не закрыта", (await vis("[data-madd]")) === "ok", await vis("[data-madd]"));
      await p.click("[data-madd]"); await p.waitForTimeout(300);
      for (let i = 0; i < 3; i++) { await p.click('[data-qp="0"]'); await p.waitForTimeout(80); }
      ok("количество «+» работает", /4 шт/.test(await txt(".sn-q b")), await txt(".sn-q b"));
      ok("сумма учитывает количество", /480/.test(await txt(".sn-money")), await txt(".sn-money"));
      await p.fill('[data-ic="0"]', "80"); await p.waitForTimeout(150);
      ok("заработок с количеством", /160/.test(await txt(".sn-money")), await txt(".sn-money")); await shot("2-вещи");
      ok("«Оплачено / Передоплата / Позже» видны до итога", (await vis("[data-py=paid]")) === "ok", await vis("[data-py=paid]"));
      await p.click("[data-nx]"); await p.waitForTimeout(300);
      await p.fill("#dN", "Нова Клієнтка"); await p.fill("#dP", "0671234567"); await p.fill("#dC", "Львів"); await p.fill("#dB", "5"); await shot("3-доставка");
      { const w = await uaWords(".sn"); ok("новый заказ: доставка по-русски", w === "", w); }
      await p.click("[data-nx]"); await p.waitForTimeout(300); await shot("4-итог");
      ok("итог: 4 вещи", /4 вещи/.test(await txt(".sn-top")), await txt(".sn-top"));
      ok("кнопка «Создать заказ» видна", (await vis("[data-mk]")) === "ok", await vis("[data-mk]"));
      await p.click("[data-mk]"); await p.waitForTimeout(500); await shot("5-создан");
      const S = await p.evaluate(() => SENT.filter(s => s[0] === "order").map(s => s[1]));
      ok("заказ ушёл на сервер", S.length === 1, JSON.stringify(S).slice(0, 200));
      ok("на сервер ушло qty=4", S[0] && S[0].items[0].qty === 4, S[0] && JSON.stringify(S[0].items[0]));
      ok("адрес ушёл", S[0] && S[0].delivery && S[0].delivery.city === "Львів");
    });

    // 1б. Фото вещи грузится, а вещь уже добавили: фото остаётся у своей вещи, не уходит следующей (17.12)
    await step("фото вещи", async () => {
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), file = { name: "a.png", mimeType: "image/png", buffer: png };
      await fresh(); await p.evaluate(() => { const _m = window.meCall; let n = 0; window.meCall = async x => { const r = await _m(x); if (x.op !== "img") return r; const k = ++n; await new Promise(f => setTimeout(f, 700)); return { url: "data:image/gif;base64,R0lGODlhAQABAAAAACw=#" + k }; }; soNew(() => {}, true); });
      await p.waitForTimeout(500); await p.fill("#snQ", "@new.client"); await p.waitForTimeout(200); await p.click("[data-nx]"); await p.waitForTimeout(300); await p.click("[data-md=man]"); await p.waitForTimeout(200);
      const it = async (b, t, ph) => { await p.evaluate(() => document.querySelectorAll(".snm-x").forEach(d => d.open = true)); await p.fill(".mB", b); await p.fill(".mT", t); await p.fill(".mP", "100"); if (ph) { await p.setInputFiles(".mF", file); await p.waitForTimeout(80); } await p.evaluate(() => document.querySelector("[data-madd]").click()); };
      const phs = () => p.evaluate(() => JSON.parse(localStorage.getItem("tb_sndraft")).items.map(i => i.brand + ":" + (String(i.photo || "").split("#")[1] || "—")).join());
      await it("Dior", "Book Tote", true); await p.waitForTimeout(1100); await it("Prada", "Cap", false); await p.waitForTimeout(300);
      ok("фото: добавили вещь до конца загрузки — фото у своей вещи, у следующей пусто", (await phs()) === "Dior:1,Prada:—", await phs()); await shot("2б-фото-вещи");
      await p.setInputFiles('[data-iph="1"]', file); await p.waitForTimeout(80); await p.evaluate(() => document.querySelector('[data-rm="0"]').click()); await p.waitForTimeout(1100);
      ok("фото: убрали другую вещь во время загрузки — фото не потерялось", (await phs()) === "Prada:2", await phs());
      await p.setInputFiles('[data-iph="0"]', file); await p.waitForTimeout(80); for (let i = 0; i < 2; i++) { await p.evaluate(() => document.querySelector("[data-nx]").click()); await p.waitForTimeout(60); }
      const sent = () => p.evaluate(() => SENT.filter(s => s[0] === "order").length); await p.evaluate(() => document.querySelector("[data-mk]").click()); await p.waitForTimeout(100);
      ok("фото: «Создать заказ» ждёт, пока фото загрузится", (await sent()) === 0 && /Фото ещё загружается/.test(await txt("#toast")), await txt("#toast"));
      await p.waitForTimeout(900); await p.evaluate(() => document.querySelector("[data-mk]").click()); await p.waitForTimeout(400);
      ok("фото: после загрузки заказ уходит с новым фото", await p.evaluate(() => { const o = SENT.filter(s => s[0] === "order"); return o.length === 1 && /#3$/.test(o[0][1].items[0].photo); }));
    });

    // 2. Существующий клиент: поиск → выбор → адрес подставился сам
    await step("старый клиент", async () => {
      await fresh(); await p.evaluate(() => soNew(() => {}, true)); await p.waitForTimeout(500);
      await p.fill("#snQ", "ольга"); await p.waitForTimeout(300);
      ok("клиент находится по имени", (await p.evaluate(() => document.querySelectorAll(".sn-cc").length)) > 0);
      await p.click(".sn-cc"); await p.waitForTimeout(200); await p.click("[data-nx]"); await p.waitForTimeout(300);
      await p.click("[data-md=man]"); await p.evaluate(() => document.querySelectorAll(".snm-x").forEach(d => d.open = true)); await p.fill(".mB", "Dior"); await p.fill(".mT", "Book Tote"); await p.fill(".mP", "3960"); await p.click("[data-madd]"); await p.waitForTimeout(200);
      await p.click("[data-nx]"); await p.waitForTimeout(300); await shot("6-доставка-старый");
      ok("адрес старого клиента подставился", (await p.evaluate(() => (document.querySelector("#dC") || {}).value)) === "Київ");
    });

    // 2б. Отдельные посылки: сбой на 3-й из 5 → повтор создаёт только остальные, предоплата не задваивается (16.12, п.43, 44)
    await step("отдельные посылки: сбой", async () => {
      await fresh();
      await p.evaluate(() => { const _m = window.meCall; window.DB = []; let n = 0; window.meCall = async x => { if (x.op !== "order") return _m(x); n++; if (n === 3) return { error: "Немає звʼязку з сервером", code: "net" };
          DB.push(JSON.parse(JSON.stringify(x.d))); return { lead: {}, link: "https://t.me/x?startapp=o_" + DB.length }; }; soNew(() => {}, true); });
      await p.waitForTimeout(500); await p.fill("#snQ", "ольга"); await p.waitForTimeout(300); await p.click(".sn-cc"); await p.waitForTimeout(200); await p.click("[data-nx]"); await p.waitForTimeout(300); await p.click("[data-md=man]");
      await p.evaluate(() => document.querySelectorAll(".snm-x").forEach(d => d.open = true)); for (let i = 1; i <= 5; i++) { await p.fill(".mB", "Dior"); await p.fill(".mT", "Item " + i); await p.fill(".mP", String(i * 100)); await p.click("[data-madd]"); await p.waitForTimeout(120); }
      await p.evaluate(() => document.querySelector("[data-py=prepay]").click()); await p.waitForTimeout(200); await p.fill("#snPp", "400");
      await p.evaluate(() => document.querySelector("[data-nx]").click()); await p.waitForTimeout(300); await p.evaluate(() => document.querySelector("[data-nx]").click()); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelector("#snSp").click()); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelector("[data-mk]").click()); await p.waitForTimeout(500); await shot("6б-посылки-сбой");
      ok("посылки: сбой — видно, сколько создано", /2 из 5/.test(await txt("#toast")), await txt("#toast"));
      await p.evaluate(() => document.querySelector(".sn-f [data-bk]").click()); await p.waitForTimeout(300);
      ok("посылки: после сбоя вещи не поменять, пока не досоздано", await p.evaluate(() => !!document.querySelector("[data-mk]")));
      await p.waitForTimeout(2400); await p.evaluate(() => document.querySelector("[data-mk]").click()); await p.waitForTimeout(600); await shot("6в-посылки-готово");
      const D = await p.evaluate(() => DB.map(d => [d.items[0].title, d.prepaid, d.group, d.part]));
      ok("посылки: повтор — 5 посылок, без дублей", D.length === 5 && new Set(D.map(d => d[0])).size === 5, JSON.stringify(D));
      ok("посылки: предоплата записана один раз", D.reduce((a, d) => a + d[1], 0) === 400, JSON.stringify(D));
      ok("посылки: одна группа, номера 1–5", new Set(D.map(d => d[2])).size === 1 && D.map(d => d[3]).join() === "1,2,3,4,5", JSON.stringify(D));
      ok("посылки: «5 отдельных заказов»", /5 отдельных заказов/.test(await txt(".sn-done")), await txt(".sn-done"));
    });

    // 3. Карточка заказа: +2 шт → сохранить
    await step("карточка заказа", async () => {
      await fresh();
      await p.evaluate(() => { const l = { _id: "l1", _type: "lead", status: "work", createdAt: "2026-12-10", total: 120, cust: "c1", dest: "ua", items: [{ brand: "Alo Yoga", title: "Legging", qty: 1, price: 120, cost: 80 }], delivery: { name: "Оля", phone: "+380671112233", city: "Київ", npType: "branch", npPoint: "3" }, name: "Оля" }; soOrder(l, () => {}, [l]); });
      await p.waitForTimeout(700); await shot("7-карточка");
      ok("карточка: дата «10 декабря»", /10 декабря/.test(await txt(".so-oh")), await txt(".so-oh"));
      for (const k of ["branch", "locker", "courier"]) { await p.evaluate(k => document.querySelector(`[data-dty="${k}"]`).click(), k); await p.waitForTimeout(80);
        const w = await uaWords(".so-f", "Франція Італія"); ok(`карточка: по-русски (${k})`, w === "", w); }
      await p.evaluate(() => document.querySelector('[data-dty="branch"]').click());
      await p.click('[data-qp="0"]'); await p.click('[data-qp="0"]'); await p.waitForTimeout(200);
      ok("карточка: «+» работает", /3 шт/.test(await txt(".sn-q b")));
      ok("кнопка «Сохранить» видна", (await vis("[data-sosave]")) === "ok", await vis("[data-sosave]"));
      await p.evaluate(() => document.querySelector("[data-sosave]").click()); await p.waitForTimeout(500);
      const S = await p.evaluate(() => SENT.filter(s => s[0] === "save").map(s => s[1].items));
      ok("сохранилось qty=3", S[0] && S[0][0].qty === 3, JSON.stringify(S).slice(0, 200));
    });

    // 3а. Посылки одного заказа: «2 вещи», «5 вещей», «21 вещь» (16.12, п.47)
    await step("посылки: склонение", async () => {
      await fresh();
      await p.evaluate(() => { const mk = (id, n) => ({ _id: id, _type: "lead", number: "TB-" + id, status: "work", createdAt: "2026-12-10", total: 100, cust: "c1", dest: "ua", group: "g", items: Array.from({ length: n }, (_, i) => ({ brand: "Alo", title: "Top " + i, qty: 1, price: 100 })), delivery: {} });
        const A = [mk("1", 21), mk("2", 2), mk("3", 5), mk("4", 21)]; soOrder(A[0], () => {}, A); });
      await p.waitForTimeout(600);
      const s = await txt(".so-split"); ok("посылки: 2 вещи / 5 вещей / 21 вещь", /· 2 вещи(?!\S)/.test(s) && /· 5 вещей/.test(s) && /· 21 вещь/.test(s), s);
      await p.evaluate(() => document.querySelector("[data-sosave]").click()); await p.waitForTimeout(400);
      ok("карточка: «в заказе 21 вещь»", /в заказе 21 вещь$/.test(await txt("#toast")), await txt("#toast"));
    });

    // 3б. Карточка: несохранённое количество не теряется при «Едет отдельно» (14.12); без правок — отделяется
    await step("отделить посылку", async () => {
      const open = () => p.evaluate(() => { const l = { _id: "l1", _type: "lead", status: "work", createdAt: "2026-12-10", total: 1320, cust: "c1", dest: "ua", items: [{ brand: "Alo Yoga", title: "Legging", size: "S", qty: 1, price: 120, cost: 80 }, { brand: "Prada", title: "Re-Nylon bag", qty: 1, price: 1200, cost: 1000 }], delivery: { name: "Оля", phone: "+380671112233", city: "Київ", npType: "branch", npPoint: "3" }, name: "Оля" }; soOrder(l, () => {}, [l]); });
      await fresh(); await open(); await p.waitForTimeout(600);
      await p.click('[data-qp="0"]'); await p.waitForTimeout(150);
      await p.evaluate(() => document.querySelector('[data-spl="1"]').click()); await p.waitForTimeout(200);
      const y = await p.$("[data-sply]"); if (y) { await p.evaluate(() => document.querySelector("[data-sply]").click()); await p.waitForTimeout(300); }
      ok("правка количества не теряется при отделении", (await p.evaluate(() => SENT.filter(s => s[0] === "split").length)) === 0);
      await fresh(); await open(); await p.waitForTimeout(600);
      await p.evaluate(() => document.querySelector('[data-spl="1"]').click()); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelector("[data-sply]").click()); await p.waitForTimeout(300);
      ok("без правок посылка отделяется", (await p.evaluate(() => SENT.filter(s => s[0] === "split").length)) === 1);
    });

    // 3в. «Едет отдельно» с городом: один запрос, после сбоя повтор говорит серверу, какую именно вещь (16.12, п.50: раньше отделялась ещё одна, чужая)
    await step("отделить с городом: сбой", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall; let n = 0; window.meCall = async x => { const r = await _m(x); return x.op === "split" && ++n === 1 ? { error: "Немає звʼязку з сервером", code: "net" } : x.op === "split" ? { id: "l2" } : r; };
        const l = { _id: "l1", _type: "lead", status: "work", createdAt: "2026-12-10", total: 1620, cust: "c1", dest: "ua", items: [{ brand: "Dior", title: "Bag", qty: 1, price: 120 }, { brand: "Prada", title: "Shoes", size: "38", qty: 1, price: 1200 }, { brand: "Gucci", title: "Belt", qty: 1, price: 300 }], delivery: { name: "Оля", city: "Київ" }, name: "Оля" }; soOrder(l, () => {}, [l]); });
      await p.waitForTimeout(600); await p.evaluate(() => document.querySelector('[data-spl="1"]').click()); await p.waitForTimeout(200); await p.fill("#soSpC", "Париж");
      await p.evaluate(() => document.querySelector("[data-sply]").click()); await p.waitForTimeout(300);
      ok("отделить: сбой — кнопка снова работает", await p.evaluate(() => { const b = document.querySelector("[data-sply]"); return !!b && !b.disabled; }));
      await p.evaluate(() => document.querySelector("[data-sply]").click()); await p.waitForTimeout(300);
      const D = await p.evaluate(() => SENT.filter(s => s[0] === "split" || s[0] === "save"));
      { const t = await txt("#toast"); ok("отделить: подсказка «· город: Париж» без «из Париж» (п.55)", /город: Париж/.test(t) && !/ из Париж/.test(t), t); }
      ok("отделить: город уходит вместе с вещью, отдельного сохранения нет", D.length === 2 && D.every(d => d[0] === "split" && d[1].origin === "Париж"), JSON.stringify(D));
      ok("отделить: сервер знает, какая это вещь и сколько их", D.every(d => d[1].n === 3 && d[1].want && d[1].want[0].title === "Shoes" && d[1].want[0].size === "38"), JSON.stringify(D));
    });

    // 3г. Карточка: список клиентов не загрузился (16.12, п.51) — нет вечного «Загружаем…» и пустой формы, которая стёрла бы контакты
    await step("клиент в карточке: сбой", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall; window.NET = false; window.meCall = async x => { const r = await _m(x); return x.op === "clients" && !NET ? { error: "Немає звʼязку з сервером", code: "net" } : r; };
        const l = { _id: "l1", _type: "lead", status: "work", createdAt: "2026-12-10", total: 120, cust: "c1", dest: "ua", items: [{ brand: "Dior", title: "Bag", qty: 1, price: 120 }], delivery: { name: "Оля", city: "Київ" }, name: "Оля" }; soOrder(l, () => {}, [l]); });
      await p.waitForTimeout(600); await p.evaluate(() => document.querySelector("[data-mgo]").click()); await p.waitForTimeout(300);
      ok("связать: после сбоя нет «Загружаем…»", !/Загружаем/.test(await txt(".so-mg")), await txt(".so-mg"));
      await p.evaluate(() => document.querySelector("[data-cled]").click()); await p.waitForTimeout(300);
      ok("изменить клиента: после сбоя пустая форма не открывается", !(await p.$(".ce-i")));
      await p.evaluate(() => { NET = true; document.querySelector("[data-cled]").click(); }); await p.waitForTimeout(300);
      await p.fill(".ce-n", "Ольга П."); await p.evaluate(() => document.querySelector("[data-cles]").click()); await p.waitForTimeout(300);
      const D = await p.evaluate(() => (SENT.find(s => s[0] === "clientEdit") || [])[1]);
      ok("изменить клиента: уходит только изменённое", D && D.name === "Ольга П." && D.insta === undefined && D.phone === undefined && D.username === undefined, JSON.stringify(D));
    });

    // 3д. Обычный заказ: ответ не дошёл → повтор с той же меткой, вещи до конца не поменять (16.12, п.49: раньше создавался второй заказ)
    await step("новый заказ: нет ответа", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall; let n = 0; window.meCall = async x => { const r = await _m(x); return x.op === "order" ? ++n === 1 ? { error: "Размер?", code: "400" } : n === 2 ? { error: "Немає звʼязку з сервером", code: "net" } : r : r; }; soNew(() => {}, true); });
      await p.waitForTimeout(500); await p.fill("#snQ", "ольга"); await p.waitForTimeout(300); await p.click(".sn-cc"); await p.waitForTimeout(200); await p.click("[data-nx]"); await p.waitForTimeout(300); await p.click("[data-md=man]");
      await p.evaluate(() => document.querySelectorAll(".snm-x").forEach(d => d.open = true)); await p.fill(".mB", "Dior"); await p.fill(".mT", "Bag"); await p.fill(".mP", "500"); await p.click("[data-madd]"); await p.waitForTimeout(150);
      const nx = async () => { await p.evaluate(() => document.querySelector("[data-nx]").click()); await p.waitForTimeout(300); }, mk = async () => { await p.evaluate(() => document.querySelector("[data-mk]").click()); await p.waitForTimeout(400); };
      await nx(); await nx(); await mk();
      await p.evaluate(() => document.querySelector(".sn-f [data-bk]").click()); await p.waitForTimeout(300);
      ok("заказ: сервер отказал — можно вернуться и исправить", !(await p.$("[data-mk]"))); await nx(); await mk();
      ok("заказ: нет ответа — сказано, что дублей не будет", /дублей не будет/.test(await txt("#toast")), await txt("#toast"));
      await p.evaluate(() => document.querySelector(".sn-f [data-bk]").click()); await p.waitForTimeout(300);
      ok("заказ: до повтора вещи не поменять", !!(await p.$("[data-mk]"))); await mk();
      const D = await p.evaluate(() => SENT.filter(s => s[0] === "order").map(s => s[1].rid));
      ok("заказ: повтор с той же меткой", D.length === 3 && !!D[1] && D[1] === D[2] && D[0] !== D[1], D.join());
      ok("заказ: после повтора — «Заказ создан»", /1 заказ/.test(await txt(".sn-done")), await txt(".sn-done"));
    });

    // 4-9. Заработок в минусе — «−500 €», а не «+-500 €»; нет расходов — «0 €», а не «−0 €» (17.12, п.60)
    await step("минус", async () => {
      await fresh(); await p.evaluate(() => { const at = new Date().toISOString(); window.LM = [{ _id: "m1", number: "TB-9", _type: "lead", status: "paid", createdAt: at, paidAt: at, cust: "c1", dest: "ua", cname: "Ольга", total: 500, cost: 1000, items: [{ brand: "Dior", title: "Bag", price: 500, cost: 1000 }], delivery: { city: "Київ" } }];
        ME = { staff: true, fin: true }; window.meCall = async x => x.op === "leads" ? { leads: LM } : x.op === "fin" ? { years: {} } : x.op === "fam" ? { list: [] } : x.op === "pult" ? { counts: {} } : {}; });
      const bad = [], seen = [], look = async n => { const t = await p.evaluate(() => document.body.innerText); if (/\+\s*[-−]\s*\d|[-−]\s*0 €/.test(t.replace(/\u00a0/g, " "))) bad.push(n); if (/−500 €/.test(t.replace(/\u00a0/g, " "))) seen.push(n); };
      await p.evaluate(() => openStaffOrders()); await p.waitForTimeout(700); await look("заказы"); await p.evaluate(() => popAll()); await p.waitForTimeout(400);
      await p.evaluate(() => soFin(LM)); await p.waitForTimeout(600); await look("финансы"); await shot("8-минус"); await p.evaluate(() => document.querySelector('[data-fntab="yr"]').click()); await p.waitForTimeout(200); await look("годы"); await p.evaluate(() => popAll()); await p.waitForTimeout(400);
      await p.evaluate(() => soReport(LM)); await p.waitForTimeout(500); await look("отчёт"); await p.evaluate(() => popAll()); await p.waitForTimeout(400);
      await p.evaluate(() => soClient(LM[0], LM, () => {})); await p.waitForTimeout(500); await look("клиент"); await p.evaluate(() => closeSheet(true));
      if (await p.evaluate(() => typeof ofOpen === "function")) { await p.evaluate(() => ofOpen()); await p.waitForTimeout(400); await look("офис"); for (const f of ["ofTable", "ofCharts"]) { await p.evaluate(f => window.eval(f + "()"), f); await p.waitForTimeout(400); await look(f); await p.evaluate(() => popAll()); await p.waitForTimeout(400); } }
      ok("минус: один знак на всех экранах, без «−0 €»", !bad.length, bad.join(", ")); ok("минус: «−500 €» видно в заказах, финансах, отчёте и у клиента", ["заказы", "финансы", "отчёт", "клиент"].every(x => seen.includes(x)), seen.join(", "));
    });

    // 5-0. «Клиент»: большие суммы и код заказа видны целиком (17.12, п.56, 58, 59)
    await step("клиент: ширина", async () => {
      await fresh(); for (const [t, c] of [[219999, 96944], [1250000, 90000]]) {
        await p.evaluate(([t, c]) => { closeSheet(true); const A = [0, 1].map(i => ({ _id: "w" + i, number: "TB-100" + i + "-7KQ2", _type: "lead", status: "paid", createdAt: "2026-12-1" + i, cust: "c" + i, dest: i ? "eu" : "ua", cname: i ? "Максиміліана" : "Ольга", total: i ? 19999 : t, cost: i ? 9000 : c, items: [{ brand: "Dior", title: "Lady Dior medium in patent cannage", price: t }], delivery: {} }));
          try { CFAM = [{ id: "f1", name: "Семья", keys: ["c0", "c1"] }]; } catch (e) {} soClient(A[1], A, () => {}); }, [t, c]);
        await p.waitForTimeout(500); if (t < 1e6) await shot("9-клиент-суммы");
        const bad = await p.evaluate(() => [...document.querySelectorAll(".cl-stats b,.cl-no b,.cl-sum b,.so-no b")].filter(e => { const g = document.createRange(); g.selectNodeContents(e); const w = g.getBoundingClientRect(), o = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 && e.clientWidth || w.right > o.right + 1 || w.height > 26; }).map(e => e.textContent).join(" | "));
        ok(`клиент: суммы и код заказа целиком, в одну строку (${t} €)`, bad === "" && (await p.evaluate(() => document.querySelectorAll(".cl-no b").length)) > 0, bad); }
    });

    // 5. Клиент-семья (beta): фильтр по человеку не ломает счётчик посылок (14.12: было «4 посылка»)
    await step("семья", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof famLoad === "function"))) return;
      await p.evaluate(() => { const _m = window.meCall; window.meCall = async x => x.op === "fam" ? { list: [{ id: "f1", name: "Семья Петренко", keys: ["c1", "c2"] }] } : _m(x);
        const mk = (id, cust, nm, n) => ({ _id: id, _type: "lead", status: "work", createdAt: "2026-12-1" + n, cust, dest: "ua", cname: nm, total: 100, items: [{ brand: "Alo", title: "Top", price: 100 }], delivery: { name: nm } });
        const A = [mk("a1", "c1", "Ольга Петренко", 1), mk("a2", "c1", "Ольга Петренко", 2), mk("a3", "c1", "Ольга Петренко", 3), mk("a4", "c1", "Ольга Петренко", 4), mk("a5", "c2", "Іван Петренко", 5)];
        soClient(A[0], A, () => {}); });
      await p.waitForTimeout(700); await shot("9-семья");
      ok("семья: 5 посылок", /5 посылок/.test(await txt(".cl-stats")), await txt(".cl-stats"));
      await p.evaluate(() => [...document.querySelectorAll("[data-fmw]")].find(b => /Іван/.test(b.textContent)).click()); await p.waitForTimeout(200);
      ok("семья: фильтр по человеку — счётчик не «5 посылка»", /5 посылок/.test(await txt(".cl-stats")), await txt(".cl-stats"));
      { const w = await uaWords(".cl", "Іван І"); ok("семья: экран по-русски", w === "", w); }
      await p.evaluate(() => { const A = ["c1", "c2", "c3"].map((c, i) => ({ _id: "z" + i, _type: "lead", status: "work", createdAt: "2026-12-1" + i, cust: c, dest: "ua", cname: "Мария " + i, total: 100, items: [{ brand: "Alo", title: "Top", price: 100 }], delivery: {} })); closeSheet(true); soClient(A[0], A, () => {}); document.querySelector("[data-fmadd]").click(); });
      await p.waitForTimeout(700); await p.evaluate(() => document.querySelector("[data-fmk]").click()); await p.waitForTimeout(150); await shot("9б-семья-добавить");
      { const w = await uaWords(".sheet"); ok("семья: выбор человека по-русски", w === "", w); }
      ok("семья: «Объединить · 3 человека»", /Объединить · 3 человека/.test(await txt("[data-fmgo]")), await txt("[data-fmgo]"));
    });

    // 5а. Поиск клиента по телефону: пробелы и код страны не мешают (17.12, п.57: «0671112233» не находил «+380 67 111 22 33» — заводили дубль)
    await step("поиск по телефону", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall; window.meCall = async x => x.op === "clients" ? { clients: [{ id: "c1", name: "Ольга Петренко", phone: "+380 67 111 22 33", n: 2, sum: 100, last: "2026-12-01" }, { id: "c2", name: "Мария", insta: "lena", phone: "+380501234567", n: 1, sum: 100, last: "2026-12-01" }] } : x.op === "fam" ? { list: [] } : _m(x); soNew(() => {}, true); });
      await p.waitForTimeout(500); const found = async (inp, sel, v) => { await p.fill(inp, v); await p.waitForTimeout(150); return p.evaluate(s => [...document.querySelectorAll(s)].map(x => /Ольга/.test(x.innerText) ? "О" : /Мария|lena/.test(x.innerText) ? "М" : "?").join(""), sel); };
      const r = []; for (const v of ["0671112233", "+380671112233", "067 111", "050 123", "0991112233"]) r.push(await found("#snQ", ".sn-cc", v));
      ok("новый заказ: телефон находит клиента в любом виде", r.join() === "О,О,О,М,", r.join()); await found("#snQ", ".sn-cc", "0671112233"); await shot("9а-телефон");
      await fresh(); await p.evaluate(() => { const _m = window.meCall; window.meCall = async x => x.op === "clients" ? { clients: [{ id: "c1", name: "Ольга", phone: "+380 67 111 22 33", n: 2 }] } : _m(x); PU_CL = null; puNew(() => {}); }); await p.waitForTimeout(400);
      ok("новая заявка: телефон находит клиента", (await found("[data-pqq]", "[data-pqcl]", "0671112233")) === "О");
      if (!(await p.evaluate(() => typeof famPick === "function"))) return;
      await fresh(); await p.evaluate(() => { const _m = window.meCall; window.meCall = async x => x.op === "clients" ? { clients: [{ id: "c2", name: "Мария", insta: "lena", phone: "+380501234567" }] } : x.op === "fam" ? { list: [] } : _m(x);
        const A = [["c0", "Анна", ""], ["c1", "Ольга", "+380 67 111 22 33"], ["c2", "Мария", ""]].map(([c, n, t], i) => ({ _id: "z" + i, _type: "lead", status: "work", createdAt: "2026-12-1" + i, cust: c, dest: "ua", cname: n, total: 100, items: [{ brand: "Alo", title: "Top", price: 100 }], delivery: { name: n, phone: t } })); soClient(A[0], A, () => {}); });
      await p.waitForTimeout(600); await p.evaluate(() => document.querySelector("[data-fmadd]").click()); await p.waitForTimeout(700);
      const f = []; for (const v of ["0671112233", "050 123", "@lena", "lena", "ольга"]) f.push(await found(".fm-q", ".fm-li", v));
      ok("семья: находит по телефону и нику Instagram", f.join() === "О,М,М,М,О", f.join());
    });

    // 5б. «Объединить в одну» из 3 посылок, сбой на второй: объединённая исчезает из списка, повтор — только с оставшейся (17.12, п.54)
    await step("объединить: сбой", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall; let n = 0; window.meCall = async x => { const r = await _m(x); return x.op === "fam" ? { list: [] } : x.op === "join" ? ++n === 2 ? { error: "Немає звʼязку з сервером", code: "net" } : { id: "a1", total: n === 1 ? 400 : 600 } : r; };
        const A = [1, 2, 3].map(i => ({ _id: "a" + i, _type: "lead", number: "TB-100" + i, status: "work", createdAt: "2026-12-1" + i, cust: "c1", dest: "ua", cname: "Ольга", total: 100 * i, items: [{ brand: ["Dior", "Prada", "Celine"][i - 1], title: "Top", price: 100 * i }], delivery: { name: "Ольга", city: "Київ" } })); window.REL = 0; soClient(A[0], A, () => { REL++; }); });
      await p.waitForTimeout(700); for (const i of [1, 2, 3]) await p.evaluate(i => document.querySelector(`[data-clk="a${i}"]`).click(), i);
      const go = async () => { await p.evaluate(() => { document.querySelector("[data-clm]").click(); document.querySelector("[data-clm]").click(); }); await p.waitForTimeout(900); };
      await go(); await shot("9в-объединить-сбой");
      ok("объединить: после сбоя видно, сколько готово", /Объединено 1 из 2/.test(await txt("#toast")), await txt("#toast"));
      ok("объединить: осталось 2 посылки, обе выбраны", (await p.$$(".sheet .cl-card")).length === 2 && (await p.$$(".sheet .cl-card.on")).length === 2 && /2 посылки/.test(await txt(".cl-stats")), await txt(".cl-stats"));
      ok("объединить: вещи и сумма на месте", /600/.test(await txt(".cl-stats")) && /Celine/.test(await p.evaluate(() => document.querySelector('[data-clo="a1"].cl-body').innerText)), await txt(".cl-stats"));
      await go(); const D = await p.evaluate(() => SENT.filter(s => s[0] === "join").map(s => s[1].id + ">" + s[1].into).join());
      ok("объединить: повтор не трогает уже объединённую", D === "a3>a1,a2>a1,a2>a1", D);
      ok("объединить: после повтора — «теперь одна», список обновлён", /теперь одна/.test(await txt("#toast")) && (await p.evaluate(() => REL)) === 2, await txt("#toast"));
    });

    // 5в. Водителю: нет связи — «не загрузился», а не «ничего не отправлено»; быстрые нажатия сроков не путают список (17.12, п.53)
    await step("водителю: сбой", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall; let n = 0; window.meCall = async x => { const r = await _m(x); if (x.op !== "driver") return r; if (++n === 1) return { error: "Немає звʼязку з сервером", code: "net" };
          if (n === 3) await new Promise(f => setTimeout(f, 600)); return { rows: x.d.days === 3 ? [] : [{ client: "Ольга", city: "Київ", place: "НП 12", items: "Dior Bag " + x.d.days, number: "1001" }] }; }; window.CP = []; window.copy = t => CP.push(t); soDriver(); });
      await p.waitForTimeout(500); await shot("9г-водителю-сбой");
      ok("водителю: сбой — «Список не загрузился»", /не загрузился/.test(await txt(".so-dl")) && !/ничего не отправлено/.test(await txt(".so-dl")), await txt(".so-dl"));
      await p.evaluate(() => document.querySelector("[data-dcp]").click()); ok("водителю: пустая таблица после сбоя не копируется", (await p.evaluate(() => CP.length)) === 0);
      await p.evaluate(() => document.querySelector("[data-dre]").click()); await p.waitForTimeout(300);
      ok("водителю: «Загрузить ещё раз» загружает", /Dior Bag 7/.test(await txt(".so-dl")), await txt(".so-dl"));
      await p.evaluate(() => { document.querySelector('[data-dd="14"]').click(); document.querySelector('[data-dd="3"]').click(); }); await p.waitForTimeout(900);
      ok("водителю: список — за выбранный срок", /ничего не отправлено/.test(await txt(".so-dl")), await txt(".so-dl"));
    });

    // 6. Подборка: «×» у вещи не стирает вписанные название и комментарий; в тексте клиенту — столько вещей, сколько он увидит (15.12)
    await step("подборка", async () => {
      await fresh();
      await p.evaluate(() => { const _m = window.meCall; window.meCall = async x => x.a === "sel" ? (SENT.push(["sel", JSON.parse(JSON.stringify(x))]), { id: "abcde12345", link: "https://t.me/x?startapp=sel_abcde12345" }) : _m(x);
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async t => { window.CLIP = t; } }, configurable: true });
        const add = i => P.push({ id: "qa.p" + i, bk: "dior", brand: "Dior", name: "Boots " + i, g: "w", cat: "shoes", price: 1000 + i, c: "#ccc", shape: "bag", imgs: [], sizes: [] });
        SEL.clear(); [1, 2, 3].forEach(i => { add(i); SEL.add("qa.p" + i); }); SEL.add("qa.gone"); selSheet(); });
      await p.waitForTimeout(500); await p.fill("#selTitle", "Чоботи для Марини"); await p.fill("#selNote", "Як ви просили"); await shot("10-подборка");
      await p.evaluate(() => document.querySelector("[data-selrm]").click()); await p.waitForTimeout(400);
      const v = await p.evaluate(() => [document.querySelector("#selTitle").value, document.querySelector("#selNote").value, document.querySelectorAll("[data-selrm]").length]);
      ok("подборка: «×» не стирает название и комментарий", v[0] === "Чоботи для Марини" && v[1] === "Як ви просили" && v[2] === 2, JSON.stringify(v));
      await p.evaluate(() => document.querySelector("[data-selgo]").click()); await p.waitForTimeout(500);
      const s = await p.evaluate(() => (SENT.find(x => x[0] === "sel") || [])[1]);
      ok("подборка: название и комментарий ушли на сервер", s && s.title === "Чоботи для Марини" && s.note === "Як ви просили", JSON.stringify(s).slice(0, 200));
      await p.evaluate(() => document.querySelector("[data-shcp]").click()); await p.waitForTimeout(200);
      const c = await p.evaluate(() => window.CLIP || "");
      ok("подборка: в тексте клиенту 2 позиции (без пропавшей)", /2 позиції/.test(c), c); await shot("11-подборка-готова");
    });

    // 4. Финансы: заказы и вещи
    await step("финансы", async () => {
      await fresh();
      await p.evaluate(() => { const d = new Date().toISOString(), mk = (id, items, g) => ({ _id: id, status: "paid", createdAt: d, paidAt: d, payStatus: "paid", total: items.reduce((a, i) => a + i.price * (i.qty || 1), 0), cost: items.reduce((a, i) => a + i.cost * (i.qty || 1), 0), items, ...(g ? { group: g } : {}), history: [{ status: "paid", at: d }] });
        soFin([mk("a", [{ brand: "Alo", price: 120, cost: 80, qty: 4 }]), mk("b", [{ brand: "Nike", price: 200, cost: 150, qty: 10 }]), mk("c", [{ brand: "LV", price: 1200, cost: 1090 }], "g1"), mk("d", [{ brand: "Prada", price: 900, cost: 800 }], "g1")]); });
      await p.waitForTimeout(800); await shot("8-финансы");
      ok("финансы: 3 заказа · 16 вещей", /3 заказа · 16 вещей/.test(await txt(".fn-big")), await txt(".fn-big"));
    });

    // 4а. Скидки: финансы и вещь в заказе — по-русски (16.12, п.7; пока только где есть скидки — beta)
    await step("скидки по-русски", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof snDiscHtml === "function"))) return;
      await p.evaluate(() => { const d = new Date().toISOString(); soFin([{ _id: "m1", status: "paid", createdAt: d, paidAt: d, total: 3600, items: [{ brand: "Dior", price: 3600, cost: 2800, bq: 4000, cd: 10, od: 30 }], history: [{ status: "paid", at: d }] }]); });
      await p.waitForTimeout(600); await shot("8в-скидки");
      ok("финансы: «Продано со скидкой 1 из 1»", /Продано со скидкой\s*1 из 1/.test(await txt(".fn-body")), await txt(".fn-body"));
      for (const t of await p.evaluate(() => [...new Set([...document.querySelectorAll("[data-fntab]")].map(x => x.dataset.fntab))])) {
        await p.evaluate(t => document.querySelector(`[data-fntab="${t}"]`).click(), t); await p.waitForTimeout(200); const w = await uaWords(".fn-body"); ok(`финансы: «${t}» по-русски`, w === "", w); }
      await p.evaluate(() => { const i = document.createElement("div"); i.className = "qa-dc"; document.body.append(i); });
      const w = []; for (const i of [{ brand: "Dior" }, { brand: "Dior", dopen: 1 }, { brand: "Hermès", dopen: 1 }, { brand: "Dior", bq: 1000, cd: 10, od: 20, price: 900, cost: 800 }]) { await p.evaluate(i => { document.querySelector(".qa-dc").innerHTML = snDiscHtml(i, 0); }, i); w.push(await uaWords(".qa-dc")); }
      ok("скидка у вещи: по-русски", w.join("") === "", w.join(" "));
    });

    // 4б. Финансы → Деньги (beta): долг после передоплаты — сумма и подпись верные (14.12: писало «остаток после передоплаты 1 000 €» = сумма передоплаты)
    await step("финансы: должны", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof soFin === "function" && /data-fntab="money"|\["money"/.test(soFin.toString())))) return;
      await p.evaluate(() => { const d = new Date(Date.now() - 5 * 864e5).toISOString();
        soFin([{ _id: "m1", status: "bought", createdAt: d, payLater: true, prepaid: 1000, total: 3960, name: "Марія", items: [{ brand: "Dior", price: 3960, cost: 3300 }], history: [{ status: "bought", at: d }] }]);
        document.querySelector('[data-fntab="money"]').click(); });
      await p.waitForTimeout(400); await shot("8б-деньги");
      ok("должны: 2 960 € после передоплаты 1 000 €", /2\s?960/.test(await txt(".fn-big")), await txt(".fn-big"));
      const r = await txt("[data-fnrem]");
      ok("должны: подпись «передоплата 1 000 €», не «остаток … 1 000»", /передоплата 1\s?000/.test(r) && !/остаток[^·]*1\s?000/.test(r), r);
    });

    // 4в. Расход: двойное нажатие и повтор после обрыва — одна запись (17.12: «Добавить» дважды записывало расход дважды)
    await step("расход без дублей", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall, D = new Map(); let n = 0; window.DB = D; window.meCall = async x => { const r = await _m(x); await new Promise(f => setTimeout(f, 120));
          if (x.op === "fin") return { years: { [new Date().getFullYear()]: { list: [...D.values()] } } };
          if (x.op === "finAdd") { if (!D.has(x.d.id)) D.set(x.d.id, { ...x.d }); return ++n === 2 ? { error: "Немає звʼязку з сервером", code: "net" } : { item: D.get(x.d.id) }; } return r; }; soFin([]); });
      await p.waitForTimeout(700); const add = k => p.evaluate(k => { document.querySelector("[data-fnadd]").click(); document.querySelector(`[data-fnkey="${k}"]`).click(); }, k), save = async n => { await p.evaluate(n => { for (let i = 0; i < n; i++) document.querySelector("[data-fnsave]").click(); }, n); await p.waitForTimeout(700); }, sums = () => p.evaluate(() => [...DB.values()].map(x => x.a).join());
      await add(5); await save(2); ok("расход: двойное нажатие — одна запись", (await sums()) === "5", await sums());
      await add(7); await save(1); ok("расход: нет ответа — сказано, что дубля не будет", /дубля не будет/.test(await txt("#toast")) && !!(await p.$("[data-fnsave]")), await txt("#toast")); await shot("8г-расход-сбой");
      await save(1); ok("расход: повтор не записывает второй раз", (await sums()) === "5,7" && !(await p.$("[data-fnsave]")), await sums());
      await add(7); await save(1); ok("расход: такой же новый расход записывается", (await sums()) === "5,7,7", await sums());
    });

    // 4в2. Расход: двойное «×» — одно удаление, «Вернуть» есть и возвращает; сбой возврата — можно ещё раз (17.12, п.62)
    await step("расход вернуть", async () => {
      await fresh(); await p.evaluate(() => { const y = new Date().getFullYear(), d = new Date().toISOString().slice(0, 10); window.DB = [{ id: "aaaaaa1", cat: "gift", a: 45, d, note: "Подарок клиентке на день рождения — коробка конфет, открытка и курьер в отель до 18:00", at: d }, { id: "aaaaaa2", cat: "pack", a: 12, d, note: "Пакеты", at: d }]; window.DEL = 0; window.BAD = 1;
        window.meCall = async x => { await new Promise(f => setTimeout(f, 120)); if (x.op === "fin") return { years: { [y]: { list: [...DB] } } };
          if (x.op === "finDel") { DEL++; const it = DB.find(e => e.id === x.d.id); DB = DB.filter(e => e.id !== x.d.id); return it ? { item: it } : { gone: true }; }
          if (x.op === "finAdd") { if (BAD-- > 0) return { error: "Немає звʼязку з сервером", code: "net" }; DB.push({ ...x.d }); return { item: x.d }; } return {}; }; soFin([]); });
      await p.waitForTimeout(700); await p.evaluate(() => [...document.querySelectorAll("[data-fntab]")].find(b => /Расход/.test(b.textContent)).click()); await p.waitForTimeout(250);
      await shot("8з-расход-комментарий"); // 18.12, п.61: длинный комментарий к расходу — целиком, переносом, а не «…»
      { const r = await p.evaluate(() => [...document.querySelectorAll(".fn-ex small")].map(e => [e.scrollHeight <= e.clientHeight + 1, e.getBoundingClientRect().right <= 391, e.innerText])); 
        ok("расход: длинный комментарий виден целиком", r.length === 2 && r.every(x => x[0] && x[1]) && r.some(x => /курьер в отель до 18:00/.test(x[2])), JSON.stringify(r)); }
      await p.evaluate(() => { const b = document.querySelector("[data-fndel]"); b.click(); b.click(); }); await p.waitForTimeout(700); await shot("8ж-расход-вернуть");
      ok("расход: двойное «×» — одно удаление и кнопка «Вернуть»", await p.evaluate(() => DEL === 1 && DB.length === 1 && document.querySelectorAll("[data-fnundo]").length === 1), await p.evaluate(() => DEL + " / " + DB.length));
      const undo = async () => { await p.evaluate(() => { const b = document.querySelector("[data-fnundo]"); b && b.click(); }); await p.waitForTimeout(500); };
      await undo(); ok("расход: возврат не прошёл — сказано и можно ещё раз", await p.evaluate(() => DB.length === 1 && !!document.querySelector("[data-fnundo]")), await txt(".fn-toast"));
      await undo(); ok("расход: «Вернуть» возвращает", await p.evaluate(() => DB.length === 2 && !document.querySelector("[data-fnundo]")), await txt(".fn-body"));
    });

    // 4г. Расходы не загрузились (нет связи): «Чистыми» без них не показываем, есть повтор (17.12: расходы молча пропадали, «Чистыми» было больше настоящего)
    await step("расходы: сбой загрузки", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall; window.NET = 0; window.meCall = async x => { const r = await _m(x); return x.op !== "fin" ? r : NET === 1 ? { years: { [new Date().getFullYear()]: { list: [{ id: "e1", cat: "gift", a: 100, d: new Date().toLocaleDateString("sv") }] } } } : NET === 2 ? { error: "Финансы закрыты", code: "403" } : { error: "Немає звʼязку з сервером", code: "net" }; };
        const t = new Date().toISOString(); window.OL = [{ _id: "o1", status: "paid", createdAt: t, paidAt: t, total: 2900, cost: 2400, items: [{ brand: "Dior", price: 2900, cost: 2400 }], history: [{ status: "paid", at: t }] }]; soFin(OL); });
      await p.waitForTimeout(700); await shot("8д-расходы-сбой"); const tot = () => txt(".fn-row.tot");
      ok("расходы: сбой — сказано, «Чистыми» не показано", /не загрузились/.test(await txt(".fn-body")) && /Чистыми —/.test(await tot()), await tot());
      await p.evaluate(() => { NET = 1; document.querySelector("[data-fnre]").click(); }); await p.waitForTimeout(400);
      ok("расходы: «ещё раз» загружает, «Чистыми» с расходами", /Чистыми 400 €/.test(await tot()) && !(await p.$("[data-fnre]")), await tot());
      await p.evaluate(() => { NET = 2; popAll(); soFin(OL); }); await p.waitForTimeout(600);
      ok("расходы: доступ закрыт — без повтора и без расходов", !(await p.$("[data-fnre]")) && !(await p.$("[data-fnadd]")) && /Чистыми 500 €/.test(await tot()), await tot());
    });

    // 7. Финансы закрыты для сотрудника без отметки владельца (15.12)
    await step("финансы: доступ", async () => {
      await fresh(); await p.evaluate(() => { ME = { staff: true }; });
      await p.evaluate(() => openStaffOrders()); await p.waitForTimeout(500);
      ok("без доступа: кнопки «Финансы» нет", (await vis("[data-sorep]")) !== "ok", await vis("[data-sorep]"));
      ok("без доступа: недельного заработка нет", (await vis(".so-wsum")) !== "ok", await vis(".so-wsum"));
      await p.evaluate(() => { try { soFin([]); soWeek([], 2026, 50); soReport([]); } catch (e) {} }); await p.waitForTimeout(300);
      ok("без доступа: экран финансов не открывается", !(await p.evaluate(() => !!document.querySelector(".fn-body"))));
    });
    // 7б. Пульт: заметка и вписанный ник не теряются в новой заявке; после «Подборка клиенту» кнопка не возвращает этап назад (15.12)
    await step("пульт: заявка", async () => {
      await fresh();
      await p.evaluate(() => { ME = { staff: true }; const _m = window.meCall, R = []; window.meCall = async x => { const d = x.d || {};
          if (x.a === "sel") return { id: "a", link: "https://t.me/x?startapp=sel_a" };
          if (x.op === "pult") return { reqs: R.map(r => ({ ...r })), counts: { reqs: R.length } };
          if (x.op === "reqNew") { SENT.push(["reqNew", JSON.parse(JSON.stringify(d))]); R.push({ _id: "req.1", code: "A1", stage: "new", createdAt: new Date().toISOString(), want: d.want, who: d.who || {}, note: d.note, by: "qa" }); return { req: R[0] }; }
          if (x.op === "reqSave") { SENT.push(["reqSave", JSON.parse(JSON.stringify(d))]); if (d.stage) R[0].stage = d.stage; return { req: R[0] }; }
          return _m(x); };
        Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} }, configurable: true });
        P.push({ id: "product.qa1", bk: "chanel", brand: "Chanel", name: "Chanel 22", g: "w", cat: "bags", price: 1800, c: "#ccc", shape: "bag", imgs: [], sizes: [] }); openPult(); });
      await p.waitForTimeout(500); await p.evaluate(() => document.querySelector("[data-puadd]").click()); await p.waitForTimeout(500);
      await p.fill("[data-pqq]", "@new.girl"); await p.fill("[data-pqb]", "Chanel"); await p.fill("[data-pqn]", "на 20.12");
      await p.evaluate(() => document.querySelector('[data-pqt="bag"]').click()); await p.waitForTimeout(150);
      await p.evaluate(() => document.querySelector("[data-pqsave]").click()); await p.waitForTimeout(600);
      const q = await p.evaluate(() => (SENT.find(s => s[0] === "reqNew") || [])[1]);
      ok("пульт: заметка не стирается от нажатия кнопок", q && q.note === "на 20.12", JSON.stringify(q));
      ok("пульт: вписанный ник уходит без «+ новый»", q && q.who && q.who.nick === "new.girl", JSON.stringify(q));
      await p.evaluate(() => document.querySelector("[data-pureq]").click()); await p.waitForTimeout(500);
      await p.evaluate(() => document.querySelector("[data-pusel]").click()); await p.waitForTimeout(500); await shot("12-заявка");
      // 18.12, п.67: дата в карточке заявки — по-русски («18 декабря», не «18 грудня»)
      { const kv = await txt(".pq-kv"), mon = new Date().toLocaleDateString("ru-RU", { month: "long", day: "numeric" }).replace(/^\d+\s*/, "");
        ok("пульт: «Создана» — месяц по-русски", new RegExp("Создана \\d+ " + mon).test(kv) && !/\d+ (січня|лютого|березня|квітня|травня|червня|липня|серпня|вересня|жовтня|листопада|грудня)/.test(kv), kv); }
      ok("пульт: после подборки следующий шаг — «Клиент купил»", /Клиент купил/.test(await txt("[data-punext]")), await txt("[data-punext]"));
      await p.evaluate(() => document.querySelector("[data-punext]").click()); await p.waitForTimeout(500);
      const g = await p.evaluate(() => SENT.filter(s => s[0] === "reqSave").map(s => s[1].stage).join(">"));
      ok("пульт: этап не идёт назад", g === "offered>order", g);
    });
    // 7б-1. «+ Заявка»: фото не загрузилось — загружаем ещё раз при сохранении, без фото молча не сохраняем (17.12, п.36)
    await step("заявка: фото не загрузилось", async () => {
      await fresh(); await p.evaluate(() => { const _m = window.meCall; let n = 0; window.meCall = async x => { const r = await _m(x); return x.op === "img" ? ++n <= 2 ? { error: "Немає звʼязку з сервером", code: "net" } : { url: "https://x/y.jpg" } : x.op === "reqParse" ? { guess: { brand: "Dior", type: "bag", sure: {} } } : r; }; puNew(() => {}); });
      await p.waitForTimeout(400); const img = await p.evaluate(() => { const c = document.createElement("canvas"); c.width = c.height = 60; return c.toDataURL("image/png").split(",")[1]; });
      const pick = () => p.setInputFiles("[data-pqf]:not([capture])", { name: "a.png", mimeType: "image/png", buffer: Buffer.from(img, "base64") }), save = async () => { await p.evaluate(() => document.querySelector("[data-pqsave]").click()); await p.waitForTimeout(400); };
      const sent = () => p.evaluate(() => SENT.filter(s => s[0] === "reqNew").map(s => s[1].img));
      await pick(); await p.waitForTimeout(600); await save(); await shot("12б-заявка-фото");
      ok("заявка: без фото молча не сохраняется", (await sent()).length === 0 && /Фото не загрузилось/.test(await txt("#toast")), await txt("#toast"));
      await save(); ok("заявка: повтор загружает фото и сохраняет с ним", (await sent()).join() === "https://x/y.jpg", (await sent()).join());
      await fresh(); await p.evaluate(() => { const _m = window.meCall; window.meCall = async x => { const r = await _m(x); if (x.op === "img" || x.op === "reqParse") await new Promise(f => setTimeout(f, 700)); return x.op === "img" ? { url: "https://x/old.jpg" } : x.op === "reqParse" ? { guess: { brand: "Dior", sure: {} } } : r; }; puNew(() => {}); });
      await p.waitForTimeout(400); await pick(); await p.waitForTimeout(300); await p.evaluate(() => document.querySelector("[data-pqx]").click()); await p.waitForTimeout(1200); await save();
      ok("заявка: убранное фото не возвращается", (await sent()).length === 1 && !(await sent())[0], JSON.stringify(await sent()));
    });
    // 7б-1а. «+ Заявка» → «Похоже в каталоге»: посмотрели вещь — вписанное не пропадает, «+ Заявка» возвращает его (18.12, п.39)
    await step("заявка: черновик", async () => {
      await fresh();
      await p.evaluate(() => { ME = { staff: true }; P.push({ id: "product.qa1", bk: "chanel", brand: "Chanel", name: "Chanel 22", g: "w", cat: "bags", price: 1800, c: "#ccc", shape: "bag", imgs: [], sizes: [] }); puNew(() => {}); });
      await p.waitForTimeout(400);
      await p.fill("[data-pqq]", "@draft.girl"); await p.fill("[data-pqb]", "Chanel"); await p.fill("[data-pqn]", "до пятницы");
      await p.evaluate(() => document.querySelector('[data-pqt="bag"]').click()); await p.waitForTimeout(150);
      await p.evaluate(() => document.querySelector("[data-pumi]").click()); await p.waitForTimeout(900);
      ok("заявка: вещь из «Похоже» открывается", !(await p.$("#pq")), await txt("#toast"));
      ok("заявка: подсказка, что вписанное не потеряно", /«\+\sЗаявка» вернёт/.test(await txt("#toast")), await txt("#toast"));
      await p.evaluate(() => puNew(() => {})); await p.waitForTimeout(400); await shot("12д-заявка-черновик");
      const v = await p.evaluate(() => ["[data-pqq]", "[data-pqb]", "[data-pqn]"].map(s => (document.querySelector(s) || {}).value));
      ok("заявка: «+ Заявка» вернула ник, бренд и заметку", v.join("|") === "@draft.girl|Chanel|до пятницы", v.join("|"));
      await p.evaluate(() => document.querySelector("[data-pqsave]").click()); await p.waitForTimeout(600);
      const q = await p.evaluate(() => (SENT.filter(s => s[0] === "reqNew").pop() || [])[1]);
      ok("заявка: из черновика уходит всё вписанное", q && q.note === "до пятницы" && q.want.brand === "Chanel" && q.want.type === "bag" && q.who && q.who.nick === "draft.girl", JSON.stringify(q));
      await p.evaluate(() => puNew(() => {})); await p.waitForTimeout(400);
      const e = await p.evaluate(() => ["[data-pqb]", "[data-pqn]"].map(s => (document.querySelector(s) || {}).value).join(""));
      ok("заявка: после сохранения следующая — пустая", e === "", e); await p.evaluate(() => closeSheet()); await p.waitForTimeout(300);
    });
    // 7б-1б. Экраны команды: ошибка связи — по-русски, а не «Немає звʼязку з сервером» (18.12, п.52)
    await step("команда: ошибки по-русски", async () => {
      await fresh();
      const m = await p.evaluate(async () => { ME = { staff: true }; const _m = window.meCall;
        window.meCall = async x => x.op === "clients" ? { error: "Немає звʼязку з сервером", code: "net" } : x.op === "pult" ? { error: "Помилка 502", code: "502" } : x.op === "order" ? { error: "Заказ не найден", code: "404" } : _m(x);
        const r = []; for (const op of ["clients", "pult", "order"]) try { await soCall(op); } catch (e) { r.push(e.message + "/" + e.code); } return r.join("|"); });
      ok("команда: «Нет связи», «Ошибка 502», русские ошибки сервера как есть", m === "Нет связи с сервером/net|Ошибка 502/502|Заказ не найден/404", m);
      await p.evaluate(() => { window.meCall = async x => x.op === "pult" ? { error: "Немає звʼязку з сервером", code: "net" } : {}; openPult(); }); await p.waitForTimeout(700);
      ok("пульт без связи: «Нет связи с сервером»", /Нет связи с сервером/.test(await txt(".pu-list")), await txt(".pu-list"));
    });
    // 7б-2. Пульт и «Вишлисты» в ширину экрана: длинное название заявки не растягивает экран (16.12, п.37, 33)
    await step("пульт: ширина", async () => {
      await fresh();
      await p.evaluate(() => { ME = { staff: true }; const _m = window.meCall, h = n => new Date(Date.now() - n * 36e5).toISOString();
        window.meCall = async x => x.op === "pult" ? { reqs: [1, 2, 3, 4, 5].map(i => ({ _id: "req." + i, code: "A" + i, stage: "new", createdAt: h(3), want: { brand: "Van Cleef & Arpels", model: "Vintage Alhambra bracelet, 5 motifs, 18K yellow gold, malachite", size: "17", budget: 5000 }, who: { nick: "olga.p" } })), counts: { reqs: 5, orders: 12, approve: 0, urgent: 5 } }
          : x.op === "wlQueue" ? { counts: { link: 1, wait: 0, check: 0 }, gifts: [{ id: "g1", st: "new", amount: 200, name: "Оля", client: "Анна", item: "Van Cleef & Arpels Vintage Alhambra bracelet", wlTitle: "День народження", contact: "@olya", at: h(1) }] } : _m(x);
        openPult(); });
      await p.waitForTimeout(700); await shot("12б-пульт");
      const over = () => p.evaluate(() => { const r = [...document.querySelectorAll(".pu")].pop(); return [...r.querySelectorAll("*")].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > 391; }).map(e => e.className || e.tagName).slice(0, 4).join(); });
      ok("пульт: всё в ширину 390 px", (await over()) === "", await over());
      ok("пульт: «5 заявок ждут»", /5 заявок ждут/.test(await txt(".pu-alert")), await txt(".pu-alert"));
      const ua = () => p.evaluate(() => ([...document.querySelectorAll(".pu")].pop().innerText.match(/[^\s]*[іїєґІЇЄҐ][^\s]*/g) || []).filter(w => w !== "народження").join(" "));
      ok("пульт: тексты по-русски", (await ua()) === "", await ua());
      await p.evaluate(() => document.querySelector("[data-puadd]").click()); await p.waitForTimeout(500);
      const uf = await p.evaluate(() => (document.querySelector(".pq").innerText.match(/[^\s]*[іїєґІЇЄҐ][^\s]*/g) || []).join(" ")); await shot("12г-новая-заявка");
      ok("пульт: «Новая заявка» по-русски", uf === "", uf);
      await p.evaluate(() => closeSheet()); await p.waitForTimeout(500);
      await p.evaluate(() => document.querySelector("[data-puwl]").click()); await p.waitForTimeout(700); await shot("12в-пульт-вишлисты");
      ok("пульт → вишлисты: всё в ширину 390 px", (await over()) === "", await over());
      ok("пульт → вишлисты: тексты по-русски", (await ua()) === "", await ua());
      { const t = await p.evaluate(() => [...document.querySelectorAll(".pu")].pop().innerText); // п.67: дата подарка — по-русски
        ok("пульт → вишлисты: дата по-русски", !/\d+ (січня|лютого|березня|квітня|травня|червня|липня|серпня|вересня|жовтня|листопада|грудня)/.test(t), (t.match(/\d+ [а-яіїєґ]+/g) || []).join(" ")); }
    });
    // 7в. Длинная подсказка целиком на экране — 390 и 360 px (16.12: была обрезана с двух сторон)
    await step("подсказка", async () => {
      await fresh();
      for (const w of [390, 360]) { await p.setViewportSize({ width: w, height: 844 });
        for (const t of ["Напишіть імʼя або Instagram — щоб менеджер знав, кому відповісти", "Один екземпляр — менеджер закріпить його за вами"]) {
          await p.evaluate(t => toast(t), t); await p.waitForTimeout(450);
          const r = await p.evaluate(() => { const e = document.getElementById("toast"), b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), e.scrollWidth <= e.clientWidth]; });
          ok(`подсказка целиком на экране ${w} px: «${t.slice(0, 16)}…»`, r[0] >= 8 && r[1] <= w - 8 && r[2], r.join()); } }
      await shot("13-подсказка"); await p.setViewportSize({ width: 390, height: 844 });
    });
    // п.14 (19.12): подвид не остаётся невидимым фильтром
    await step("каталог: подвид", async () => {
      await fresh();
      await p.evaluate(() => applyLive(["Wool Coat", "Cashmere Coat", "Silk Shirt", "Cotton Shirt"].map((n, i) => ({ id: "product.qasub" + i, bk: "qa-brand", brand: "QA Brand", title: n, g: "w", cat: "clothing", price: { ua: 900 + i, eu: 900 + i }, im: ["https://x/s" + i + ".jpg"], checkedAt: new Date().toISOString() })).concat([{ id: "product.qasubb", bk: "qa-brand", brand: "QA Brand", title: "Tote", g: "w", cat: "bags", price: { ua: 700, eu: 700 }, im: ["https://x/sb.jpg"], checkedAt: new Date().toISOString() }]), false));
      // п.14 (19.12): подвид не остаётся невидимым фильтром после «Одяг ×» и «Скинути»
      const sub = await p.evaluate(() => {
        clearFilters(); const all = baseSet().length; const by = {};
        P.forEach(x => { const k = subTypeOf(x); if (!k) return; (by[x.cat] = by[x.cat] || {})[k] = 1; });
        const c = Object.keys(by).find(c => Object.keys(by[c]).length > 1); if (!c) return null;
        const k = Object.keys(by[c])[0]; F.cats.add(c); F.subs[c] = new Set([k]); const only = baseSet().length;
        const chip = activeList().find(a => a[0] === CATS[c]); chip[1](); const afterChip = baseSet().length;
        F.cats.add(c); F.subs[c] = new Set([k]); F.cats.clear(); const afterClear = baseSet().length;
        F.cats.add(c); F.subs[c] = new Set([k]); filtersSheet(); document.querySelector('.sh-f [data-fs="reset"]').click(); const afterReset = baseSet().length, subsLeft = Object.keys(F.subs).length; closeSheet();
        clearFilters(); renderCatalog(); return { all, only, afterChip, afterClear, afterReset, subsLeft };
      });
      ok("каталог: есть категория с подвидами", !!sub);
      if (sub) {
        ok("каталог: подвид сужает выбор", sub.only < sub.all, JSON.stringify(sub));
        ok("каталог: убрали категорию «×» — подвид не фильтрует", sub.afterChip === sub.all, JSON.stringify(sub));
        ok("каталог: без категории подвид не фильтрует", sub.afterClear === sub.all, JSON.stringify(sub));
        ok("каталог: «Скинути» в фильтрах сбрасывает и подвид", sub.afterReset === sub.all && sub.subsLeft === 0, JSON.stringify(sub));
      }
    });
    // п.12 (19.12): поиск понимает украинское «від» и диапазон без «€»
    await step("поиск: від", async () => {
      await fresh();
      const r = await p.evaluate(() => [["сумка від 2000", 2000, 0], ["від 2000 до 5000", 2000, 5000], ["1000-2000", 1000, 2000], ["сумка от 3000", 3000, 0], ["кросівки 38", 0, 0]]
        .map(([q, mn, mx]) => { const f = smartParse(q); return [q, f.min, f.max, f.min === mn && f.max === mx]; }));
      r.forEach(([q, mn, mx, good]) => ok(`поиск: «${q}» → от ${mn} до ${mx}`, good, mn + "/" + mx));
      ok("поиск: «від» не считается словом поиска", await p.evaluate(() => QSTOP.test(ruQ("від"))));
      ok("поиск: «кросівки 38» — размер 38", await p.evaluate(() => smartParse("кросівки 38").size === "38"));
    });
    // п.13 (19.12): поиск понимает «шкіряна / шкіра», «шовкова / шовк», «лв», «бв»; в «без «…»» — слово так, как написал клиент
    await step("поиск: шкіра, шовк, лв", async () => {
      await fresh();
      const r = await p.evaluate(() => {
        const T = new Date().toISOString(), mk = (id, bk, brand, title, cat) => ({ id: "product.qa" + id, bk, brand, title, g: "w", cat, price: { ua: 900, eu: 900 }, im: ["https://x/" + id + ".jpg"], checkedAt: T });
        applyLive([mk("lt", "qa-brand", "QA Brand", "Leather Tote", "bags"), mk("ct", "qa-brand", "QA Brand", "Canvas Tote", "bags"), mk("ss", "qa-brand", "QA Brand", "Silk Scarf", "accessories"), mk("ws", "qa-brand", "QA Brand", "Wool Scarf", "accessories"), mk("lv", "lv", "Louis Vuitton", "Neverfull MM", "bags"), mk("bv", "bottegaveneta", "Bottega Veneta", "Andiamo", "bags")], false);
        const hit = q => P.filter(qMatcher(q).test).map(x => x.name).sort().join(",");
        return { sk: hit("шкіряна сумка"), sk2: hit("сумка з шкіри"), sh: hit("шовкова хустка"), sh2: hit("шовк"), lv: hit("лв"), lvb: hit("сумка лв"), bv: hit("бв"), dr: qMatcher("зірочка сумка").dropped.join() };
      });
      ok("поиск: «шкіряна сумка» — только кожаная", r.sk === "Leather Tote", r.sk);
      ok("поиск: «сумка з шкіри» — только кожаная", r.sk2 === "Leather Tote", r.sk2);
      ok("поиск: «шовкова хустка» — шёлковый платок", r.sh === "Silk Scarf", r.sh);
      ok("поиск: «шовк» — шёлковое", r.sh2 === "Silk Scarf", r.sh2);
      ok("поиск: «лв» — Louis Vuitton", r.lv === "Neverfull MM" && r.lvb === "Neverfull MM", r.lv + "/" + r.lvb);
      ok("поиск: «бв» — Bottega Veneta", r.bv === "Andiamo", r.bv);
      ok("поиск: «без «…»» — слово как у клиента", r.dr === "зірочка", r.dr);
    });
    // п.24 (19.12): окно «Розмір» — размер «розпродано онлайн» по центру кнопки, как остальные
    await step("размер: по центру", async () => {
      await fresh();
      await p.evaluate(() => { const T = new Date().toISOString(); applyLive([{ id: "product.qasz", bk: "qa-brand", brand: "QA Brand", title: "Leather Loafer", g: "w", cat: "shoes", price: { ua: 790, eu: 790 }, im: ["https://x/s.jpg"], checkedAt: T, sizes: [{ size: "37", status: "online" }, { size: "38", status: "ask" }] }], false); openProduct("product.qasz"); });
      await p.waitForTimeout(900);
      await p.evaluate(() => { const s = document.querySelector("[data-szopen]"); s ? s.click() : [...document.querySelectorAll("[data-order]")].pop().click(); });
      await p.waitForTimeout(900);
      const r = await p.evaluate(() => [...document.querySelectorAll(".szg button")].slice(0, 2).map(b => { const g = document.createRange(); g.selectNodeContents(b); const t = g.getBoundingClientRect(), o = b.getBoundingClientRect(); return b.className + ":" + Math.round((t.top + t.bottom) / 2 - (o.top + o.bottom) / 2); }));
      ok("размер: «розпродано онлайн» по центру кнопки", r.length === 2 && r[1].startsWith("so:") && r.every(x => Math.abs(+x.split(":")[1]) <= 2), r.join());
    });
    // п.19, 25 (19.12): карточка товара → корзина → убрали «×» → назад: кнопка снова «У кошик», вещь добавляется
    await step("кошик: убрали вещь", async () => {
      await fresh();
      await p.evaluate(() => { cart.length = 0; store.set("tb_cart", cart); updateCounts();
        applyLive([{ id: "product.qacart", bk: "qa-brand", brand: "QA Brand", title: "Cart Tote", g: "w", cat: "bags", price: { ua: 690, eu: 690 }, im: ["https://x/c.jpg"], checkedAt: new Date().toISOString() }], false);
        openProduct("product.qacart"); });
      await p.waitForTimeout(800);
      const lbl = () => p.evaluate(() => { const b = [...document.querySelectorAll("[data-order]")].pop(); return b ? b.textContent.replace(/\s+/g, " ").trim() : "нет кнопки"; });
      const clk = () => p.evaluate(() => [...document.querySelectorAll("[data-order]")].pop().click());
      await clk(); await p.waitForTimeout(1700);
      const a1 = await lbl(), n1 = await p.evaluate(() => cart.length);
      ok("кошик: вещь добавлена, кнопка «Оформити»", n1 === 1 && /Оформити/.test(a1), n1 + " | " + a1);
      // убрали вещь из корзины (как «×» в корзине)
      await p.evaluate(() => { cart.length = 0; store.set("tb_cart", cart); updateCounts(); }); await p.waitForTimeout(500);
      const a2 = await lbl();
      ok("кошик: после «×» кнопка снова «У кошик»", /У кошик/.test(a2) && !/Оформити/.test(a2), a2);
      await shot("13б-кошик-после-удаления");
      await clk(); await p.waitForTimeout(400);
      const n2 = await p.evaluate(() => cart.length), cartOpen = await p.evaluate(() => /Кошик/.test([...document.querySelectorAll(".sheet,.sh")].map(e => e.innerText).join(" ")));
      ok("кошик: вещь снова добавляется, пустая корзина не открывается", n2 === 1, n2 + " | корзина открыта: " + cartOpen);
      // п.25: вещь уже в корзине, нажали ещё раз в новой карточке — без «✓ Додано», сразу «Оформити»
      await p.evaluate(() => { popAll && popAll(); openProduct("product.qacart"); }); await p.waitForTimeout(800);
      await clk(); await p.waitForTimeout(300);
      const a3 = await lbl(), n3 = await p.evaluate(() => cart.length);
      ok("кошик: вещь уже в корзине — «Оформити», без «✓ Додано», без второй", n3 === 1 && /Оформити/.test(a3) && !/Додано/.test(a3), n3 + " | " + a3);
      await p.evaluate(() => { cart.length = 0; store.set("tb_cart", cart); updateCounts(); popAll && popAll(); });
    });
    // 7б. Фильтр по размеру в наличии на странице бренда (16.12; пока только где он есть — beta)
    await step("размер в наличии", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof szCounts === "function"))) return;
      await p.evaluate(() => { const L = ["Super-Star", "Ball Star", "Hi Star"].map((n, i) => ({ id: "product.qa" + i, bk: "qa-brand", brand: "QA Brand", title: n, g: "w", cat: "shoes", price: { ua: 500 + i, eu: 500 + i }, im: ["https://x/" + i + ".jpg"], checkedAt: new Date().toISOString(),
        sizes: ["38", "39", "40"].map(z => ({ size: z, status: i === 1 && z === "39" ? "ask" : "online" })) })); applyLive(L, false); openBrand("qa-brand"); });
      await p.waitForTimeout(600);
      const c39 = await p.evaluate(() => { const b = document.querySelector('#bszf [data-bsz="39"]'); return b ? b.textContent.trim() : ""; });
      ok("размер: кнопка «39» без цифр-счётчиков", c39 === "39", c39);
      await p.evaluate(() => document.querySelector('#bszf [data-bsz="39"]').click()); await p.waitForTimeout(400);
      const cnt = await p.evaluate(() => document.querySelector("#bcount").textContent);
      ok("размер: выбран 39 → 2 товара и подпись «розмір 39 в наявності»", /^2 товари · розмір 39/.test(cnt), cnt);
      const tags = await p.evaluate(() => [...document.querySelectorAll("#bgrid .pc .szt")].map(t => t.textContent));
      ok("размер: на каждой карточке окошко «39»", tags.length === 2 && tags.every(t => t === "39"), tags.join(","));
      await p.evaluate(() => popAll());
      // каталог (17.12): категория → строка размеров → свой размер → только эти вещи
      await p.evaluate(() => { tab("catalog"); clearFilters(); F.cats.add("shoes"); F.brands.add("qa-brand"); showItems("Взуття"); renderCatalog(); });
      await p.waitForTimeout(400);
      ok("каталог: в категории есть строка размеров", await p.evaluate(() => !document.querySelector("#catSz").hidden && document.querySelectorAll('#catSz [data-act="csz"]').length === 3), await txt("#catSz"));
      await p.evaluate(() => document.querySelector('#catSz [data-z="39"]').click()); await p.waitForTimeout(400);
      const cc = await txt("#count"), ct = await p.evaluate(() => [...document.querySelectorAll("#grid .pc .szt")].map(t => t.textContent));
      ok("каталог: выбрал 39 → 2 вещи с окошком «39»", /^2 товари · розмір 39/.test(cc) && ct.length === 2 && ct.every(t => t === "39"), cc + " | " + ct.join(","));
      await shot("11б-каталог-размер"); await p.evaluate(() => { clearFilters(); renderCatalog(); });
    });
    // 8. Вишлисты целиком: клиент, гость (100 / 200 / целиком), менеджер, статусы и кнопки
    // 9. Офис (17.12): отдельный раздел команды — главная, таблицы, диаграммы, клиенты; деньги только с ME.fin
    await step("офис", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof ofOpen === "function"))) return;
      await p.evaluate(() => { ME = { staff: true, fin: true }; const d = n => new Date(Date.now() - n * 864e5).toISOString();
        const L = [{ _id: "a", status: "paid", createdAt: d(0), paidAt: d(0), cname: "Ольга", total: 3600, cost: 2900, items: [{ brand: "Dior", title: "Lady Dior", price: 3600, icon: "bag" }], dest: "ua", delivery: { city: "Київ" } },
          { _id: "b", status: "bought", createdAt: d(1), cname: "Марія", payLater: true, prepaid: 100, total: 585, cost: 430, items: [{ brand: "Golden Goose", title: "Super-Star", size: "39", price: 585 }], dest: "ua", delivery: { city: "Львів" } },
          { _id: "c", status: "cancelled", createdAt: d(2), cname: "Тест", total: 100, items: [{ brand: "X", price: 100 }] }];
        window.meCall = async x => x.op === "leads" ? { leads: L } : x.op === "pult" ? { counts: { reqs: 2, urgent: 1 } } : {}; ofOpen(); });
      await p.waitForTimeout(700); await shot("12-офис");
      ok("офис: открыт свой раздел, клиентская панель спрятана", await p.evaluate(() => document.querySelector("#t-office").classList.contains("on") && document.getElementById("app").classList.contains("in-office")));
      ok("офис: карточка месяца — заработали 855 €, выполнено, средний чек", /855/.test(await txt(".of-mon")) && /средний чек/.test(await txt(".of-mon")), await txt(".of-mon"));
      ok("офис: «Сводка», «Новый заказ», 3 плитки и «Требует внимания»", await p.evaluate(() => /Сводка/.test(document.querySelector("#ofHome h1").textContent) && !!document.querySelector("[data-ofnew]") && document.querySelectorAll(".of-t").length === 3 && !!document.querySelector(".of-att")), await txt("#ofHome"));
      ok("офис: панель внизу — Сводка, Заказы, Пульт, Финансы, Бухучёт", await p.evaluate(() => [...document.querySelectorAll("#fTabbar button")].map(b => b.textContent.trim()).join() === "Сводка,Заказы,Пульт,Финансы,Бухучёт" && getComputedStyle(document.querySelector("#fTabbar")).display !== "none"));
      ok("офис: нам должны 485 € (585 − передоплата 100)", /485/.test(await txt(".of-kpi")), await txt(".of-kpi"));
      ok("офис: нет «Ми на зв'язку» внутри", await p.evaluate(() => !document.querySelector("#t-office footer.cft")));
      ok("офис: подсказка про уведомления (не со значка) и инструкция", await p.evaluate(() => { const b = document.querySelector("[data-ofhow]"); if (!b) return false; b.click(); const ok = /На экран Домой/.test(document.querySelector(".sheet").innerText); closeSheet(true); return ok; }));
      await p.evaluate(() => { const m = window.meCall; window.meCall = async x => x.op === "fin" ? { years: { [new Date().getFullYear()]: { list: [{ d: new Date().toISOString().slice(0, 10), a: 120, cat: "driver", note: "Мюнхен" }] } } } : m(x); });
      await p.evaluate(() => document.querySelector('#fTabbar [data-f="books"]').click()); await p.waitForTimeout(900); await shot("12в-бухучёт");
      ok("бухучёт: деньги за месяц — пришло 3 600 € + 100 € передоплата", await p.evaluate(() => { const t = document.querySelector(".ob-kpi"); return !!t && /3[\s\u00a0 ]?700/.test(t.innerText); }), await txt(".ob-kpi"));
      ok("бухучёт: панель видна поверх экрана, «Бухучёт» выбран", await p.evaluate(() => { const b = document.querySelector('#fTabbar [data-f="books"]'), r = b.getBoundingClientRect(), el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return b.getAttribute("aria-current") === "page" && !!el && !!el.closest("#fTabbar"); }));
      await p.evaluate(() => document.querySelector('[data-obt="ex"]').click()); await p.waitForTimeout(300);
      ok("бухучёт: расходы по статьям — Водитель 120 €", /Водитель/.test(await txt(".ob-b")) && /120/.test(await txt(".ob-b")), await txt(".ob-b"));
      await p.evaluate(() => document.querySelector('[data-obt="rep"]').click()); await p.waitForTimeout(300);
      ok("бухучёт: отчёт за 6 месяцев и выгрузка", await p.evaluate(() => document.querySelectorAll(".ob .ot-t tbody tr").length === 6 && !!document.querySelector('[data-obx="tsv"]')));
      // 18.12 (п.63): копия для Excel — числа с запятой и до копеек, без «120.5»
      await p.evaluate(() => { window.CLIP = ""; try { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async t => { CLIP = t; } } }); } catch (e) {} });
      await p.evaluate(() => document.querySelector('[data-obx="tsv"]').click()); await p.waitForTimeout(250);
      { const clip = await p.evaluate(() => CLIP), x = await p.evaluate(() => typeof xlNum === "function" ? [xlNum(120.5), xlNum(1234.567), xlNum(-80), xlNum(0), xlNum(""), xlNum(0.1 + 0.2)].join("|") : "");
        ok("Excel: числа — «120,5», «1234,57», «-80», «0»", x === "120,5|1234,57|-80|0|0|0,3", x);
        ok("бухучёт → Excel: копия есть, нет чисел с точкой", /Итого/.test(clip) && !/(^|\t)-?\d+\.\d+(\t|$)/m.test(clip), clip.slice(0, 200)); }
      await p.evaluate(() => document.querySelector('#fTabbar [data-f="home"]').click()); await p.waitForTimeout(400);
      ok("офис: «Сводка» закрывает экраны", await p.evaluate(() => !document.querySelector("#app > .screen.pushed")));
      await p.evaluate(() => ofTable()); await p.waitForTimeout(500); await shot("12а-таблицы");
      ok("таблицы: 2 заказа (отменённый не в «Все»)", await p.evaluate(() => document.querySelectorAll(".ot-t tbody tr[data-ofo]").length === 2), await txt(".ot-sum"));
      ok("таблицы: категория из названия — Обувь", /Обувь/.test(await txt(".ot-t tbody")), await txt(".ot-t tbody"));
      await p.evaluate(() => { CLIP = ""; document.querySelector("[data-otcp]").click(); }); await p.waitForTimeout(250);
      { const clip = await p.evaluate(() => CLIP);
        ok("таблицы → Excel: «Скопировано: 2 строки», числа без точки", /Скопировано: 2 строки /.test(await txt("#toast")) && clip.split("\n").length === 3 && !/(^|\t)-?\d+\.\d+(\t|$)/m.test(clip), await txt("#toast") + " | " + clip.slice(0, 160)); }
      await p.evaluate(() => pop()); await p.evaluate(() => ofCharts()); await p.waitForTimeout(500); await shot("12б-диаграммы");
      ok("статистика: 12 месяцев и категории", await p.evaluate(() => document.querySelectorAll(".oc-bars:not(.two) button").length === 12 && document.querySelectorAll(".oc-row").length >= 2));
      ok("статистика: итоги — заработали 855 €, выполнено, средний чек", await p.evaluate(() => { const t = document.querySelector(".oc-kp"); return !!t && /855/.test(t.innerText) && /выполнено/.test(t.innerText) && /средний чек/.test(t.innerText) && /заработок с заказа/.test(t.innerText); }), await txt(".oc-kp"));
      ok("статистика: выполнено по месяцам и постоянные клиенты", await p.evaluate(() => document.querySelectorAll(".oc-bars.two button").length === 12 && /Постоянные клиенты/.test(document.querySelector(".oc-b").innerText)));
      ok("статистика: цвета — зелёный и графит, без бордового", await p.evaluate(() => { const on = document.querySelector(".oc-bars:not(.two) .on i"); return getComputedStyle(on).backgroundColor === "rgb(52, 199, 89)" && getComputedStyle(document.querySelector('#fTabbar [aria-current="page"]') || document.body).color !== "rgb(243, 201, 209)"; }));
      await p.evaluate(() => pop()); await p.evaluate(() => { ME = { staff: true }; ofRender(); }); await p.waitForTimeout(200);
      ok("офис без доступа к деньгам: нет «Финансы» и заработка", await p.evaluate(() => !document.querySelector('[data-ofgo="fin"]') && !/заработок/.test(document.querySelector(".of-kpi").innerText)));
      ok("офис без доступа: в карточке месяца нет заработка", await p.evaluate(() => { const m = document.querySelector(".of-mon"); return !!m && !/заработ/.test(m.innerText) && /выполнено/.test(m.innerText); }), await txt(".of-mon"));
      await p.evaluate(() => ofTable()); await p.waitForTimeout(300);
      ok("таблицы без доступа: нет закупки и заработка", await p.evaluate(() => !/Закупка|Заработок/.test([...document.querySelectorAll(".ot-t th")].map(x => x.textContent).join(" "))));
      ok("офис: по-русски", (await uaWords("#ofHome", "Марія")) === "", await uaWords("#ofHome", "Марія"));
    });
    // 9-1. Офис: заказы ещё грузятся или нет связи — не «0 заказов» и не пустые таблицы; после правки заказа таблица свежая (17.12)
    await step("офис: загрузка", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof ofOpen === "function"))) return;
      await p.evaluate(() => { ME = { staff: true, fin: true }; window.T0 = 585; window.meCall = async x => { if (x.op === "leads") { await new Promise(r => setTimeout(r, 900)); return { leads: [{ _id: "a", status: "work", createdAt: new Date().toISOString(), cust: "c1", cname: "Ольга", total: T0, cost: 400, items: [{ brand: "Dior", title: "Lady Dior", price: T0 }], dest: "ua", delivery: { city: "Київ" } }] }; }
          if (x.op === "save") { T0 = 777; return { lead: {} }; } return x.op === "pult" ? { counts: { reqs: 2 } } : {}; }; ofOpen(); });
      await p.waitForTimeout(200); ok("офис: пока грузится — «—», а не нули", !/0/.test(await txt(".of-kpi")) && /—/.test(await txt(".of-kpi")), await txt(".of-kpi"));
      await p.evaluate(() => { const b = document.querySelector('.of-tiles [data-ofgo="table"]'); b.click(); b.click(); }); await p.waitForTimeout(1500);
      ok("офис: «Таблицы» во время загрузки — открылись один раз и с заказами", await p.evaluate(() => document.querySelectorAll(".ot-t").length === 1 && document.querySelectorAll(".ot-t tbody tr[data-ofo]").length === 1));
      await p.evaluate(() => document.querySelector(".ot-t [data-ofo]").click()); await p.waitForTimeout(500); await p.evaluate(() => document.querySelector('[data-qp="0"]').click()); await p.waitForTimeout(150); await p.evaluate(() => document.querySelector("[data-sosave]").click()); await p.waitForTimeout(1600);
      ok("офис: после правки заказа таблица показывает новую сумму", /777/.test(await txt(".ot-sum")), await txt(".ot-sum"));
      await fresh(); await p.evaluate(() => { ME = { staff: true, fin: true }; window.meCall = async () => ({ error: "нет связи", code: "net" }); ofOpen(); }); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelector('.of-tiles [data-ofgo="clients"]').click()); await p.waitForTimeout(400);
      ok("офис: нет связи — «не загрузились», а не «Никого не нашли»", /не загрузились/.test(await txt("#toast")) && await p.evaluate(() => !document.querySelector(".ocl")), await txt("#toast"));
    });
    // 9а. Быстрый ввод вещи (17.12): категория → бренд → размер → цена; спорт пачкой
    // п.52: «Из каталога» в «Новом заказе» — разделы, виды вещей и наличие размеров по-русски (общий словарь CATS/SUBCATS — украинский, для клиентов)
    await step("из каталога по-русски", async () => {
      await fresh(); await p.evaluate(() => { [["bags", "Tote bag"], ["bags", "Mini backpack"], ["bags", "Crossbody bag"], ["shoes", "Sneaker"], ["clothing", "Wool coat"]].forEach(([cat, name], i) =>
        P.push({ id: "qa.cat" + i, bk: "qa-cat", brand: "QA Maison", name, g: "w", cat, price: 1000 + i, c: "#ccc", shape: "bag", imgs: [], sizes: [] })); soNew(() => {}, true); }); await p.waitForTimeout(500);
      await p.fill("#snQ", "@cat.client"); await p.waitForTimeout(200); await p.click("[data-nx]"); await p.waitForTimeout(300);
      await p.evaluate(() => { const b = document.querySelector('.sn [data-md="cat"]'); b && b.click(); }); await p.waitForTimeout(200);
      // бренд, у которого несколько разделов и в разделе несколько видов вещей
      const pick = await p.evaluate(() => { const by = {}; P.forEach(x => { const k = x.bk || x.brand; (by[k] = by[k] || []).push(x); });
        let best = null; for (const [k, L] of Object.entries(by)) { const cats = [...new Set(L.map(x => x.cat))].filter(c => CATS[c]); for (const c of cats) { const s = new Set(L.filter(x => x.cat === c).map(subOf).filter(z => z && z !== "other")); if (cats.length > 1 && (!best || s.size > best.n)) best = { k, c, n: s.size }; } } return best; });
      ok("из каталога: есть бренд с разделами", !!pick, JSON.stringify(pick));
      if (!pick) return;
      await p.evaluate(k => [...document.querySelectorAll(".sn [data-br]")].find(b => b.dataset.br === k).click(), pick.k); await p.waitForTimeout(200);
      await p.evaluate(c => document.querySelector(`.sn [data-ct="${c}"]`).click(), pick.c); await p.waitForTimeout(200); await shot("из-каталога");
      { const w = await uaWords(".sn"); ok("из каталога: разделы по-русски", w === "", w); }
      if (pick.n > 1) ok("из каталога: виды вещей показаны", await p.evaluate(() => document.querySelectorAll(".sn [data-snsc]").length > 1));
      // все разделы и виды вещей словаря — с русским названием
      { const w = await p.evaluate(() => { const L = []; Object.keys(CATS).forEach(c => L.push(snCatN(c))); Object.entries(SUBCATS).forEach(([c, a]) => { a.forEach(([k]) => L.push(snSubN(c, k))); L.push(snSubN(c, "other")); });
          return (L.join(" ").match(/[а-яё'’ʼіїєґ]*[іїєґ][а-яё'’ʼіїєґ]*/gi) || []).join(" "); }); ok("из каталога: весь словарь по-русски", w === "", w); }
      // наличие размеров в карточке вещи: «под заказ / уточнить / нет» вместо «під замовлення / уточнити / немає»
      const w2 = await p.evaluate(() => { const x = P.find(q => (q.sizes || []).length > 1) || P[0]; const keep = x.sizes; x.sizes = [{ size: "S", status: "preorder" }, { size: "M", status: "ask" }, { size: "L", status: "out" }];
        const h = snDetail({ pid: x.id, psz: "", cq: "" }, "ua"); x.sizes = keep; return (h.replace(/<[^>]+>/g, " ").match(/[а-яё'’ʼіїєґ]*[іїєґ][а-яё'’ʼіїєґ]*/gi) || []).join(" "); });
      ok("из каталога: карточка вещи по-русски", w2 === "", w2);
    });
    // Клиент открыл ссылку подборки без связи: не «Добірку не знайдено», а экран «не відкрилась» с повтором (19.12)
    await step("подборка по ссылке: нет связи", async () => {
      await fresh();
      await p.evaluate(() => { history.replaceState(null, "", location.pathname + "?sel=qaqaqaqaqa"); window.SN = 0; const it = P.find(x => x.live !== false) || P[0] || { id: "product.qa-sel1", brand: "Dior", name: "Book Tote" }; window.QAIT = it.id;
        window.fetch = async u => { if (!/api\/me\?sel=/.test(String(u))) throw new Error("off"); SN++; if (SN === 1) throw new TypeError("Failed to fetch"); if (SN === 2) return new Response("{}", { status: 502 });
          return new Response(JSON.stringify({ ids: [it.id], items: [{ id: it.id, b: it.brand, n: it.name, p: "100 €" }], title: "Для Олі", note: "", by: "Аня", byU: "", exp: Date.now() + 36e5 }), { status: 200 }); };
        window.TOASTS = []; const _t = window.toast; window.toast = m => { TOASTS.push(m); return _t && _t(m); }; selOpenFromLink(); });
      await p.waitForTimeout(700); await shot("подборка-нет-связи");
      const t1 = await txt(".screen.pushed:last-of-type .selx");
      ok("подборка: нет связи — «не відкрилась» и «Спробувати ще раз», не «не знайдено»", /не відкрилась/.test(t1) && /Спробувати ще раз/.test(t1) && !(await p.evaluate(() => TOASTS.some(m => /не знайдено/.test(m)))), t1 + " | " + (await p.evaluate(() => TOASTS.join(";"))));
      ok("подборка: кнопка повтора видна", (await vis(".screen.pushed:last-of-type [data-selre]")) === "ok", await vis(".screen.pushed:last-of-type [data-selre]"));
      await p.evaluate(() => document.querySelector(".screen.pushed:last-of-type [data-selre]").click()); await p.waitForTimeout(1200);
      ok("подборка: сбой сервера 502 — снова экран с повтором", /не відкрилась/.test(await txt(".screen.pushed:last-of-type .selx")) && await p.evaluate(() => stack.length === 1), await p.evaluate(() => stack.length));
      await p.evaluate(() => document.querySelector(".screen.pushed:last-of-type [data-selre]").click()); await p.waitForTimeout(1200);
      const t3 = await txt(".screen.pushed:last-of-type .selv");
      ok("подборка: «ещё раз» открывает добірку", /Для Олі/.test(t3) && await p.evaluate(() => stack.length === 1 && !!document.querySelector(`.selv [data-sid="${CSS.escape(QAIT)}"]`)), t3.slice(0, 120)); await shot("подборка-повтор");
      await p.evaluate(() => { window.fetch = async () => new Response(JSON.stringify({ error: "Добірку не знайдено" }), { status: 404 }); popAll(); TOASTS.length = 0; selOpenFromLink(); }); await p.waitForTimeout(500);
      ok("подборка: настоящий 404 — по-прежнему «Добірку не знайдено»", await p.evaluate(() => TOASTS.includes("Добірку не знайдено") && !stack.length), await p.evaluate(() => TOASTS.join(";")));
      await p.evaluate(() => history.replaceState(null, "", location.pathname));
    });
    // Ссылка клиента на заказ (?order=) и на все заказы (?client=) без связи: экран с повтором, не «не знайдено» и не тишина (19.12)
    await step("ссылка на заказ: нет связи", async () => {
      await fresh();
      const run = (q, plan) => p.evaluate(([q, plan]) => { popAll(); history.replaceState(null, "", location.pathname + q); window.LN = 0; window.TOASTS = []; const _t = window.toast; if (!_t.qa) { window.toast = m => { TOASTS.push(m); return _t(m); }; toast.qa = 1; }
        window.fetch = async u => { if (!/api\/me\?(order|client)=/.test(String(u))) throw new Error("off"); const k = plan[LN++] || plan[plan.length - 1]; if (k === "net") throw new TypeError("Failed to fetch"); return new Response(k === 404 ? '{"error":"x"}' : "{}", { status: k }); };
        (/order/.test(q) ? orderOpenFromLink : clientOpenFromLink)(); }, [q, plan]);
      const scr = () => p.evaluate(() => ({ n: stack.length, t: (document.querySelector(".screen.pushed:last-of-type .selx") || {}).innerText || "", ts: TOASTS.join(";") }));
      await run("?order=qaqaqaqaqaqa", ["net", 502, 404]); await p.waitForTimeout(500); await shot("заказ-нет-связи");
      let r = await scr(); ok("заказ по ссылке: нет связи — «не відкрилось» и повтор", r.n === 1 && /Замовлення не відкрилось/.test(r.t) && /Спробувати ще раз/.test(r.t) && !/не знайдено|Немає звʼязку/.test(r.ts), JSON.stringify(r));
      ok("заказ по ссылке: кнопка повтора видна", (await vis(".screen.pushed:last-of-type [data-lkre]")) === "ok", await vis(".screen.pushed:last-of-type [data-lkre]"));
      await p.evaluate(() => document.querySelector(".screen.pushed:last-of-type [data-lkre]").click()); await p.waitForTimeout(900);
      r = await scr(); ok("заказ по ссылке: 502 — снова повтор, экран один", r.n === 1 && /не відкрилось/.test(r.t), JSON.stringify(r));
      await p.evaluate(() => document.querySelector(".screen.pushed:last-of-type [data-lkre]").click()); await p.waitForTimeout(900);
      r = await scr(); ok("заказ по ссылке: настоящий 404 — «Замовлення не знайдено»", r.n === 0 && /Замовлення не знайдено/.test(r.ts), JSON.stringify(r));
      await run("?client=qaqaqaqaqaqa", ["net", 410]); await p.waitForTimeout(500);
      r = await scr(); ok("все заказы по ссылке: нет связи — экран с повтором, а не тишина", r.n === 1 && /Замовлення не відкрились/.test(r.t), JSON.stringify(r));
      await p.evaluate(() => document.querySelector(".screen.pushed:last-of-type [data-lkre]").click()); await p.waitForTimeout(900);
      r = await scr(); ok("все заказы по ссылке: повтор доходит до сервера (410 — «Замовлення вже у вас»)", r.n === 1 && /вже у вас/.test(r.t), JSON.stringify(r));
      await p.evaluate(() => { popAll(); history.replaceState(null, "", location.pathname); });
    });
    // Профиль → «Активные подборки»: нет связи — не «Немає активних добірок», а «не загрузились» и повтор
    await step("активные подборки", async () => {
      await fresh();
      await p.evaluate(() => { window.QN = 0; window.meCall = async x => { if (x.a !== "sels") return {}; QN++; return QN === 1 ? { error: "Немає звʼязку з сервером", code: "net" } : { sels: [{ title: "Сумки · Dior", n: 3, exp: Date.now() + 5 * 36e5, web: "https://trendburo.com.ua/?sel=qa", img: "" }] }; };
        ME = { staff: true }; openAccount(); }); await p.waitForTimeout(500);
      ok("подборки: блок «Активні добірки» есть", await p.evaluate(() => !!document.querySelector("#selAct")));
      await p.evaluate(() => { const e = [...document.querySelectorAll("#selAct")].pop(); e && e.scrollIntoView({ block: "center" }); }); await shot("подборки-нет-связи");
      const t1 = await txt("#selAct");
      ok("подборки: нет связи — «не загрузились», а не «нет подборок»", /не загрузились/.test(t1) && !/Немає активних/.test(t1), t1);
      await p.evaluate(() => document.querySelector("#selAct [data-selre]").click()); await p.waitForTimeout(300);
      const t2 = await txt("#selAct"); ok("подборки: «ещё раз» загружает список", /Сумки · Dior/.test(t2) && /3 позиції/.test(t2), t2);
      await p.evaluate(() => { meCall = async () => ({ sels: [] }); document.querySelector("#selAct").innerHTML = '<button data-qa-re>x</button>'; }); 
      await p.evaluate(() => { popAll && popAll(); openAccount(); }); await p.waitForTimeout(400);
      ok("подборки: пусто — «Немає активних добірок»", /Немає активних/.test(await txt("#selAct")), await txt("#selAct"));
    });
    await step("быстрый ввод", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof snManAdd === "function"))) return;
      const r = await p.evaluate(() => { const box = document.createElement("div"); document.body.append(box); const C = { mode: "man", mc: "clothes", mb: "Dior", msz: "M", mp: "1450", mk: "1300" };
        box.innerHTML = snManHTML(C); const it = snManAdd(box, C); const C2 = { mode: "man", mc: "sport", spk: true, mb: "Alo Yoga", pk: { Leggings: { S: 2, M: 1 }, Top: { S: 2 } }, pkp: { Leggings: "128", Top: "78" } };
        box.innerHTML = snManHTML(C2); box.querySelectorAll("[data-pkp]").forEach(i => i.value = C2.pkp[i.dataset.pkp]); const pk = snManAdd(box, C2); box.remove();
        return { nm: itNm(it), icon: it.icon, size: it.size, price: it.price, cost: it.cost, pack: pk && pk.pack.map(x => [x.title, x.size, x.qty, x.price].join("|")) }; });
      ok("вручную: «Dior · Одежда», размер M, цена и закупка", r.nm === "Dior · Одежда" && r.icon === "clothes" && r.size === "M" && r.price === "1450" && r.cost === "1300", JSON.stringify(r));
      ok("спорт пачкой: по строке на модель с размерами и штуками", JSON.stringify(r.pack) === JSON.stringify(["Leggings|S×2 · M|3|128", "Top|S×2|2|78"]), JSON.stringify(r.pack));
    });
    // 9а. Карточка заказа: вписали вещь и сразу «Сохранить» — размер, закупка, категория и пачка не теряются, бренд от прошлой вещи сам вещью не становится (17.12)
    await step("вещь и сразу сохранить", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof snManAdd === "function"))) return;
      const open = async () => { await p.evaluate(() => { closeSheet(true); SENT.length = 0; const l = { _id: "l1", _type: "lead", status: "work", createdAt: "2026-12-10", total: 120, cust: "c1", dest: "ua", items: [{ brand: "Alo Yoga", title: "Legging", qty: 1, price: 120, cost: 80 }], delivery: { name: "Оля", city: "Київ", npType: "branch", npPoint: "1" } }; soOrder(l, () => {}, [l]); }); await p.waitForTimeout(600); await add(); };
      const add = async () => { await p.evaluate(() => document.querySelector("[data-addo]").click()); await p.waitForTimeout(150); await p.evaluate(() => { const m = document.querySelector('.sn-add [data-md="man"]'); m && m.click(); }); await p.waitForTimeout(150); };
      const cl = s => p.evaluate(s => document.querySelector(".sn-add " + s).click(), s), save = async () => { await p.evaluate(() => document.querySelector("[data-sosave]").click()); await p.waitForTimeout(300); return p.evaluate(() => { const s = SENT.filter(x => x[0] === "save").pop(); return s ? s[1].items.slice(1).map(i => [i.brand, i.title, i.size, i.price, i.cost || "", i.qty || 1, i.icon || ""].join("|")) : null; }); };
      await open(); await cl('[data-mc="clothes"]'); await cl('[data-msz="M"]'); await p.fill(".mB", "Dior"); await p.fill(".mP", "1450"); await p.fill(".mK", "1300"); let r = await save();
      ok("сразу «Сохранить»: размер, закупка и категория на месте", JSON.stringify(r) === '["Dior||M|1450|1300|1|clothes"]', JSON.stringify(r));
      await open(); await cl('[data-mc="sport"]'); await cl('[data-spk="1"]'); await p.fill(".mB", "Alo Yoga"); for (const z of ["S", "S", "M"]) await cl(`[data-pkz="Leggings"][data-v="${z}"]`); await p.fill('[data-pkp="Leggings"]', "128"); r = await save();
      ok("сразу «Сохранить»: спорт пачкой со штуками и ценой", JSON.stringify(r) === '["Alo Yoga|Leggings|S×2 · M|128||3|sport"]', JSON.stringify(r));
      await open(); await p.fill(".mB", "Prada"); await p.fill(".mP", "500"); await cl("[data-madd]"); await p.waitForTimeout(200); await add(); r = await save();
      ok("бренд от прошлой вещи не становится лишней вещью", JSON.stringify(r) === '["Prada|||500||1|"]', JSON.stringify(r));
      await open(); await p.fill(".mP", "500"); r = await save();
      ok("цена без бренда — просим бренд, а не теряем вещь", r === null && /Укажите бренд/.test(await txt("#toast")), JSON.stringify(r) + " " + await txt("#toast"));
      await p.evaluate(() => closeSheet(true));
    });
    // 9б. Категории полоской и размерные сетки; напоминание по заявке (17.12)
    await step("сетки и напоминания", async () => {
      await fresh(); if (!(await p.evaluate(() => typeof szStripHTML === "function"))) return;
      const r = await p.evaluate(() => { const box = document.createElement("div"); box.style.width = "358px"; document.body.append(box);
        box.innerHTML = catStripHTML("shoes", "mc"); const st = box.querySelector(".cstrip"), n = st.children.length, scroll = st.scrollWidth > st.clientWidth + 20, first4 = [...st.children].slice(0, 4).map(b => b.textContent.trim());
        const g = (c, b, z, t) => { const G = SZ_GRID[c][szDefG(c, b, z, t)]; return G[0]; };
        const out = { n, scroll, first4, prada: g("clothes", "Prada"), dior: g("clothes", "Dior"), jeans: g("clothes", "Acne", "", "Straight jeans"), shoe: g("shoes", "Dior"), bagLV: SZ_GRID.bag.some(([, l]) => l.includes("MM")), ring: SZ_GRID.jewelry[0][1].includes("52"), watch: SZ_GRID.watch[0][1].includes("40") };
        box.remove(); return out; });
      ok("категории: 13 штук, полоска листается, впереди Обувь·Сумки·Одежда·Аксессуары", r.n === 13 && r.scroll && r.first4.join() === "Обувь,Сумки,Одежда,Аксессуары", JSON.stringify(r));
      ok("сетки: Prada → IT, Dior → FR, джинсы → Джинсы, обувь EU, сумки MM, кольцо 52, часы 40 мм", r.prada === "IT" && r.dior === "FR" && r.jeans === "Джинсы" && r.shoe === "EU" && r.bagLV && r.ring && r.watch, JSON.stringify(r));
      await p.evaluate(() => { ME = { staff: true }; window.SAVED = []; window.meCall = async x => { if (x.op === "reqSave") { SAVED.push(x.d); return { req: { remindAt: x.d.remindAt, remindNote: x.d.remindNote } }; } if (x.op === "pult") return { counts: {}, reqs: [] }; return {}; };
        puOpen({ _id: "req.abc", code: "A1", stage: "new", createdAt: new Date().toISOString(), who: { nick: "olga" }, want: { brand: "Loro Piana", type: "shoes", model: "лоферы" } }, () => {}); });
      await p.waitForTimeout(400);
      ok("заявка: блок «Напомнить команде» с выбором", await p.evaluate(() => document.querySelectorAll(".sheet [data-pur]").length === 5));
      await p.evaluate(() => document.querySelector('.sheet [data-pur="mon"]').click()); await p.waitForTimeout(300); await shot("13-напоминание");
      const sv = await p.evaluate(() => SAVED[0]);
      ok("напоминание «Пн 10:00»: понедельник, 10:00 по Германии", !!sv && (() => { const d = new Date(sv.remindAt), f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(d); return /^Mon,? 10:00$/.test(f); })(), JSON.stringify(sv));
      ok("заявка: время напоминания видно", /пн|сегодня|завтра/.test(await txt(".sheet .rm-h")), await txt(".sheet .rm-h"));
      // 18.12 (п.65, 66): поле «дата» — время по Германии, не по часам телефона; прошедшую дату не принимаем
      const dtv = await p.evaluate(() => { const q = new Date(Date.now() + 9 * 864e5), z = n => String(n).padStart(2, "0"); return `${q.getUTCFullYear()}-${z(q.getUTCMonth() + 1)}-${z(q.getUTCDate())}T10:00`; });
      const setDt = async (sel, v) => p.evaluate(([sel, v]) => { const i = document.querySelector(sel); i.value = v; i.dispatchEvent(new Event("change", { bubbles: true })); }, [sel, v]);
      const berl = iso => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
      await p.evaluate(() => { SAVED.length = 0; }); await setDt(".sheet [data-purdt]", dtv); await p.waitForTimeout(300);
      let sv2 = await p.evaluate(() => SAVED[0]);
      ok("напоминание «дата» 10:00 → 10:00 по Германии (не по часам телефона)", !!sv2 && berl(sv2.remindAt) === "10:00", JSON.stringify(sv2) + " tz " + await p.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone));
      await p.evaluate(() => { SAVED.length = 0; }); await setDt(".sheet [data-purdt]", "2026-12-01T10:00"); await p.waitForTimeout(250);
      ok("напоминание: прошедшая дата не сохраняется, подсказка", (await p.evaluate(() => SAVED.length)) === 0 && /уже прошла/.test(await txt("#toast")), await txt("#toast"));
      await shot("13б-прошедшая-дата");
      await p.evaluate(() => { window.meCall = async x => x.op === "reqSave" ? { req: { waitShop: x.d.waitShop ? { at: new Date(Date.now() - 5 * 36e5).toISOString() } : null } } : {}; document.querySelector('.sheet [data-puws="1"]').click(); }); await p.waitForTimeout(400);
      ok("ждём бутик: таймер и кнопка «Бутик ответил»", /Ждём ответ бутика/.test(await txt(".sheet .ws")) && await p.evaluate(() => !!document.querySelector('.sheet [data-puws="0"]') && document.querySelector(".sheet .ws").classList.contains("late")), await txt(".sheet .ws"));
      await p.evaluate(() => closeSheet(true)); await p.evaluate(() => puNew(() => {})); await p.waitForTimeout(300);
      ok("новая заявка: категории полоской и блок напоминания", await p.evaluate(() => !!document.querySelector(".sheet .cstrip") && !!document.querySelector(".sheet [data-pqr]")));
      await setDt(".sheet [data-pqrdt]", "2026-12-01T10:00"); await p.waitForTimeout(250);
      ok("новая заявка: прошедшая дата — подсказка, время не ставится", /уже прошла/.test(await txt("#toast")) && /не задано/.test(await txt(".sheet .rm-h")), await txt(".sheet .rm-h"));
      await setDt(".sheet [data-pqrdt]", dtv); await p.waitForTimeout(250);
      ok("новая заявка: «дата» 10:00 — показано 10:00 (Германия)", /10:00/.test(await txt(".sheet .rm-h")), await txt(".sheet .rm-h"));
      await p.evaluate(() => document.querySelector('.sheet [data-pqt="clothes"]').click()); await p.waitForTimeout(200);
      ok("новая заявка: одежда → сетка размеров XS–XL / IT / FR", await p.evaluate(() => [...document.querySelectorAll(".sheet .szg button")].map(b => b.textContent).slice(0, 3).join() === "XS–XL,IT,FR"));
      await shot("13а-новая-заявка"); await p.evaluate(() => closeSheet(true));
    });
    // 9в. Нажатие как у Apple (17.12): растёт под пальцем, свет, пружина назад
    await step("нажатие", async () => {
      await fresh(); if (!(await p.evaluate(() => !!document.querySelector("script") && [...document.scripts].some(s => s.textContent.includes("pl-light"))))) return;
      const el = await p.evaluate(() => { const b = [...document.querySelectorAll(".btn,.chip,.press")].find(x => { const r = x.getBoundingClientRect(); return r.width > 30 && r.height > 20 && r.top > 80 && r.bottom < innerHeight - 120 && getComputedStyle(x).visibility !== "hidden"; }); if (!b) return null; b.setAttribute("data-qa-press", "1"); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      if (!el) return ok("нажатие: есть кнопка", false);
      await p.mouse.move(el.x, el.y); await p.mouse.down(); await p.waitForTimeout(220);
      const t1 = await p.evaluate(() => document.querySelector("[data-qa-press]").style.transform), lit = await p.evaluate(() => !!document.querySelector(".pl-light.on"));
      await p.mouse.move(el.x, el.y + 400, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(1000);
      const t3 = await p.evaluate(() => document.querySelector("[data-qa-press]").style.transform);
      ok("нажатие: кнопка растёт, под пальцем свет", /scale\(1\.0\d*[1-9]/.test(t1) && lit, t1);
      ok("нажатие: отпустили — вернулась на место", t3 === "", t3);
    });
    await step("вишлисты", async () => { await require("./wl.cjs")(b, F, ok, out); });

    R.ok = !R.errors.length && R.checks.every(c => c.ok);
    fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(R, null, 1));
    all[F] = { ok: R.ok, fail: R.checks.filter(c => !c.ok), errors: R.errors, checks: R.checks.length };
    await p.close();
  }
  await b.close();
  console.log(JSON.stringify(all, null, 1));
  process.exit(Object.values(all).every(x => x.ok) ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(2); });
