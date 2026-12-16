/* Вишлисты «как живой человек» (QA, 15.12.2026). Страница открывается с маленького локального сервера,
   за которым — НАСТОЯЩАЯ логика вишлистов (lib/wishlist.js) на памяти вместо базы.
   Клиент: вкладка «Вішліст» → создать список → добавить вещи → убрать. Гость по ссылке: 100 €, 200 € своей суммой, инкогніто,
   целиком, без контакта. Менеджер: ссылка + «оплачено». Потом проверяем, что у клиента и гостя кнопки и статусы — ровно там, где нужно. */
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".json": "application/json" };

async function server() {
  const { MemoryStore } = await import(path.join(ROOT, "lib/store.js"));
  const W = await import(path.join(ROOT, "lib/wishlist.js"));
  const st = new MemoryStore(), img = n => "/test/fixtures/img/" + n + ".jpg";
  for (const [id, price, im] of [["a", 1000, "tan-1"], ["b", 590, "blk-1"], ["c", 300, "tan-3"]])
    await st.put({ _id: "product." + id, _type: "product", status: "published", title: "Item " + id.toUpperCase(), brand: "Dior", images: [{ url: img(im) }], pricing: { ua: price } });
  const notes = [];
  const body = req => new Promise(r => { let s = ""; req.on("data", c => s += c); req.on("end", () => { try { r(JSON.parse(s || "{}")); } catch { r({}); } }); });
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), send = (c, o) => { res.writeHead(c, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    try {
      if (u.pathname === "/api/me") {
        if (req.method === "GET" && u.searchParams.get("wl")) { const r = await W.wlPublic(st, u.searchParams.get("wl")); return send(r.code, r.body); }
        if (req.method === "GET" && u.searchParams.get("wlg")) { const r = await W.wlGiftStatus(st, u.searchParams.get("wlg")); return send(r.code, r.body); }
        const b = await body(req), d = b.d || {};
        if (b.a === "wlGift") { const r = await W.wlGift(st, d, t => notes.push(t)); return send(r.code, r.body); }
        if (b.a === "wlClaim") { const r = await W.wlClaim(st, d.token || b.token); return send(r.code, r.body); }
        if (b.a === "wl") { const c = "customer.1";
          const r = b.op === "save" ? await W.wlSave(st, c, "Анна Коваль", d) : b.op === "item" ? await W.wlItem(st, c, d) : b.op === "topup" ? await W.wlTopup(st, c, d, t => notes.push(t)) : await W.wlMine(st, c);
          if (r.code === 200) r.body.base = "http://localhost/?wl="; return send(r.code, r.body); }
        return send(200, {});
      }
      if (u.pathname.startsWith("/api/")) return send(200, {});
      const f = path.join(ROOT, decodeURIComponent(u.pathname === "/" ? "/index.html" : u.pathname));
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
    } catch (e) { send(500, { error: e.message }); }
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  return { st, W, notes, srv, base: "http://127.0.0.1:" + srv.address().port };
}

/** b — браузер playwright, F — index.html | beta.html, ok(name, cond, info), out — папка для снимков */
module.exports = async function wishlists(b, F, ok, out) {
  const S = await server(), errs = [];
  const page = async () => { const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    p.on("pageerror", e => errs.push(e.message.slice(0, 200)));
    await p.route("**/*", r => r.request().url().startsWith(S.base) ? r.continue() : r.abort()); return p; };
  const shot = (p, n) => p.screenshot({ path: path.join(out, n + ".png") });
  const txt = (p, s) => p.evaluate(s => { const e = [...document.querySelectorAll(s)].pop(); return e ? e.innerText.replace(/\s+/g, " ").trim() : ""; }, s);
  const count = (p, s) => p.evaluate(s => document.querySelectorAll(s).length, s);
  const lastToast = p => p.evaluate(() => (document.getElementById("toast") || {}).textContent || "");
  try {
    // ---- клиент ----
    const p = await page();
    await p.goto(S.base + "/" + F); await p.waitForTimeout(2200);
    await p.evaluate(() => { const a = [...document.querySelectorAll("a,button")].find(b => /Дивитися без входу/.test(b.textContent)); a && a.click(); });
    await p.waitForTimeout(800);
    await p.evaluate(() => { document.getElementById("skel")?.remove(); localStorage.setItem("tb_login", JSON.stringify({ sess: "qa", exp: Date.now() + 864e5 }));
      window.meCall = x => fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) }).then(r => r.json()); });
    ok("вишлист: кнопка «Вішліст» в нижнем меню", (await count(p, '#tabbar [data-tbact="wish"]')) === 1);
    await p.click('#tabbar [data-tbact="wish"]'); await p.waitForTimeout(900); await shot(p, "wl-1-пусто");
    ok("вишлист: пустой экран с кнопкой «Створити»", (await count(p, "[data-wlnew]")) === 1);
    await p.click("[data-wlnew]"); await p.waitForTimeout(400);
    await p.fill("#wlT", "День народження Ані"); await p.click("[data-wlsave]"); await p.waitForTimeout(1000);
    const L0 = (await S.W.wlMine(S.st, "customer.1")).body.lists; ok("вишлист: список создан на сервере", L0.length === 1 && L0[0].title === "День народження Ані", JSON.stringify(L0.map(x => x.title)));
    const code = L0[0] && L0[0].code;
    // добавляем 3 вещи кнопкой «У вішліст» (как с карточки товара)
    for (const [pid, pr] of [["product.a", "want"], ["product.b", "nice"], ["product.c", "want"]]) {
      await p.evaluate(pid => wlAddSheet(pid), pid); await p.waitForTimeout(500);
      if (pr === "nice") await p.click('[data-pr="nice"]');
      await p.fill("#wlN", pid === "product.a" ? "мрію про коричневу" : ""); await p.click("[data-wladd2]"); await p.waitForTimeout(600);
    }
    ok("вишлист: «Додано у вішліст» после добавления", /Додано у вішліст/.test(await lastToast(p)), await lastToast(p));
    // товар снят с витрины: сервер отказал — подсказка видна целиком, кнопка снова работает (16.12: оставалась выключенной + ошибка страницы)
    await p.evaluate(() => wlAddSheet("product.gone")); await p.waitForTimeout(400); await p.click("[data-wladd2]"); await p.waitForTimeout(600);
    ok("вишлист: отказ сервера — кнопка «Додати» снова активна и есть подсказка", /недоступний/.test(await lastToast(p)) && !(await p.evaluate(() => document.querySelector("[data-wladd2]").disabled)), await lastToast(p));
    await p.evaluate(() => closeSheet(true)); await p.waitForTimeout(400);
    let w = (await S.W.wlMine(S.st, "customer.1")).body.lists[0];
    ok("вишлист: 3 вещи, цены зафиксированы", w.items.length === 3 && w.items.map(i => i.price).join() === "1000,590,300", w.items.map(i => i.price).join());
    ok("вишлист: «Було б чудово» сохранилось", w.items[1].prio === "nice");
    await p.evaluate(async c => { popAll(); await wlLoad(); wlOpen(c); }, code); await p.waitForTimeout(900); await shot(p, "wl-2-три-вещи");
    ok("вишлист: у новых вещей есть «Доплатити» и «Прибрати»", (await count(p, "#wlOne [data-wltop]")) === 3 && (await count(p, "#wlOne [data-wldel]")) === 3);
    ok("вишлист: «Оформити замовлення» ещё нет", (await count(p, "#wlOne .wl-a")) === 0);
    await p.click(`#wlOne [data-wldel="${w.items[2].k}"]`); await p.waitForTimeout(800);
    ok("вишлист: «Прибрати» убирает вещь", (await count(p, "#wlOne .wl-it")) === 2, await count(p, "#wlOne .wl-it"));

    // ---- гость по ссылке ----
    const g = await page();
    const gift = async (k, { full, amt, other, anon, name, contact, msg }) => {
      await g.click(`[data-wlg="${k}"]`); await g.waitForTimeout(400);
      if (full !== undefined) await g.click(`[data-full="${full ? 1 : 0}"]`);
      if (amt) await g.click(`[data-am="${amt}"]`); if (other) await g.fill("#wgA", String(other));
      if (anon) await g.click('[data-an="1"]');
      await g.fill("#wgN", name || ""); await g.fill("#wgC", contact || ""); if (msg) await g.fill("#wgM", msg);
      const label = await txt(g, "[data-wgo]"); await g.click("[data-wgo]"); await g.waitForTimeout(900); return label; };
    const openGuest = async () => { await g.goto(S.base + "/" + F + "?wl=" + code); await g.waitForTimeout(3200);
      await g.evaluate(() => document.getElementById("skel")?.remove()); };
    await openGuest(); await shot(g, "wl-3-гость");
    ok("гость: видит 2 вещи и кнопки «Подарувати»", (await count(g, "[data-wlg]")) === 2, await count(g, "[data-wlg]"));
    const g0 = await g.evaluate(() => (document.querySelector(".wl-it") || {}).innerText || ""); ok("гость: видит «Зібрано 0 € з 1 000 €»", /Зібрано 0\s?€ з 1\s?000/.test(g0.replace(/\s+/g, " ")), g0);
    const [ka, kb] = w.items.map(i => i.k);
    const l100 = await gift(ka, { full: false, amt: 100, name: "Марія", contact: "@maria", msg: "З днем народження!" }); await shot(g, "wl-4-подарок-100");
    ok("гость: кнопка показала «Подарувати 100 €»", /100/.test(l100), l100);
    ok("гость: после подарка — экран статуса 100 €", /100\s?€/.test(await txt(g, ".wl-pay-h")), await txt(g, ".wl-pay-h"));
    await openGuest(); const l200 = await gift(ka, { full: false, other: 200, anon: true, name: "Ігор", contact: "+380671112233" });
    ok("гость: своя сумма 200 € + інкогніто", /200/.test(l200), l200);
    await openGuest(); await gift(kb, { full: true, name: "", contact: "" });
    ok("гость: без имени и контакта — подсказка, заявки нет", (await S.st.list("wlg", {}, { limit: 50 })).length === 2, await lastToast(g));
    await g.evaluate(() => closeSheet && closeSheet());
    await openGuest(); const lf = await gift(kb, { full: true, name: "Ольга", contact: "@olga" });
    ok("гость: «Всю річ» = 590 €", /590/.test(lf), lf);
    const G = await S.st.list("wlg", {}, { limit: 50 });
    ok("сервер: 3 заявки 100 / 200 / 590, инкогніто отмечено", G.map(x => x.amount).sort((a, b) => a - b).join() === "100,200,590" && G.find(x => x.amount === 200).anon === true, G.map(x => x.amount + (x.anon ? "a" : "")).join());
    ok("менеджеру ушли 3 уведомления", S.notes.filter(n => /🎁/.test(n)).length === 3, S.notes.length);

    // гость подал заявку, денег ещё нет: «Прибрати» не убирает вещь (16.12: вещь пропадала, а гость платил)
    await p.evaluate(async c => { popAll(); await wlLoad(); wlOpen(c); }, code); await p.waitForTimeout(700);
    await p.click(`#wlOne [data-wldel="${ka}"]`); await p.waitForTimeout(700);
    ok("клиент: вещь с заявкой гостя не убирается, есть подсказка", (await S.st.get("wl." + code)).items.length === 2 && /уже дарували/.test(await lastToast(p)), await lastToast(p));

    // ---- менеджер: ссылка → оплачено ----
    for (const x of G) { await S.W.wlGiftSet(S.st, { id: x._id, link: "https://pay.example/" + x.token }, "QA"); await S.W.wlGiftSet(S.st, { id: x._id, st: "paid" }, "QA"); }
    await p.evaluate(async c => { popAll(); await wlLoad(); wlOpen(c); }, code); await p.waitForTimeout(900); await shot(p, "wl-5-после-оплат");
    const items = await p.evaluate(() => [...document.querySelectorAll("#wlOne")].pop().querySelectorAll(".wl-it").length);
    ok("клиент: 2 вещи после оплат", items === 2, items);
    const rowA = await p.evaluate(k => { const b = [...document.querySelectorAll(`#wlOne [data-wltop="${k}"]`)].pop(); return b ? b.textContent : ""; }, ka);
    ok("клиент: вещь A собрана на 300 € — «Доплатити 700 €»", /700/.test(rowA), rowA);
    ok("клиент: у вещи с подарками нет «Прибрати»", !(await p.evaluate(k => !![...document.querySelectorAll(`#wlOne [data-wldel="${k}"]`)].length, ka)));
    ok("клиент: вещь B подарена — «Оформити замовлення», без «Доплатити»", (await count(p, "#wlOne .wl-a")) >= 1 && !(await p.evaluate(k => !![...document.querySelectorAll(`#wlOne [data-wltop="${k}"]`)].length, kb)));
    ok("клиент: «Вам подарували 890 €»", /890/.test(await txt(p, "#wlOne .wl-sum")), await txt(p, "#wlOne .wl-sum"));
    const cards = await txt(p, "#wlOne");
    ok("клиент: листівка Марії и «Інкогніто» в подарках", /Марія/.test(cards) && /Інкогніто/.test(cards) && !/Ігор/.test(cards), cards.slice(0, 200));
    await openGuest(); await shot(g, "wl-6-гость-после");
    ok("гость: подаренная вещь — «Вже подарували», кнопка только у A", (await count(g, "[data-wlg]")) === 1 && /Вже подарували/.test(await txt(g, ".wl")), await count(g, "[data-wlg]"));
    // клиент доплачивает сам → ждёт ссылку; гость «целиком» уже не может
    await p.click(`#wlOne [data-wltop="${ka}"]`); await p.waitForTimeout(900);
    ok("клиент: «Доплатити» → «Чекаємо посилання від менеджера · 700 €»", /Чекаємо посилання[^·]*·\s*700/.test(await txt(p, "#wlOne")), (await txt(p, "#wlOne .wl-pend")));
    await openGuest(); await g.click(`[data-wlg="${ka}"]`); await g.waitForTimeout(300); await g.fill("#wgN", "Петро"); await g.fill("#wgC", "@petro"); await g.click("[data-wgo]"); await g.waitForTimeout(700);
    ok("гость: «Всю річ», когда остаток уже держит заявка — отказ, не двойная оплата", (await S.st.list("wlg", {}, { limit: 50 })).length === 4, await lastToast(g));
    // просроченная ссылка
    await S.st.put({ _id: "wl.zzzzzzzz", _type: "wl", code: "zzzzzzzz", owner: "customer.9", title: "old", until: "2020-01-01T00:00:00Z", items: [] });
    await g.goto(S.base + "/" + F + "?wl=zzzzzzzz"); await g.waitForTimeout(3200);
    ok("гость: старая ссылка — «Посилання вже не діє»", /Посилання вже не діє/.test(await g.evaluate(() => document.body.innerText)));
    await p.close(); await g.close();
  } catch (e) { ok("вишлисты: сценарий упал", false, e.message.split("\n")[0]); }
  finally { S.srv.close(); }
  ok("вишлисты: без ошибок страницы", !errs.length, errs.slice(0, 3).join(" | "));
};
