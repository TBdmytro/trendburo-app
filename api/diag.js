/** Диагностика плавности с телефона: витрина присылает замеры (паузы кадров, события Telegram, память) — пишем в журнал сервера.
 *  Без личных данных: только техника устройства и замеры. Включается вводом «#diag» в поиске каталога. */
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // всё, кроме кода кнопки («bm») и замеров витрины (POST), — только администратору (вход в админку) или по служебному ключу:
  // раньше любой мог открыть ссылку с apply=1 и поменять товары
  if (req.method === "GET" && !(req.query && (req.query.probe === "bm" || req.query.probe === "lvtodo" || req.query.probe === "hmpreview" || req.query.probe === "bsnapjs"))) { // lvtodo — по своему одноразовому токену (ниже)
    let adm = null; try { const { readSession } = await import("../lib/auth.js"); adm = readSession(req); } catch {}
    const k = String((req.query && req.query.k) || (String(req.url || "").match(/[?&]k=([^&#]+)/) || [])[1] || ""), key = process.env.DIAG_KEY || "";
    let okKey = false; if (key && k.length === key.length) { const { timingSafeEqual } = await import("node:crypto"); okKey = timingSafeEqual(Buffer.from(k), Buffer.from(key)); }
    if (!adm && !okKey) { res.statusCode = 404; res.setHeader("Content-Type", "application/json; charset=utf-8"); return res.end('{"error":"not found"}'); }
  }
  // сторож: последнее состояние проверок (только чтение)
  if (req.method === "GET" && /[?&]probe=watch\b/.test(String(req.url || ""))) return (async () => { const { getWatch } = await import("../lib/watch.js"); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(await getWatch(getStore()))); })();
  // поручения, одобрения и агенты на пульте сотрудника — пишет Claude после работы
  if (req.method === "GET" && /[?&]probe=pultset\b/.test(String(req.url || ""))) return (async () => { const { setPult } = await import("../lib/pult.js"); let d = {}; try { d = JSON.parse(decodeURIComponent((String(req.url).match(/[?&]d=([^&]+)/) || [])[1] || "{}")); } catch { res.statusCode = 400; return res.end('{"error":"bad json"}'); }
    const r = await setPult(getStore(), d); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify({ ok: true, tasks: (r.tasks || []).length, agents: (r.agents || []).length, approvals: (r.approvals || []).length })); })();
  // свежий код кнопки «В Trend Büro»: закладка сначала грузит его отсюда — новые версии работают без перетаскивания закладки заново
  if (req.query && req.query.probe === "bm") {
    try { const host = req.headers["x-forwarded-host"] || req.headers.host; const t = await fetch(`https://${host}/mt.html`, { cache: "no-store" }).then(r => r.text());
      const i = t.indexOf("async function tbCollect() {"), j = t.indexOf("\nvar setBm =", i); if (i < 0 || j < 0) throw new Error("no code");
      const code = t.slice(i, j).replace('KEY = "__TBKEY__"', 'KEY = window.__tbKey || ""');
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      return res.status(200).send(`(function(){ var f = ${code.replace(/^async function tbCollect\(\)/, "async function ()")}; window.__tbFromNet = 1; f().finally(function () { window.__tbFromNet = 0; }); })();`);
    } catch (e) { res.setHeader("Content-Type", "application/javascript"); return res.status(500).send("/* " + String(e.message).slice(0, 80) + " */"); }
  }
  // проверка доступности сайта Mytheresa для честной загрузки: robots.txt, карта сайта, страница товара — без обхода защиты
  if (req.method === "GET" && /[?&]probe=mytheresa\b/.test(String(req.url || ""))) return probeMytheresa(res);
  // переезд в Postgres (Neon): шаги копирования документов из Sanity — только количество, без содержимого
  // копии страниц брендов для автопроверки кнопки: список и одна страница (сжатая) — только для разработки кнопки
  // пустые поля вокруг фото из нашего хранилища: что обрезали бы (только cdn.sanity.io)
  if (req.method === "GET" && /[?&]probe=trim\b/.test(String(req.url || ""))) return (async () => { const u = decodeURIComponent((String(req.url).match(/[?&]u=([^&]+)/) || [])[1] || ""); const out = { u };
    if (/^https:\/\/cdn\.sanity\.io\/images\//.test(u)) { const { pngGray } = await import("../lib/imgdedupe.js"); const { flatMargins, trimUrl } = await import("../lib/imgtrim.js"); try { const r = await fetch(u.split("?")[0] + "?w=200&fm=png"); const g = pngGray(Buffer.from(await r.arrayBuffer())); out.small = g && [g.w, g.h]; out.m = g && flatMargins(g); out.trimmed = await trimUrl(u); } catch (e) { out.err = String(e.message).slice(0, 100); } }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out)); })();
  // заказы коротко (только по ключу): кто заказал (tgId / карточка), получатель, суммы, доставка — для проверки учёта клиентов и заработка
  if (req.method === "GET" && /[?&]probe=orders\b/.test(String(req.url || ""))) return (async () => { const st = getStore(); const [L, C] = await Promise.all([st.list("lead", { kind: "order" }, { limit: 5000, fields: "_id, number, code, tgId, cust, tg, delivery, total, shipFee, cost, status, createdAt, group, source, dest, test, items[]{brand, title, price, cost}" }), st.list("customer", {}, { limit: 2000, fields: "_id, offline, tg, profile, insta, createdAt, createdBy" })]);
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ orders: L.map(l => ({ id: l._id, no: l.code || l.number, tgId: l.tgId || null, cust: l.cust || null, who: l.tg?.name || l.tg?.username || "", to: l.delivery?.name || "", toPh: l.delivery?.phone || "", total: l.total, ship: l.shipFee || 0, cost: l.cost, st: l.status, at: l.createdAt, g: l.group || "", src: l.source || "", dest: l.dest || "", test: !!l.test, n: (l.items || []).length, ip: (l.items || []).reduce((a, i) => a + (i.price || 0), 0) })), customers: C.map(c => ({ id: c._id, off: !!c.offline, tg: c.tg?.id || null, name: c.profile?.name || c.tg?.name || "", u: c.tg?.username || "", ig: c.insta || "", ph: c.profile?.phone || "", at: c.createdAt || "", by: c.createdBy || "" })) })); })();
  if (req.method === "GET" && /[?&]probe=snaps\b/.test(String(req.url || ""))) return (async () => { const L = await getStore().list("snap", {}, { limit: 500, fields: "_id, host, section, at, ver, meta" }); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(L.map(x => ({ _id: x._id, host: x.host, section: x.section, at: x.at, ver: x.ver, ...(x.meta || {}) }))));  })();
  if (req.method === "GET" && /[?&]probe=snap\b/.test(String(req.url || ""))) return (async () => { const id = (String(req.url).match(/[?&]id=(snap\.[A-Za-z0-9_-]{1,180})/) || [])[1], i = +((String(req.url).match(/[?&]i=(\d)/) || [])[1] || -1); const d = id ? await getStore().get(id) : null; const x = !d ? null : i < 0 ? d.list : (d.pages || [])[i]; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.statusCode = x ? 200 : 404; if (x && /[?&]raw=1/.test(String(req.url))) { const q = String(req.url), fr = +((q.match(/[?&]from=(\d+)/) || [])[1] || 0), ln = Math.min(+((q.match(/[?&]len=(\d+)/) || [])[1] || 20000), 60000), g = (q.match(/[?&]grep=([^&]{2,60})/) || [])[1]; let t = gunzipSync(Buffer.from(x.gz, "base64")).toString("utf8"); if (g) { const i = t.indexOf(decodeURIComponent(g)); t = i < 0 ? "" : t.slice(Math.max(0, i - 200)); } res.setHeader("Content-Type", "text/plain; charset=utf-8"); return res.end(t.slice(fr, fr + ln)); } /* raw=1 — кусок снимка как есть (разбор) */
    if (x && /[?&]sum=1/.test(String(req.url))) { try { const J = JSON.parse(gunzipSync(Buffer.from(x.gz, "base64")).toString("utf8")); const H = J.hits || []; res.setHeader("Content-Type", "application/json; charset=utf-8"); return res.end(JSON.stringify({ top: Object.keys(J), meta: Object.fromEntries(Object.entries(J).filter(([k, v]) => k !== "hits" && (typeof v !== "object" || v === null))), hit0: H[0] ? Object.keys(H[0]) : [], hits: H.map(h => ({ id: h.identifier, n: String(h.name || "").slice(0, 40), sz: h.size || null, u: String(h.url || "").slice(-60), v: Array.isArray(h.variants) ? h.variants.length : undefined, sk: h.skuList || h.colors || undefined })) })); } catch (e) { return res.end("ERR " + e.message); } } res.end(x ? x.gz : ""); })(); /* sum=1 — разбор снимка ответа LV: какие товары в нём */
  if (req.method === "GET" && /[?&]pgmig=run\b/.test(String(req.url || ""))) return pgRunPage(res);
  if (req.method === "GET" && /[?&]pgmig=(step|delta|verify|stats)\b/.test(String(req.url || ""))) return pgMig(res, String(req.url).match(/pgmig=(step|delta|verify|stats)/)[1]);
  if (req.method === "GET" && /[?&]migrate=(step|verify)\b/.test(String(req.url || ""))) return migrate(res, String(req.url).match(/migrate=(step|verify)/)[1]);
  if (req.method === "GET" && /[?&]probe=mockimgs\b/.test(String(req.url || ""))) return probeMockImgs(res);
  if (req.method === "GET" && /[?&]probe=photo\b/.test(String(req.url || ""))) return probePhoto(res);
  if (req.method === "GET" && /[?&]probe=db\b/.test(String(req.url || ""))) return probeDb(res);
  // баннеры главной, как их видит витрина: порядок, число вещей, обложка
  if (req.method === "GET" && /[?&]probe=acoll\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), { activeCollections } = await import("../lib/collections.js");
    const L = await st.list("product", { status: "published" }, { limit: 30000, fields: "_id, status, webSections, images[0...2]{url}, category, subcategory, title, overrides" });
    const A = activeCollections(await st.list("collection", {}, { limit: 500 }), L);
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(A.map(c => ({ id: c.id, b: c.brand, t: c.title, pin: c.pinned, n: c.n, g: c.g, cover: c.cover })), null, 1)); })();
  // коллекции (баннеры главной): что включено, закреплено и какая обложка
  if (req.method === "GET" && /[?&]probe=newfix\b/.test(String(req.url || ""))) return (async () => { const { fixAutoNew } = await import("../lib/newfix.js"); const r = await fixAutoNew(getStore(), { dry: !/[?&]apply=1\b/.test(String(req.url)) }); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(r, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=anorakfix\b/.test(String(req.url || ""))) return (async () => { const st = getStore(); const L = (await st.list("product", {}, { limit: 60000, fields: "_id, title, category, subcategory, overrides" })).filter(p => /anorak|windbreaker|poncho/i.test(p.title || "") && p.category !== "clothing" && !p.overrides?.category);
    if (L.length) await st.patchEach(L.map(p => ({ id: p._id, set: { category: "clothing", subcategory: /poncho/i.test(p.title) ? "coats" : "coats" } }))); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ fixed: L.map(p => [p._id, p.title, p.category + "/" + p.subcategory]) })); })();
  if (req.method === "GET" && /[?&]probe=nopanelfix\b/.test(String(req.url || ""))) return (async () => { const st = getStore(); const L = (await st.list("product", {}, { limit: 60000, fields: "_id, title, sizeDebug, sizes, offers" })).filter(p => /lv:nopanel/.test(String(p.sizeDebug || "")) && (p.sizes || []).length && p.offers?.[0]);
    const ch = L.filter(p => Object.values(p.offers[0].availability || {}).some(a => a && a.status === "online")); const apply = /[?&]apply=1\b/.test(String(req.url));
    if (apply && ch.length) await st.patchEach(ch.map(p => { const o = p.offers[0]; return { id: p._id, set: { offers: [{ ...o, availability: Object.fromEntries(Object.entries(o.availability || {}).map(([k, a]) => [k, { ...a, status: a && a.status === "online" ? "ask" : a?.status }])) }, ...p.offers.slice(1)], hasPre: true } }; }));
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ apply, found: L.length, changed: ch.length, sample: ch.slice(0, 30).map(p => [p._id.slice(15), p.title]) })); })();
  if (req.method === "GET" && /[?&]probe=watchfix\b/.test(String(req.url || ""))) return (async () => { const apply = /[?&]apply=1/.test(String(req.url)); const st = getStore();
    // часы, записанные «одеждой» (Cartier Tank — слово tank как «майка»): категория — часы; «уточнить» из-за «нет размеров у одежды» снимаем
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, title, category, subcategory, variants, offers, hasPre, history" })).filter(p => p.category === "clothing" && /\bwatch(es)?\b/i.test(p.title || "") && !/strap|band/i.test(p.title || ""));
    const ch = L.map(p => { const o = { ...(p.offers || [])[0] }; const av = {}; for (const [k, a] of Object.entries(o.availability || {})) av[k] = { ...(a || {}), status: a && a.status === "ask" ? "online" : a && a.status }; o.availability = av; o.onlineOrder = Object.values(av).some(a => a.status === "online");
      return { id: p._id, set: { category: "watches", subcategory: null, offers: [o, ...(p.offers || []).slice(1)], hasPre: false, history: [...(p.history || []).slice(-49), { at: new Date().toISOString(), by: "Claude", action: "watch-cat" }] } }; });
    if (apply) for (let i = 0; i < ch.length; i += 100) await st.patchEach(ch.slice(i, i + 100));
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, found: L.length, sample: L.slice(0, 6).map(p => p.title) })); })();
  if (req.method === "GET" && /[?&]probe=seclist\b/.test(String(req.url || ""))) return (async () => { const q = String(req.url), sec = decodeURIComponent((q.match(/[?&]s=([^&]+)/) || [])[1] || ""), px = "product.manual." + ((q.match(/[?&]p=([a-z0-9]+)/) || [])[1] || "") + "-";
    const L = (await getStore().list("product", {}, { limit: 60000, fields: "_id, title, category, subcategory, overrides, status, webSections, createdAt" })).filter(p => p._id.startsWith(px) && (p.webSections || []).some(x => String(x).includes(sec)));
    const rows = L.map(p => [p._id.slice(px.length), p.overrides?.title || p.title, p.overrides?.category || p.category, p.overrides?.subcategory || p.subcategory, p.status]);
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ n: L.length, rows })); })();
  if (req.method === "GET" && /[?&]probe=bagfix\b/.test(String(req.url || ""))) return (async () => { const apply = /[?&]apply=1/.test(String(req.url)); const st = getStore(); const { bagSectionCategory } = await import("../lib/normalize.js");
    // вещи из разделов сумок: сумки, записанные «украшением / одеждой / шапкой / ароматом» (по словам описания), — снова сумки; ремни и косметички — в аксессуары
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, title, sourceTitle, orig, category, subcategory, overrides, webSections, history" })).filter(p => p._id.startsWith("product.manual."));
    const ch = []; for (const p of L) { if (p.overrides?.category) continue; const sec = (p.webSections || []).find(x => /handtaschen|\/taschen|\/bags|handbags|\/sacs|\/borse/i.test(x)); if (!sec) continue;
      let ot = ""; try { ot = JSON.parse(p.orig || "{}").title || ""; } catch {} const bc = bagSectionCategory([ot, p.title, p.sourceTitle].filter(Boolean).join(" "), sec);
      if (bc && (bc.category !== p.category || (bc.subcategory && bc.subcategory !== p.subcategory))) ch.push({ id: p._id, t: p.title, from: p.category + "/" + (p.subcategory || ""), to: bc.category + "/" + (bc.subcategory || ""), set: { category: bc.category, subcategory: bc.subcategory || (bc.category === p.category ? p.subcategory : null) } }); }
    if (apply) for (let i = 0; i < ch.length; i += 100) await st.patchEach(ch.slice(i, i + 100).map(x => ({ id: x.id, set: x.set })));
    const by = ch.reduce((a, x) => (a[x.from + "→" + x.to] = (a[x.from + "→" + x.to] || 0) + 1, a), {});
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, n: ch.length, by, sample: ch.filter(x => x.to.startsWith("acc")).slice(0, 30).map(x => x.t + " · " + x.to), odd: ch.filter(x => /shoes|gloves|hats|coats/.test(x.from)).slice(0, 25).map(x => x.t + " · " + x.from) })); })();
  if (req.method === "GET" && /[?&]probe=secdiff\b/.test(String(req.url || ""))) return (async () => { const q = String(req.url), px = "product.manual." + ((q.match(/[?&]p=([a-z0-9]+)/) || [])[1] || "") + "-", codes = decodeURIComponent((q.match(/[?&]c=([^&]+)/) || [])[1] || "").split(",").filter(Boolean);
    const ids = new Set((await getStore().list("product", {}, { limit: 60000, fields: "_id" })).filter(p => p._id.startsWith(px)).map(p => p._id.slice(px.length).toUpperCase())), arr = [...ids];
    const out = { n: codes.length, exact: 0, prefix: [], none: [] }; for (const c of codes) { if (ids.has(c)) out.exact++; else { const m = arr.filter(i => i.slice(0, 6) === c.slice(0, 6)); if (m.length) out.prefix.push(c + "→" + m.join("/")); else out.none.push(c); } }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(out)); })();
  // проверка раздела перед выставлением (только чтение): размеры, наличие, дубли, фото, цена
  if (req.method === "GET" && /[?&]probe=secaudit\b/.test(String(req.url || ""))) return (async () => { const q = String(req.url), sec = decodeURIComponent((q.match(/[?&]s=([^&]+)/) || [])[1] || ""), px = "product.manual." + ((q.match(/[?&]p=([a-z0-9]+)/) || [])[1] || "") + "-";
    const L = (await getStore().list("product", {}, { limit: 60000, fields: "_id, webSections, status, title, colors, sizes, variants, offers, sizeDebug, sourceUrl, category, gender, \"nIm\": count(images), \"im0\": images[0].url" })).filter(p => p._id.startsWith(px) && (p.webSections || []).some(x => String(x).includes(sec)));
    const R = { n: L.length, byStatus: {}, cat: {}, gender: {}, noSizes: [], allOut: [], someOut: 0, noStockRead: [], noPrice: [], fewImg: [], dupTitleColor: [], dupImg: [] }, tc = {}, im = {};
    for (const p of L) { R.byStatus[p.status] = (R.byStatus[p.status] || 0) + 1; R.cat[p.category] = (R.cat[p.category] || 0) + 1; R.gender[p.gender] = (R.gender[p.gender] || 0) + 1; const o = (p.offers || [])[0] || {}, av = o.availability || {}, id = p._id.slice(px.length).toUpperCase(), t = String(p.title || "").slice(0, 50);
      const vs = p.variants || [], on = vs.filter(v => (av[v._key] || {}).status === "online").length;
      if (!(p.sizes || []).length) R.noSizes.push(id + " " + t); else if (!on) R.allOut.push(id + " " + t + " [" + vs.map(v => v.size + ":" + ((av[v._key] || {}).status || "-")).join(" ") + "]"); else if (on < vs.length) R.someOut++;
      if (/nopanel|не прочитано|не отдаёт/i.test(String(p.sizeDebug || ""))) R.noStockRead.push(id);
      if (!o.boutique) R.noPrice.push(id); if ((p.nIm || 0) < 3) R.fewImg.push(id + ":" + (p.nIm || 0));
      const k = (t + "|" + ((p.colors || [])[0] || "")).toLowerCase(); (tc[k] = tc[k] || []).push(id); const ik = String(p.im0 || "").split("?")[0]; if (ik) (im[ik] = im[ik] || []).push(id); }
    R.dupTitleColor = Object.entries(tc).filter(([, v]) => v.length > 1).map(([k, v]) => k + " → " + v.join(",")).slice(0, 40); R.dupImg = Object.entries(im).filter(([, v]) => v.length > 1).map(([k, v]) => v.join(",") + " ← " + k.slice(-60)).slice(0, 40);
    ["noSizes", "allOut", "noStockRead", "noPrice", "fewImg"].forEach(k => { R[k + "N"] = R[k].length; R[k] = R[k].slice(0, 40); });
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(R, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=secids\b/.test(String(req.url || ""))) return (async () => { const sec = decodeURIComponent((String(req.url).match(/[?&]s=([^&]+)/) || [])[1] || ""), px = "product.manual." + ((String(req.url).match(/[?&]p=([a-z0-9]+)/) || [])[1] || "") + "-";
    const L = (await getStore().list("product", {}, { limit: 60000, fields: "_id, webSections, status, title" })).filter(p => p._id.startsWith(px));
    const inS = L.filter(p => (p.webSections || []).some(x => String(x).includes(sec)));
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ all: L.length, inSec: inS.length, byStatus: inS.reduce((a, p) => (a[p.status] = (a[p.status] || 0) + 1, a), {}), ids: L.map(p => p._id.slice(px.length).toUpperCase()) })); })();
  if (req.method === "GET" && /[?&]probe=cartfix\b/.test(String(req.url || ""))) return (async () => { const apply = /[?&]apply=1/.test(String(req.url)); const st = getStore();
    // Cartier: кнопка до v204 сравнивала «CRB6048617» с нашим «B6048617» и отмечала вещи раздела «продано» — возвращаем «в наличии» (следующий прогон уточнит)
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, history, variants, offers, status, title" })).filter(p => p._id.startsWith("product.manual.cartier-") && (p.history || []).slice(-1)[0]?.action === "web-gone");
    const ch = L.map(p => { const o = { ...(p.offers || [])[0] }; o.availability = Object.fromEntries((p.variants || []).map(v => [v._key, { status: "online", price: null }])); o.onlineOrder = true; return { id: p._id, set: { offers: [o, ...(p.offers || []).slice(1)], history: [...(p.history || []).slice(-49), { at: new Date().toISOString(), by: "Claude", action: "cartier-ungone" }] } }; });
    if (apply) for (let i = 0; i < ch.length; i += 100) await st.patchEach(ch.slice(i, i + 100));
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, found: L.length, published: L.filter(p => p.status === "published").length, sample: L.slice(0, 8).map(p => p.title) })); })();
  if (req.method === "GET" && /[?&]probe=pdoc\b/.test(String(req.url || ""))) return (async () => { const id = decodeURIComponent((String(req.url).match(/[?&]id=([^&]+)/) || [])[1] || ""); const p = await getStore().get(id); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(p ? { status: p.status, sizes: p.sizes, sizeDebug: p.sizeDebug, hasPre: p.hasPre, variants: (p.variants || []).map(v => ({ k: v._key, size: v.size })), offers: (p.offers || []).map(o => ({ onlineOrder: o.onlineOrder, availability: o.availability, stockAt: o.stockAt, checkedAt: o.checkedAt, boutique: o.boutique })), history: (p.history || []).slice(-5) } : null, null, 1)); })();
  // тексты витрины (баннеры, сторис, новости, подборки, объявление) — список для перевода на украинский; &apply=1 — записать перевод из lib/cmsuk.js
  if (req.method === "GET" && /[?&]probe=cmstext\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), { KINDS, listItems } = await import("../lib/cms.js"); const apply = /[?&]apply=1\b/.test(String(req.url || "")); let UK = {}; try { UK = (await import("../lib/cmsuk.js")).UK; } catch {}
    const CY = /[А-Яа-яЁё]/, out = [], changed = []; const tr = v => typeof v === "string" && UK[v.trim()] ? UK[v.trim()] : v;
    const walk = (o, path, doc, sets) => { if (typeof o === "string") { if (CY.test(o) && !/^(https?:|\/)/.test(o)) { out.push([doc._id, path, o]); const t = tr(o); if (t !== o) sets.push([path, t]); } return; } if (Array.isArray(o)) o.forEach((x, i) => walk(x, path + "." + i, doc, sets)); else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { if (/^(_|created|updated|order|active|from|to|kind|image|img|ids|value|rule|places|aud|theme|action)/.test(k) && k !== "action") continue; walk(v, path ? path + "." + k : k, doc, sets); } };
    const setPath = (o, path, v) => { const ks = path.split("."); let x = o; for (let i = 0; i < ks.length - 1; i++) x = x[ks[i]]; x[ks[ks.length - 1]] = v; };
    for (const k of KINDS) for (const d of await listItems(st, k)) { const sets = []; walk(d, "", d, sets); if (apply && sets.length) { const nd = JSON.parse(JSON.stringify(d)); sets.forEach(([p, v]) => setPath(nd, p, v)); await st.put({ ...nd, updatedAt: new Date().toISOString(), updatedBy: "uk-translate" }); changed.push([d._id, sets.length]); } }
    const site = await st.get("settings.site"); if (site) { const sets = []; walk({ announce: site.announce, contacts: site.contacts }, "", site, sets); if (apply && sets.length) { const nd = JSON.parse(JSON.stringify(site)); sets.forEach(([p, v]) => setPath(nd, p, v)); await st.put(nd); changed.push(["settings.site", sets.length]); } }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ changed, texts: out }, null, 1)); })();
  // обложка коллекции = первое фото выбранного товара (по просьбе владельца): &c=<id коллекции>&p=<id товара>
  if (req.method === "GET" && /[?&]probe=collcover\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), q = req.query || {}; const c = await st.get("collection." + String(q.c || "")), pr = await st.get(String(q.p || "")); const img = pr?.images?.[0]?.url || null;
    if (c && img) await st.put({ ...c, cover: img, updatedAt: new Date().toISOString(), updatedBy: "owner-cover" });
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ ok: !!(c && img), cover: img, title: c?.title || null })); })();
  // проверка домена: какой сертификат отдаёт trendburo.com.ua (и www) — с сервера Vercel, без кеша DNS устройства
  if (req.method === "GET" && /[?&]probe=domchk\b/.test(String(req.url || ""))) return (async () => { const tls = await import("node:tls"), dns = await import("node:dns"); const out = {};
    for (const h of ["trendburo.com.ua", "www.trendburo.com.ua"]) { try { out[h] = { a: await dns.promises.resolve4(h).catch(e => e.code) }; out[h].cert = await new Promise(ok => { const so = tls.connect({ host: h, port: 443, servername: h, timeout: 8000 }, () => { const c = so.getPeerCertificate(); ok({ authorized: so.authorized, err: so.authorizationError || null, cn: c?.subject?.CN, alt: c?.subjectaltname, issuer: c?.issuer?.O, from: c?.valid_from }); so.end(); }); so.on("error", e => ok({ error: e.code || e.message })); so.on("timeout", () => { ok({ error: "timeout" }); so.destroy(); }); }); } catch (e) { out[h] = String(e.message); } }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(out, null, 1)); })();
  // предпросмотр цен Louis Vuitton по новому правилу (+12% сумки до 1500 € и прочее до 500 €) — только чтение, ничего не меняет
  if (req.method === "GET" && /[?&]probe=lvprice\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), { computePricing } = await import("../lib/publish.js"), { pricingConfig } = await import("../lib/reprice.js"); const cfg = await pricingConfig(st);
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, status, brand, title, category, overrides, offers, pricing, sourceUrl, materials, description" })).filter(p => /louis vuitton/i.test(p.overrides?.brand || p.brand || ""));
    const ch = []; for (const p of L) { const n = computePricing(p, cfg); if ((n.ua ?? null) !== (p.pricing?.ua ?? null)) ch.push({ t: p.overrides?.title || p.title, cat: p.overrides?.category || p.category, pub: p.status === "published", boutique: n.boutique, before: p.pricing?.ua ?? null, after: n.ua }); }
    const by = ch.reduce((a, x) => { const k = (x.cat || "other") + (x.pub ? " · на витрине" : " · скрытые"); a[k] = (a[k] || 0) + 1; return a; }, {});
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ total: L.length, changed: ch.length, by, sample: ch.slice(0, 40) }, null, 1)); })();
  // брелоки (charms) и свитера (crewneck), записанные обувью/сумками, — по предмету в названии; &apply=1 — записать
  if (req.method === "GET" && /[?&]probe=objfix\b/.test(String(req.url || ""))) return (async () => { const apply = /[?&]apply=1/.test(String(req.url)); const st = getStore(), { objCategory } = await import("../lib/normalize.js");
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, title, category, subcategory, overrides" })).filter(p => !p.overrides?.category && /charm|crewneck|turtleneck|keychain|anh[aä]nger/i.test(p.title || ""));
    const ch = []; for (const p of L) { const c = objCategory(p.title); if (c && c !== p.category) ch.push({ id: p._id, t: p.title, from: p.category, to: c }); }
    if (apply) await st.patchEach(ch.map(x => ({ id: x.id, set: { category: x.to, subcategory: null } })));
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, n: ch.length, items: ch.slice(0, 60) }, null, 1)); })();
  // аксессуары бренда (по просьбе владельца): список; &hide=id,id — снять с витрины; &bags=id,id — перенести в сумки (как правка в админке)
  if (req.method === "GET" && /[?&]probe=brandacc\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), q = req.query || {}, { setStatus, saveOverrides } = await import("../lib/publish.js"); const br = String(q.b || "louis vuitton").toLowerCase();
    const ids = k => String(q[k] || "").split(",").map(x => x.trim()).filter(x => /^product\.[\w.:-]+$/.test(x)).slice(0, 50); const done = {};
    if (ids("hide").length) done.hidden = await setStatus(st, ids("hide"), "hidden", "owner-request");
    for (const id of ids("bags")) { try { await saveOverrides(st, id, { category: "bags", subcategory: null }, "owner-request"); (done.bags = done.bags || []).push(id); } catch (e) { (done.err = done.err || []).push(id + ": " + e.message); } }
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, status, brand, title, category, subcategory, overrides, pricing, gender" })).filter(p => (p.overrides?.brand || p.brand || "").toLowerCase() === br && (p.overrides?.category || p.category) === "accessories" && p.status === "published");
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ done, n: L.length, items: L.map(p => ({ id: p._id, t: p.overrides?.title || p.title, sub: p.overrides?.subcategory || p.subcategory, g: p.overrides?.gender || p.gender, ua: p.pricing?.ua })) }, null, 1)); })();
  // Louis Vuitton: предложение по категориям (сумки в аксессуарах, косметички в ароматах, ремни в украшениях…) — только просмотр; &apply=1 — записать (после согласования с владельцем)
  // Stone Island: первый прогон (v206) не сохранил ни одной вещи (валюта «N/A»), но раздел отметился «пройден целиком» — иначе следующий прогон принял бы все вещи за новинки бренда и выставил на витрину. Снимаем отметку (только stoneisland.com, по ?apply=1)
  // Stone Island: обложка — кадр плитки раздела (768 px AVIF) → тот же кадр в полном размере из галереи; мелкую плитку убираем. Только stoneisland, по ?apply=1
  // Stone Island: наличие по размерам у нас — для сверки с сайтом (только чтение)
  // OPTIX: закрыть доступ всем (владелец, 15.11): «открыт» → «заявка ждёт» (без сообщений клиентам; открыть снова — в админке). По ?apply=1
  if (req.method === "GET" && /[?&]probe=optixwho\b/.test(String(req.url || ""))) return (async () => { const { getSite } = await import("../lib/cms.js"); const st = getStore(); const cs = await st.list("customer", {}, { limit: 10000, fields: "_id, optix, staff, tg, profile, lastSeen" }).catch(() => []);
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ openAll: !!(await getSite(st)).optix?.open, staff: cs.filter(c => c.staff).map(c => [(c.profile && c.profile.name) || (c.tg && c.tg.name), c.optix && c.optix.st, c.lastSeen]), withOptix: cs.filter(c => c.optix && c.optix.st).map(c => [(c.profile && c.profile.name) || (c.tg && c.tg.name), c.optix.st, c.lastSeen]).slice(0, 40), recent: cs.filter(c => c.lastSeen && Date.now() - Date.parse(c.lastSeen) < 3 * 36e5).map(c => [(c.profile && c.profile.name) || (c.tg && c.tg.name), c.staff ? "staff" : "", c.optix && c.optix.st, c.lastSeen]) }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=optixclose\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), apply = /[?&]apply=1\b/.test(String(req.url)), now = new Date().toISOString();
    const cs = (await st.list("customer", {}, { limit: 10000, fields: "_id, optix, tg, profile" }).catch(() => [])).filter(c => c.optix && c.optix.st === "ok");
    if (apply) for (const c of cs) await st.patchMany([c._id], { optix: { ...c.optix, st: "pending", closedAt: now, wasOk: true } });
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, n: cs.length, who: cs.map(c => (c.profile && c.profile.name) || (c.tg && (c.tg.username || c.tg.name)) || c._id).slice(0, 50) }, null, 1)); })();
  // Stone Island: размер распродался на сайте после прогона — ставим «уточнить наличие» (только stoneisland, ?id=…&size=…&apply=1)
  if (req.method === "GET" && /[?&]probe=sisz\b/.test(String(req.url || ""))) return (async () => { const q = String(req.url), id = decodeURIComponent((q.match(/[?&]id=([^&]+)/) || [])[1] || ""), size = decodeURIComponent((q.match(/[?&]size=([^&]+)/) || [])[1] || ""), apply = /[?&]apply=1\b/.test(q);
    if (!/^product\.manual\.stoneisland-[a-z0-9]+$/.test(id) || !size) { res.statusCode = 400; return res.end("bad"); } const st = getStore(), d = await st.get(id), v = d && (d.variants || []).find(x => x.size === size), av = d && ((d.offers || [])[0] || {}).availability;
    const before = v && av && av[v._key] ? av[v._key].status : null; if (apply && before === "online") { av[v._key].status = "ask"; delete d._rev; delete d._createdAt; delete d._updatedAt; await st.put(d); }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ id, size, before, apply })); })();
  // Stone Island: вещи одного размера («UN») — размер не показываем (владелец, 15.11). Наличие не меняем. По ?apply=1
  if (req.method === "GET" && /[?&]probe=sione\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), apply = /[?&]apply=1\b/.test(String(req.url));
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, sizes" }).catch(() => [])).filter(p => /^product\.manual\.stoneisland-/.test(p._id) && (p.sizes || []).length === 1 && /^(UN|TU|OS|U|ONE ?SIZE|NO ?SIZE)$/i.test(p.sizes[0]));
    if (apply) for (const x of L) { const d = await st.get(x._id); d.sizes = []; d.variants = (d.variants || []).map(v => ({ ...v, size: null })); delete d._rev; delete d._createdAt; delete d._updatedAt; await st.put(d); }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, n: L.length, ids: L.map(x => x._id.slice(26)).slice(0, 60) })); })();
  if (req.method === "GET" && /[?&]probe=sistock\b/.test(String(req.url || ""))) return (async () => { const L = await getStore().list("product", {}, { limit: 30000, fields: "_id, status, sizes, variants, offers, sourceUrl" }).catch(() => []);
    const ids = L.filter(x => /^product\.manual\.stoneisland-/.test(x._id)).map(x => x._id), full = []; for (let i = 0; i < ids.length; i += 20) full.push(...(await Promise.all(ids.slice(i, i + 20).map(id => getStore().get(id)))).filter(Boolean)); const out = full.map(p => { const av = ((p.offers || [])[0] || {}).availability || {}; return { u: (String(p.sourceUrl || "").match(/-([A-Z0-9]{14,30})\.html/i) || [])[1] || p._id, st: p.status, s: (p.variants || []).map(v => v.size + ":" + ((av[v._key] || {}).status === "online" ? 1 : 0)).join(" ") }; });
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ out, pad: /[?&]pad=1/.test(String(req.url)) ? " ".repeat(120000) : "" })); })();
  // Stone Island: подборки — только настоящие коллекции (Neuheiten, Ghost, Stellina, Denim Research, Holiday Gifting); разделы-категории выключить; всё «для нього». По ?apply=1
  if (req.method === "GET" && /[?&]probe=sicoll\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), apply = /[?&]apply=1\b/.test(String(req.url)), { isCollection } = await import("../lib/collections.js");
    const L = (await st.list("collection", {}, { limit: 2000 }).catch(() => [])).filter(c => /stoneisland/.test(String(c.section || c._id))), out = [];
    for (const c of L) { const real = isCollection(c.title, c.url || c.section), set = { brand: "Stone Island" };
      if (!real) set.on = false; else { if (c.g !== "k") set.g = "m"; if (c.kind === "new") set.title = "Новинки Stone Island · для нього"; else if (c.kind === "gift") set.title = "Подарунки Stone Island · для нього"; else if (!c.edited && c.title === String(c.title).toUpperCase()) set.title = String(c.title).replace(/^STONE ISLAND\s+/i, "").toLowerCase().replace(/\b[a-z]/g, m => m.toUpperCase()); }
      out.push({ id: c._id.slice(11), t: c.title, real, on: c.on, set }); if (apply) await st.patchMany([c._id], set); }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, out }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=sicover\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), apply = /[?&]apply=1\b/.test(String(req.url)); const L = await st.list("product", {}, { limit: 30000, fields: "_id, status, images" }).catch(() => []);
    const hi = id => ({ url: `https://stoneisland-cdn.thron.com/delivery/public/image/stoneisland/${id}/ppk73x/std/0x0/${id}.jpg` }); let n = 0, same = 0; const ex = [];
    for (const p of L.filter(x => /^product\.manual\.stoneisland-/.test(x._id))) { const im = p.images || [], t0 = im[0] && String(im[0].url || "").match(/\/image\/stoneisland\/([A-Z0-9]+)_([A-Z0-9]{1,2})\/ppk73x\/std\/(\d+x\d+)\//i); if (!t0 || (t0[2] === "F" && t0[3] === "0x0")) { same++; continue; } const t = [0, t0[1] + "_F"]; /* обложка — кадр _F (вещь без модели на сером фоне, как на плитке сайта) */
      const k = im.findIndex((x, i) => i > 0 && String(x.url || "").includes("/" + t[1] + "/ppk73x/std/0x0/")), small = t0[3] !== "0x0", nim = k > 0 ? [im[k], ...im.filter((x, i) => i !== k && !(i === 0 && small))] : [{ ...im[0], ...hi(t[1]), sourceUrl: hi(t[1]).url }, ...(small ? im.slice(1) : im)]; /* мелкую плитку убираем, кадр галереи (0x0) оставляем на своём месте */ const VO = "FRABCDEGHIJ", vo = x => { const m = String(x.url || "").match(/_([A-Z0-9]{1,2})\/ppk73x\//i); const i = m ? VO.indexOf(m[1].toUpperCase()) : -1; return i < 0 ? 99 : i; }; nim.sort((a, b) => vo(a) - vo(b)); /* порядок как в галерее сайта: F, R, A, B, C, D… */
      n++; if (ex.length < 3) ex.push({ id: p._id, st: p.status, from: im[0].url.slice(-80), to: nim[0].url.slice(-60), was: im.length, now: nim.length });
      if (apply) { const d = await st.get(p._id); d.images = nim; delete d._rev; delete d._createdAt; delete d._updatedAt; await st.put(d); } }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, fix: n, ok: same, ex }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=sireset\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), apply = /[?&]apply=1\b/.test(String(req.url)), d = await st.get("settings.webSections"), L = (d && d.list) || {};
    const ks = Object.keys(L).filter(k => /^stoneisland_com_/.test(k)), before = ks.map(k => ({ k, complete: !!L[k].complete, completeAt: L[k].completeAt || null, found: L[k].found, inSection: L[k].inSection }));
    if (apply && ks.length) { ks.forEach(k => { L[k].complete = false; L[k].completeAt = null; }); delete d._rev; delete d._createdAt; delete d._updatedAt; await st.put(d); }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, before }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=lvcat\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), apply = /[?&]apply=1/.test(String(req.url)), { lvCategory } = await import("../lib/normalize.js"), { saveOverrides } = await import("../lib/publish.js");
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, status, brand, title, category, subcategory, overrides, gender" })).filter(p => /louis vuitton/i.test(p.overrides?.brand || p.brand || "") && p.status !== "archived");
    const ch = []; for (const p of L) { const t = p.overrides?.title || p.title || "", cur = p.overrides?.category || p.category, curS = p.overrides?.subcategory || p.subcategory || null; const r = lvCategory(t, cur); if (r && (r.category !== cur || (r.subcategory && r.subcategory !== curS))) ch.push({ id: p._id, t, pub: p.status === "published", g: p.overrides?.gender || p.gender, from: cur + (curS ? "/" + curS : ""), to: r.category + (r.subcategory ? "/" + r.subcategory : "") }); }
    const groups = {}; for (const x of ch) { const k = x.from + " → " + x.to; (groups[k] = groups[k] || { n: 0, titles: {} }).n++; groups[k].titles[x.t] = (groups[k].titles[x.t] || 0) + 1; }
    let done = 0; if (apply) for (const x of ch) { const [c, s2] = x.to.split("/"); try { await saveOverrides(st, x.id, { category: c, subcategory: s2 || null }, "lv-categories"); done++; } catch {} }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, total: L.length, byStatus: L.reduce((a, p) => (a[p.status || "?"] = (a[p.status || "?"] || 0) + 1, a), {}), changes: ch.length, changesOnSite: ch.filter(x => x.pub).length, done, groups }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=site\b/.test(String(req.url || ""))) return (async () => { const { getSite } = await import("../lib/cms.js"); const st = getStore(); const raw = await st.get("settings.site"); let cached = null; try { const d = await st.get("settings.catcache1"); cached = JSON.parse(gunzipSync(Buffer.from(d.gz, "base64")).toString("utf8")).content?.site?.contacts || null; } catch {} res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ saved: raw?.contacts || null, clean: (await getSite(st)).contacts, cached }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=catcache\b/.test(String(req.url || ""))) return (async () => { const out = {}; for (const k of [0, 1]) { try { const d = await getStore().get("settings.catcache" + k); if (!d) { out[k] = null; continue; } const { gunzipSync } = await import("node:zlib"); const j = JSON.parse(gunzipSync(Buffer.from(d.gz, "base64")).toString("utf8")); out[k] = { at: d.at, gen: j.generatedAt, n: (j.products || []).length, colls: (j.collections || []).slice(0, 3).map(c => [c.title, c.cover]) }; } catch (e) { out[k] = String(e.message).slice(0, 100); } } res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=newbrand\b/.test(String(req.url || ""))) return (async () => { const q = String(req.url), b = decodeURIComponent((q.match(/[?&]b=([a-z0-9]{2,20})/) || [])[1] || ""), keep = new Set(decodeURIComponent((q.match(/[?&]keep=([^&]*)/) || [])[1] || "").split(",").filter(Boolean).map(x => "product.manual." + b + "-" + x.toLowerCase())), apply = /[?&]apply=1\b/.test(q);
    const st = getStore(); const L = b ? (await st.list("product", {}, { limit: 60000, fields: "_id, title, overrides, history" })).filter(p => p._id.startsWith("product.manual." + b + "-") && p.overrides?.isNew === "on" && !keep.has(p._id) && !(p.history || []).some(h => h && h.field === "isNew")) : [];
    if (apply && L.length) await st.patchEach(L.map(p => { const o = { ...p.overrides }; delete o.isNew; delete o.newUntil; return { id: p._id, set: { overrides: o } }; }));
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ apply, cleared: L.length, kept: [...keep] })); })();
  if (req.method === "GET" && /[?&]probe=deleted\b/.test(String(req.url || ""))) return (async () => { const q = decodeURIComponent((String(req.url).match(/[?&]q=([^&]+)/) || [])[1] || ""); const d = await getStore().get("settings.deleted"); const ids = ((d && d.ids) || []).filter(x => !q || x.includes(q)); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ n: ids.length, ids: ids.slice(0, 200) })); })();
  if (req.method === "GET" && /[?&]probe=bprice\b/.test(String(req.url || ""))) return (async () => { const px = "product.manual." + ((String(req.url).match(/[?&]p=([a-z0-9]+)/) || [])[1] || "") + "-", st = getStore(); const pv = await st.get("settings.priceVer");
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, status, title, category, offers, pricing" })).filter(p => p._id.startsWith(px)); const rows = L.map(p => { const b = ((p.offers || [])[0] || {}).boutique, ua = p.pricing && (p.pricing.ua ?? p.pricing.final ?? (p.pricing.regions && p.pricing.regions.ua && p.pricing.regions.ua.final)); return { b, ua, rule: p.pricing && p.pricing.rule, t: String(p.title || "").slice(0, 40), c: p.category }; });
    const bad = rows.filter(r => r.b > 0 && r.ua > 0 && Math.abs(r.ua - Math.ceil(Math.max(r.b * 1.1, r.b + 40) / 5) * 5) > 5);
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ priceVer: pv && pv.v, n: rows.length, noPrice: rows.filter(r => !(r.ua > 0)).length, offRule: bad.length, offEx: bad.slice(0, 8), sample: rows.filter((r, i) => i % Math.max(1, Math.floor(rows.length / 12)) === 0).slice(0, 12), pricingKeys: L[0] && L[0].pricing ? Object.keys(L[0].pricing) : null }, null, 1)); })();
  // пересчёт цен у скрытых вещей одного бренда по текущим правилам (опубликованные не трогаем). По ?apply=1
  if (req.method === "GET" && /[?&]probe=breprice\b/.test(String(req.url || ""))) return (async () => { const px = "product.manual." + ((String(req.url).match(/[?&]p=([a-z0-9]+)/) || [])[1] || "x") + "-", apply = /[?&]apply=1\b/.test(String(req.url)), st = getStore(), { computePricing } = await import("../lib/publish.js"), { pricingConfig } = await import("../lib/reprice.js").catch(() => ({})), cfg = pricingConfig ? await pricingConfig(st) : null;
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, status, brand, title, category, overrides, offers, pricing, sourceUrl, materials, description" })).filter(p => p._id.startsWith(px) && (p.status !== "published" || /[?&]pub=1\b/.test(String(req.url)))), patches = [], ex = [];
    for (const p of L) { const n = computePricing(p, cfg); if (n.ua != null && (n.ua !== p.pricing?.ua || n.eu !== p.pricing?.eu)) { patches.push({ id: p._id, set: { pricing: { ...(p.pricing || {}), ...n } } }); if (ex.length < 12) ex.push({ t: String(p.title).slice(0, 40), b: n.boutique, before: p.pricing?.ua, after: n.ua, rule: n.rule }); } }
    if (apply) await st.patchEach(patches); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, n: L.length, change: patches.length, ex }, null, 1)); })();
  // Paris Texas: старые скрытые карточки, у которых к артикулу прилип размер (…MORO35) — удалить (владелец, 16.11). Только incoming. По ?apply=1
  if (req.method === "GET" && /[?&]probe=ptclean\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), apply = /[?&]apply=1\b/.test(String(req.url));
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, status, title" })).filter(p => /^product\.manual\.paristexasbr-px.+\d{2}(5)?$/.test(p._id) && p.status === "incoming");
    if (apply) for (const p of L) await st.del(p._id); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, n: L.length, ids: L.map(p => p._id.slice(15)).slice(0, 50) })); })();
  // Paris Texas: артикул из адреса (PX…X…), английские названия, женское, обувь. Только скрытые. По ?apply=1 (владелец, 17.11)
  if (req.method === "GET" && /[?&]probe=ptfix\b/.test(String(req.url || ""))) return (async () => { const { ptFix } = await import("../lib/ptfix.js"); const r = await ptFix(getStore(), { apply: /[?&]apply=1\b/.test(String(req.url)) }); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(r, null, 1)); })();
  // «Що нового»: текст от владельца (17.11) — Stone Island для него; неделя. По ?apply=1
  if (req.method === "GET" && /[?&]probe=wnset\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), { cleanSite } = await import("../lib/cms.js"), apply = /[?&]apply=1\b/.test(String(req.url));
    const n = (await st.list("product", {}, { limit: 60000, fields: "_id, status, gender" })).filter(p => p._id.startsWith("product.manual.stoneisland-") && p.status === "published").length;
    const cur = (await st.get("settings.site")) || {}, wn = { on: true, from: "2026-11-17", until: "2026-11-24", items: [{ t: "Stone Island", s: "повна чоловіча колекція, " + n + " речей", b: "Stone Island" }] };
    if (apply) await st.put({ ...cur, _id: "settings.site", _type: "settings", whatsnew: cleanSite({ ...cur, whatsnew: wn }).whatsnew });
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, wn }, null, 1)); })();
  // Paris Texas: опубликовать все скрытые (владелец, 17.11) и добавить в «Що нового». По ?apply=1
  if (req.method === "GET" && /[?&]probe=ptpub\b/.test(String(req.url || ""))) return (async () => { const POZ = n => n + (n % 10 === 1 && n % 100 !== 11 ? " позиція" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? " позиції" : " позицій"), st = getStore(), { setStatus } = await import("../lib/publish.js"), { cleanSite } = await import("../lib/cms.js"), apply = /[?&]apply=1\b/.test(String(req.url));
    const L = (await st.list("product", {}, { limit: 60000, fields: "_id, status, pricing" })).filter(p => p._id.startsWith("product.manual.paristexasbr-") && p.status === "incoming");
    const noPrice = L.filter(p => !(p.pricing && (p.pricing.ua > 0 || p.pricing.final > 0))).length;
    if (apply) { if (L.length) await setStatus(st, L.map(p => p._id), "published", "Claude (по слову владельца)");
      const cur = (await st.get("settings.site")) || {}, w = cur.whatsnew || { on: true, from: "2026-11-17", until: "2026-11-24", items: [] };
      const si = (await st.list("product", {}, { limit: 60000, fields: "_id, status" })).filter(p => p._id.startsWith("product.manual.stoneisland-") && p.status === "published").length;
      await st.put({ ...cur, _id: "settings.site", _type: "settings", whatsnew: cleanSite({ ...cur, whatsnew: { ...w, items: [{ t: "Stone Island", s: "додано повну чоловічу колекцію, " + POZ(si), b: "Stone Island" }, { t: "Paris Texas", s: "додано новий бренд — жіноче взуття, " + POZ((await st.list("product", {}, { limit: 60000, fields: "_id, status" })).filter(p => p._id.startsWith("product.manual.paristexasbr-") && p.status === "published").length), b: "Paris Texas" }] } }).whatsnew }); }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, n: L.length, noPrice })); })();
  if (req.method === "GET" && /[?&]probe=wnget\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), { getSite } = await import("../lib/cms.js"), { gunzipSync } = await import("node:zlib"); const raw = await st.get("settings.site"); const out = { raw: raw && raw.whatsnew, clean: (await getSite(st)).whatsnew };
    for (const k of [0, 1]) { try { const c = await st.get("settings.catcache" + k); const b = c && c.gz ? JSON.parse(gunzipSync(Buffer.from(c.gz, "base64")).toString("utf8")) : null; out["cache" + k] = { at: c && c.at, wn: b && b.content && b.content.site && b.content.site.whatsnew }; } catch (e) { out["cache" + k] = String(e.message).slice(0, 80); } }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(out, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=catsize\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), { gunzipSync } = await import("node:zlib"); const out = {};
    for (const k of [1, 2]) { const c = await st.get("settings.catcache" + k); const raw = c && c.gz ? gunzipSync(Buffer.from(c.gz, "base64")).toString("utf8") : ""; const j = raw ? JSON.parse(raw) : null; const P = (j && j.products) || [];
      const keys = {}; for (const p of P) for (const [kk, v] of Object.entries(p)) keys[kk] = (keys[kk] || 0) + JSON.stringify(v).length;
      out["c" + k] = { at: c && c.at, gzKB: Math.round((c?.gz?.length || 0) * 0.75 / 1024), rawKB: Math.round(raw.length / 1024), products: P.length, colls: (j?.collections || []).length, collKB: Math.round(JSON.stringify(j?.collections || []).length / 1024), contentKB: Math.round(JSON.stringify(j?.content || {}).length / 1024), topKeysKB: Object.fromEntries(Object.entries(keys).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([a, b]) => [a, Math.round(b / 1024)])), sample: P[0] }; }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(out, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=ptimg\b/.test(String(req.url || ""))) return (async () => { const { ptImgs } = await import("../lib/ptfix.js"); const r = await ptImgs(getStore(), { apply: /[?&]apply=1\b/.test(String(req.url)) }); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(r, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=catdump\b/.test(String(req.url || ""))) return (async () => { const { catalogBodyFor } = await import("./catalog.js"); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); res.end(await catalogBodyFor(2)); })();
  if (req.method === "GET" && /[?&]probe=srfix\b/.test(String(req.url || ""))) return (async () => { const S = await import("../lib/srfix.js"), u = String(req.url), ap = /[?&]apply=1\b/.test(u), q = new URL(u, "http://x").searchParams; const r = q.get("qa") ? await S.qaReport(getStore(), { brand: q.get("qa") === "1" ? "" : q.get("qa") }) : q.get("bvimg") ? await S.bvImgFix(getStore(), { apply: ap }) : q.get("yspuffer") ? await S.ysPufferFix(getStore(), { apply: ap }) : q.get("twins") ? await S.hiddenTwins(getStore(), { apply: ap, brand: q.get("twins") }) : q.get("alldups") ? await S.allDups(getStore(), q.get("alldups"), { apply: ap, pubs: q.get("pubs") === "1" }) : q.get("dups") ? await S.brandDups(getStore(), q.get("dups"), { apply: ap, onlyNew: q.get("onlynew") === "1" }) : q.get("fams") ? await S.brandFams(getStore(), q.get("fams")) : q.get("find") ? await S.findBrand(getStore(), q.get("find"), q.get("re")) : q.get("dropsm") ? await S.dropSmallCopies(getStore(), q.get("dropsm"), { apply: ap }) : q.get("bsizes") ? await S.sizesByBrand(getStore(), q.get("bsizes")) : q.get("setcat") ? await S.brandSetCat(getStore(), q.get("setcat"), q.get("re"), q.get("cat"), { apply: ap, from: q.get("from") || "" }) : q.get("srsizes") ? await S.srSizes(getStore()) : q.get("avail") ? await S.srSetAvail(getStore(), q.get("avail"), { apply: ap, miss: q.get("miss") || "out" }) : q.get("sample") ? await S.brandSample(getStore(), q.get("sample")) : q.get("shsync") ? await S.shopifySync(getStore(), { from: Number(q.get("from")) || 0, n: Number(q.get("n")) || 150, apply: ap }) : q.get("lvcolor") ? await S.lvColors(getStore(), { apply: ap }): q.get("hist") ? await S.statusHist(getStore(), q.get("hist").split(",")): q.get("lvfix") ? await S.lvFix(getStore(), { apply: ap }): q.get("skudups") ? await S.skuDups(getStore(), q.get("skudups"), { apply: ap }): q.get("audit") ? await S.brandAudit(getStore(), q.get("audit")) : q.get("srcoll") ? await S.srColl(getStore(), { apply: ap }) : q.get("srplan") ? await S.srPlan(getStore()) : q.get("act") ? await S.srAct(getStore(), q.get("act"), q.get("ids"), { apply: ap }) : q.get("pub") ? await S.pubBrand(getStore(), q.get("pub"), { apply: ap }) : q.get("wn") ? await S.wnAdd(getStore(), q.get("wn"), q.get("text"), { apply: ap, from: q.get("from") || "", until: q.get("until") || "" }) : q.get("inclist") ? await S.incList(getStore(), q.get("inclist")) : q.get("kidsfix") ? await S.kidsFix(getStore(), q.get("kidsfix"), { apply: ap }) : q.get("srdup") ? await S.srDup(getStore()) : q.get("reprice") ? await S.brandReprice(getStore(), q.get("reprice"), { apply: ap, onlyRule: q.get("rule") || "" }) : q.get("brands") ? await S.brandList(getStore(), q.get("brands")) : q.get("merge") ? await S.brandMerge(getStore(), q.get("merge"), q.get("to"), { apply: ap }) : q.get("inc") ? await S.incomingStat(getStore()) : q.get("brand") ? await S.urlsByBrand(getStore(), q.get("brand"), q.get("st")) : q.get("g") ? await S.brandGender(getStore(), q.get("b"), q.get("g"), { apply: ap }) : q.get("urls") ? await S.srUrls(getStore(), q.get("b") || "sr") : q.get("set") ? await S.srSetCover(getStore(), q.get("set"), { apply: ap }) : await S.srFix(getStore(), { apply: ap, dump: q.get("dump") === "1" }); if (q.get("js")) { res.setHeader("Content-Type", "application/javascript; charset=utf-8"); return res.end("window." + (q.get("js").replace(/[^a-zA-Z]/g, "") || "tbR") + "=" + JSON.stringify(r) + ";"); } res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(r, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=catwarm\b/.test(String(req.url || ""))) return (async () => { const t0 = Date.now(), { warmCatalog } = await import("./catalog.js"); let len = 0, err = null; try { len = await warmCatalog(2); } catch (e) { err = String(e.message).slice(0, 120); } res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ kb: Math.round(len / 1024), ms: Date.now() - t0, err })); })();
  // Amina Muaddi: 25 вещей пришли с одним фото — галерея со страниц бренда (сервер фото не скачивает — показываем по ссылке магазина). По ?apply=1
  if (req.method === "GET" && /[?&]probe=amimg\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), M = (await import("../lib/amimg.json", { with: { type: "json" } })).default, apply = /[?&]apply=1\b/.test(String(req.url));
    const docs = await st.getMany(Object.keys(M)), out = [];
    for (const d of docs.filter(Boolean)) { const L = M[d._id]; if ((d.images || []).length >= L.length) continue; out.push(d._id.slice(27) + ": " + (d.images || []).length + " → " + L.length); if (apply) await st.patchEach([{ id: d._id, set: { images: L.map(u => ({ url: u, sourceUrl: u, rights: "link" })), imgVer: 2 } }]); }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ apply, found: docs.filter(Boolean).length, fix: out }, null, 1)); })();
  // добірки: кто создал, кому (заметка), что выбрали (только чтение)
  if (req.method === "GET" && /[?&]probe=sels\b/.test(String(req.url || ""))) return (async () => { const st = getStore(); const L = (await st.list("selection", {}, { limit: 500 }).catch(() => [])).sort((a, b) => String(b._createdAt || b.at || "").localeCompare(String(a._createdAt || a.at || ""))).slice(0, 25);
    const names = {}; for (const d of L) if (d.by && !names[d.by]) { const c = await st.get("customer." + d.by).catch(() => null); names[d.by] = (c && ((c.profile && c.profile.name) || (c.tg && (c.tg.username || c.tg.name)))) || d.by; }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(L.map(d => ({ id: String(d._id).slice(10), at: d._createdAt || d.at, by: names[d.by], title: d.title, note: d.note, n: (d.ids || []).length, items: (d.items || []).map(i => (i.b || "") + " — " + (i.n || i.id) + (i.p ? " · " + i.p : "")).slice(0, 8), picks: (d.picks || []).map(p => ({ at: p.at, by: p.by || "без входу", items: p.ids.map(x => { const i = (d.items || []).find(y => y.id === x); return (i ? (i.b || "") + " — " + (i.n || x) : x) + " · " + x; }), img: p.ids.map(x => ((d.items || []).find(y => y.id === x) || {}).img) })) })), null, 1)); })();
  if (req.method === "GET" && /[?&]probe=langscan\b/.test(String(req.url || ""))) return (async () => { const { looksGerman } = await import("../lib/translate.js"); const L = (await getStore().list("product", {}, { limit: 60000, fields: "_id, brand, title, status" })).filter(p => String(p._id).startsWith("product.manual.") && p.status === "published");
    const SUS = /\b(mit|aus|und|für|im|herren\p{L}*|damen\p{L}*|\p{L}*(jacke|hose|hemd|mantel|kleid|tasche|schuh|schuhe|stiefel|stiefelette|weste|rock|bluse|pullover|mütze|schal|gürtel|brille|kette|ring|ohrringe|armband|sandale|sandalen|pumps|leder))\b/iu, by = {};
    for (const p of L) { const g = looksGerman(p.title), s2 = !g && SUS.test(String(p.title || "")); const b = p.brand || "?"; by[b] = by[b] || { n: 0, de: 0, miss: 0, ex: [] }; by[b].n++; if (g) by[b].de++; if (s2) { by[b].miss++; if (by[b].ex.length < 6) by[b].ex.push(p.title); } }
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(Object.fromEntries(Object.entries(by).filter(([, v]) => v.de || v.miss).sort((a, b) => (b[1].de + b[1].miss) - (a[1].de + a[1].miss))), null, 1)); })();
  if (req.method === "GET" && /[?&]probe=fails\b/.test(String(req.url || ""))) return (async () => { const d = await getStore().get("settings.webFails"); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify((d && d.list) || [], null, 1)); })();
  if (req.method === "GET" && /[?&]probe=prog\b/.test(String(req.url || ""))) return (async () => { const d = await getStore().get("settings.webProgress"); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify((d && d.list) || [], null, 1)); })();
  if (req.method === "GET" && /[?&]probe=trnow\b/.test(String(req.url || ""))) return (async () => { const { translatePending } = await import("../lib/translate.js"); if (/[?&]chain=1\b/.test(String(req.url))) { const last0 = await getStore().get("settings.trRun").catch(() => null); const busy = last0 && last0.left > 0 && Date.now() - Date.parse(last0.at || 0) < 75000; if (process.env.CRON_SECRET && !busy) try { await fetch(`https://${req.headers.host}/api/cron?tr=1&n=1`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(2500) }); } catch {} res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ started: true, last: await getStore().get("settings.trRun").catch(() => null) })); }
    const r = await translatePending(getStore(), { budgetMs: 45000 }); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(r, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=colls\b/.test(String(req.url || ""))) return (async () => { try { const { ensureAlhambra } = await import("../lib/alhambra.js"); await ensureAlhambra(getStore()); } catch {} const L = await getStore().list("collection", {}, { limit: 500 });
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(L.map(c => ({ id: c._id, b: c.brand, t: c.title, on: c.on, pin: c.pinned, until: c.until, g: c.g, kind: c.kind, cover: c.cover, sec: c.section, at: c.createdAt })).sort((a, b) => String(b.at).localeCompare(String(a.at))), null, 1)); })();
  // Van Cleef: первое фото — мелкая копия второго? (размеры и попиксельная разница уменьшенных копий)
  if (req.method === "GET" && /[?&]probe=vcadup\b/.test(String(req.url || ""))) return (async () => { const id = (String(req.url).match(/[?&]id=(product\.manual\.[a-z0-9-]+)/) || [])[1]; const p = id ? await getStore().get(id) : null; const { pngSmall, smallDiff } = await import("../lib/pngsmall.js");
    const ims = (p?.images || []).slice(0, 4), sm = await Promise.all(ims.map(async i => { if (!/\.png(\?|$)/i.test(i.url)) return null; try { const r = await fetch(i.url); const b = Buffer.from(await r.arrayBuffer()); const s = pngSmall(b); return s ? { ...s, bytes: b.length, st: r.status } : { st: r.status, bytes: b.length }; } catch (e) { return { err: String(e.message).slice(0, 60) }; } }));
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify({ id, im: sm.map((s, k) => s && { w: s.w, h: s.h, bytes: s.bytes, st: s.st, err: s.err, d: k && sm[k - 1]?.px && s.px ? +smallDiff(sm[k - 1], s).toFixed(2) : null, d0: k && sm[0]?.px && s.px ? +smallDiff(sm[0], s).toFixed(2) : null }) }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=pimg\b/.test(String(req.url || ""))) return (async () => { const id = (String(req.url).match(/[?&]id=(product\.manual\.[a-z0-9-]+)/) || [])[1]; const p = id ? await getStore().get(id) : null; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify({ id, images: (p?.images || []).map(i => ({ url: i.url, src: i.sourceUrl, w: i.width, h: i.height })) }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=cors\b/.test(String(req.url || ""))) return (async () => { const id = String(process.env.NEW_SANITY_PROJECT_ID || "").trim(), t = String(process.env.NEW_SANITY_TOKEN || "").trim(); let list = null, st = 0; try { const r = await fetch(`https://api.sanity.io/v2021-06-07/projects/${id}/cors`, { headers: { Authorization: `Bearer ${t}` } }); st = r.status; if (r.ok) list = (await r.json()).map(x => x.origin); } catch {} res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify({ status: st, origins: list })); })();
  if (req.method === "GET" && /[?&]probe=sites\b/.test(String(req.url || ""))) return (async () => { const st = getStore(); const [a, b] = await Promise.all([st.get("settings.webSections"), st.get("settings.webSamples")]); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify({ sections: Object.values(a?.list || {}).map(x => ({ section: x.section, lastRun: x.lastRun, found: x.found, health: x.health })), samples: b?.list || {} }, null, 1)); })();
  // проверка перевода на фиксированных примерах (свой текст сюда не передать — это не открытый переводчик)
  if (req.method === "GET" && /[?&]probe=trdemo\b/.test(String(req.url || ""))) return (async () => { const { englishItem } = await import("../lib/translate.js"); const S = [
    { title: "Neverfull MM", description: "Die Neverfull MM Tasche aus Monogram Canvas mit Besätzen aus naturbelassenem Rindsleder. Geräumiges Innenfach, abnehmbare Reißverschlusstasche. Maße: 31 x 28 x 14 cm (Länge x Höhe x Breite).", colors: [{ name: "Monogram" }] },
    { title: "LV Trainer Sneaker", description: "Sneaker aus Kalbsleder und Wildleder mit Monogram-Blumen am Absatz. Gummisohle.", colors: [{ name: "Schwarz" }, { name: "Weiß" }] },
    { title: "Monogram Shawl Schal", description: "Schal aus Seide und Wolle mit Monogram-Muster.", colors: [{ name: "Grau" }] }];
  const out = []; for (const it of S) { try { const e = await englishItem(it); out.push({ de: it.title, en: e.title, desc: e.description, colors: (e.colors || []).map(c => c.name) }); } catch (e) { out.push({ de: it.title, error: String(e.message).slice(0, 120) }); } }
  res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out, null, 1)); })();
  // последние товары с кнопки: пол, размеры, отладка размеров — без цен и личных данных
  if (req.method === "GET" && /[?&]probe=szcheck\b/.test(String(req.url || ""))) return (async () => { const L = (await getStore().list("product", {}, { limit: 30000, fields: "_id, category, status, webSections, variants[]{size}, offers[0]{checkedAt}" })).filter(p => /^product\.manual\.(prada|miumiu)-/.test(p._id) && p.category === "shoes");
    const out = {}; for (const p of L) { const b = p._id.split(".")[2].split("-")[0], sz = (p.variants || []).map(v => String(v.size || "")), ok = sz.length && sz.every(x => /^\d{2}(\.5)?$/.test(x) && +x >= 33 && +x <= 50); const sec = (p.webSections || [])[0] || "-"; const k = b + " " + sec; out[k] = out[k] || { good: 0, bad: 0, ex: [] }; if (ok) out[k].good++; else { out[k].bad++; if (out[k].ex.length < 2) out[k].ex.push(p._id + " " + sz.slice(0, 4).join("/") + " " + String(p.offers?.[0]?.checkedAt || "").slice(0, 16)); } }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out, null, 1)); })();
  // товары без прочитанного наличия (offers[0].stockAt пусто): по полу/категории — чтобы понять, почему кнопка их не взяла
  // probe=brandlist&b=loro — вещи одного бренда кратко (пол, категория, размеры, модель/цвет, раздел)
  if (req.method === "GET" && /[?&]probe=brandlist\b/.test(String(req.url || ""))) return (async () => { const q = String(req.url), b = decodeURIComponent((q.match(/[?&]b=([^&]{2,40})/) || [])[1] || "").toLowerCase();
    const L = (await getStore().list("product", {}, { limit: 30000, fields: "_id, title, brand, gender, category, subcategory, status, sizes, modelSku, colors, webSections, overrides, \"u\": offers[0].url, \"bq\": offers[0].boutique, \"ck\": offers[0].checkedAt" + (/[?&]im=1/.test(q) ? ", images" : "") + (/[?&]h=1/.test(q) ? ", history" : "") })).filter(p => String(p.brand || "").toLowerCase().includes(b) && (!/[?&]t=/.test(q) || String(p.title || "").toLowerCase().includes(decodeURIComponent((q.match(/[?&]t=([^&]{2,60})/) || [])[1] || "").toLowerCase())));
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(L.map(p => ({ id: p._id, t: p.title, mat: p.overrides?.material || undefined, g: p.gender, og: p.overrides?.gender || null, c: p.category, sc: p.subcategory, st: p.status, sz: p.sizes, m: p.modelSku, col: p.colors, sec: (p.webSections || []).slice(-2), u: p.u, bq: p.bq, ck: p.ck, ...(p.history ? { hl: (p.history || []).slice(-1)[0] || null } : {}), ...(p.images ? { im: p.images.slice(0, 10).map(i => i.sourceUrl || i.url), oc: !!(p.overrides?.cover || (p.overrides?.imageOrder || []).length) } : {}) })))); })();
  if (req.method === "GET" && /[?&]probe=nostock\b/.test(String(req.url || ""))) return (async () => { const q = String(req.url), px = "product.manual." + ((q.match(/[?&]p=([a-z0-9]{1,16})/) || [])[1] || "de") + "-", g = (q.match(/[?&]g=([a-z])/) || [])[1] || "", c = (q.match(/[?&]c=([a-z]+)/) || [])[1] || "";
    const L = (await getStore().list("product", {}, { limit: 30000, fields: "_id, title, gender, category, status, webSections, \"sa\": offers[0].stockAt, \"ca\": offers[0].checkedAt, \"u\": offers[0].url, updatedAt, createdAt" })).filter(p => p._id.startsWith(px) && (!g || p.gender === g) && (!c || p.category === c));
    const before = (q.match(/[?&]before=([0-9T:.\-Z]{10,30})/) || [])[1] || ""; // before=ISO — считать «не прочитано» и то, что прочитано раньше этого времени
    const no = L.filter(p => !p.sa || (before && String(p.sa) < before)), bySec = {}; for (const p of no) for (const w of (p.webSections && p.webSections.length ? p.webSections : ["—"])) { const b = String(w).replace(/\/page\/\d+\/?$/, ""); bySec[b] = (bySec[b] || 0) + 1; }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ total: L.length, noStock: no.length, bySec, items: no.slice(0, 400).map(p => ({ id: p._id.slice(px.length), t: p.title, st: p.status, ca: p.ca, cr: p.createdAt, u: p.u, sec: (p.webSections || []).length })) })); })();
  if (req.method === "GET" && /[?&]probe=bstat\b/.test(String(req.url || ""))) return (async () => { const px = "product.manual." + ((String(req.url).match(/[?&]p=([a-z0-9]{1,16})/) || [])[1] || "de") + "-";
    const L = (await getStore().list("product", {}, { limit: 30000, fields: "_id, category, subcategory, gender, status, hasPre, soldOld, webSections, \"nIm\": count(images), \"nV\": count(variants), \"sa\": offers[0].stockAt, \"ca\": offers[0].checkedAt" })).filter(p => p._id.startsWith(px));
    const now = Date.now(), G = {}, S = {}; for (const p of L) { const k = (p.gender || "u") + " " + (p.category || "?"); const g = G[k] = G[k] || { n: 0, pub: 0, hid: 0, img3: 0, img1: 0, sz: 0, stock: 0, stock3d: 0, ask: 0, sold: 0 };
      g.n++; if (p.status === "published") g.pub++; else g.hid++; if (p.nIm >= 3) g.img3++; if (p.nIm <= 1) g.img1++; if (p.nV > 1) g.sz++; if (p.sa) g.stock++; if (p.sa && now - Date.parse(p.sa) < 3 * 864e5) g.stock3d++; if (p.hasPre) g.ask++; if (p.soldOld) g.sold++;
      for (const w of p.webSections || []) { const b = w.replace(/\/page\/\d+\/?$/, ""); const x = S[b] = S[b] || { n: 0, last: "" }; x.n++; if ((p.ca || "") > x.last) x.last = p.ca || ""; } }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ total: L.length, G, S }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=recent\b/.test(String(req.url || ""))) return (async () => { const L = (await getStore().list("product", {}, { limit: 30000, fields: "_id, brand, title, category, gender, sizes, sizeDebug, sourceUrl, webSections, status, createdAt, hasPre, manual, coverTile, coverFrom, imgVer, \"nIm\": count(images), \"im0\": images[0].url" }).catch(() => [])).filter(p => p.manual && p.sourceUrl);
    const q = decodeURIComponent((String(req.url).match(/[?&]q=([^&]+)/) || [])[1] || "").toLowerCase();
    const out = L.filter(p => !q || (p._id + " " + p.brand + " " + p.title + " " + (p.webSections || []).join(" ")).toLowerCase().includes(q)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 25).map(p => ({ id: p._id, t: p.title, b: p.brand, c: p.category, g: p.gender, st: p.status, n: (p.sizes || []).length, pre: p.hasPre, dbg: p.sizeDebug ? String(p.sizeDebug).slice(0, 300) : null, url: p.sourceUrl, sec: (p.webSections || []).slice(-1)[0], at: p.createdAt, tile: p.coverTile, cf: p.coverFrom, iv: p.imgVer, nIm: p.nIm, im0: p.im0 }));
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out, null, 1)); })();
  // дубли: товары одного артикула под разными записями, по бренду (только названия и адреса)
  if (req.method === "GET" && /[?&]probe=dups\b/.test(String(req.url || ""))) return (async () => { const L = await getStore().list("product", {}, { limit: 30000, fields: "_id, brand, title, category, status, sourceUrl, modelSku, createdAt, gender, images[0]{url}" }).catch(() => []);
    const b = decodeURIComponent((String(req.url).match(/[?&]b=([^&]+)/) || [])[1] || "saint laurent").toLowerCase();
    const mine = L.filter(p => String(p.brand || "").toLowerCase().includes(b)); const by = {};
    for (const p of mine) { const k = (String(p.sourceUrl || "").match(/([A-Z0-9]{10,})\.html/i) || [])[1] || p.modelSku || p._id; (by[k.toUpperCase()] = by[k.toUpperCase()] || []).push(p); }
    const d = Object.entries(by).filter(([, l]) => l.length > 1);
    const cats = {}; mine.forEach(p => { const k = p.category + ":" + p.status; cats[k] = (cats[k] || 0) + 1; });
    const last = mine.slice().sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt))).slice(0, 8).map(p => [p._id, p.title, p.status, p.createdAt, p.gender]);
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ total: mine.length, cats, dupGroups: d.length, dupSample: d.slice(0, 6).map(([k, l]) => ({ k, recs: l.map(p => [p._id, p.status, p.createdAt, p.brand]) })), last }, null, 1)); })();
  // уменьшенная копия фото из нашего хранилища (base64) — проверить обложку глазами; только наши картинки
  if (req.method === "GET" && /[?&]probe=imgb\b/.test(String(req.url || ""))) return (async () => { const id = (String(req.url).match(/[?&]id=(product\.manual\.[a-z0-9-]+)/) || [])[1]; const p = id ? await getStore().get(id) : null; const out = [];
    const n = Math.min(4, Number((String(req.url).match(/[?&]n=(\d)/) || [])[1]) || 1); for (const im of (p?.images || []).slice(0, n)) { const u = String(im.url || ""); if (!/^https:\/\/cdn\.sanity\.io\/images\//.test(u)) { out.push({ u, b64: null }); continue; } try { const r = await fetch(u + "?w=220&fm=jpg&q=55"); out.push({ u, b64: Buffer.from(await r.arrayBuffer()).toString("base64") }); } catch { out.push({ u, b64: null }); } }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out)); })();
  // фото как «картинка из букв» (светлое — пробел, тёмное — #): видно ракурс и крупность без скачивания
  if (req.method === "GET" && /[?&]probe=imgascii\b/.test(String(req.url || ""))) return (async () => { const id = (String(req.url).match(/[?&]id=(product\.manual\.[a-z0-9-]+)/) || [])[1]; const p = id ? await getStore().get(id) : null; const { pngGray } = await import("../lib/imgdedupe.js"); const out = [];
    for (const im of (p?.images || []).slice(0, 4)) { const u = String(im.url || ""); if (!/^https:\/\/cdn\.sanity\.io\/images\//.test(u)) { out.push({ u }); continue; } try { const r = await fetch(u + "?w=32&h=40&fit=fill&fm=png"); const g = pngGray(Buffer.from(await r.arrayBuffer())); const ch = " .:-=+*#%@"; const rows = []; for (let y = 0; y < g.h; y++) { let row = ""; for (let x = 0; x < g.w; x++) row += ch[Math.min(9, Math.floor((255 - g.px[y * g.w + x]) / 25.6))]; rows.push(row); } out.push({ u: u.slice(-40), rows }); } catch (e) { out.push({ u, err: String(e.message) }); } }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out, null, 1)); })();
  // проверка всех товаров: по брендам — фото обновлены, мало фото, нет размеров у одежды/обуви, нет цены
  if (req.method === "GET" && /[?&]probe=audit\b/.test(String(req.url || ""))) return (async () => { const L = await getStore().list("product", {}, { limit: 30000, fields: "_id, brand, category, status, imgVer, sourceUrl, \"nIm\": count(images), \"nSz\": count(sizes), \"pr\": pricing.ua, overrides{category}" }).catch(() => []);
    const by = {}; for (const p of L) { if (!/^product\.manual\./.test(p._id) || !p.sourceUrl) continue; const b = p.brand || "?"; const r = by[b] = by[b] || { total: 0, onSite: 0, oldPhotos: 0, onePhoto: 0, noSizes: 0, noPrice: 0 }; const cat = p.overrides?.category || p.category;
      r.total++; if ((p.nIm || 0) <= 1) { r.one = r.one || []; if (r.one.length < 60) r.one.push([cat, p.imgVer === 2 ? "new" : "old", String(p.sourceUrl).split("/").pop()]); } if (p.status === "published") r.onSite++; if (p.imgVer !== 2) r.oldPhotos++; if ((p.nIm || 0) <= 1) r.onePhoto++; if (["clothing", "shoes"].includes(cat) && !p.nSz) r.noSizes++; if (!p.pr) r.noPrice++; }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(by, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=pdocs\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, st = getStore(); let ids = (q.get("ids") || "").split(",").filter(Boolean).slice(0, 10);
    if (q.get("src")) ids = (await st.list("product", {}, { limit: 60000, fields: "_id, status, offers[0...1]{sourceId}" })).filter(p => p.offers?.[0]?.sourceId === q.get("src") && (!q.get("st") || p.status === q.get("st"))).slice(0, Number(q.get("n")) || 2).map(p => p._id);
    const D = (await st.getMany(ids)).filter(Boolean).map(d => ({ ...d, images: (d.images || []).slice(0, 2), description: String(d.description || "").slice(0, 120), variants: (d.variants || []).slice(0, 3), offers: (d.offers || []).map(o => ({ ...o, availability: Object.fromEntries(Object.entries(o.availability || {}).slice(0, 3)) })) }));
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(D, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=shopcheck\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, s = await getStore().get("source." + q.get("id")); const c = s?.custom; if (!c) { res.statusCode = 404; return res.end("{}"); }
    const { EN_LANG } = await import("../lib/sources.js"), origin = c.home.replace(/\/$/, ""), mk = c.market || "", out = { market: mk, geoEu: !!c.geoEu, euAjax: !!c.euAjax, cats: s.cats || [], brands: s.brands || [], pages: [] }, t0 = Date.now();
    for (let page = Number(q.get("from")) || 1; page <= 40 && Date.now() - t0 < 45000; page++) { try { const r = await safeFetch(`${origin}${mk}/products.json?limit=250&page=${page}`, { domains: c.domains, lang: EN_LANG, types: ["application/json"], maxBytes: 12_000_000 }); const L = JSON.parse(r.text).products || []; out.pages.push({ page, n: L.length, avail: L.filter(p => (p.variants || []).some(v => v.available)).length, cur: L[0]?.variants?.[0]?.price || null }); if (L.length < 250) break; } catch (e) { out.pages.push({ page, err: String(e.message).slice(0, 120) }); break; } await new Promise(r => setTimeout(r, 1500)); }
    out.total = out.pages.reduce((a, p) => a + (p.n || 0), 0); out.totalAvail = out.pages.reduce((a, p) => a + (p.avail || 0), 0);
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=catsync\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, st = getStore(), id = q.get("id") || "", ap = q.get("apply") === "1", C = await import("../lib/catsweep.js"); let r;
    if (q.get("do") === "sweep") r = await C.sweepGone(st, id, "", { apply: ap });
    else if (q.get("do") === "migrate") r = await C.migrateManual(st, { prefix: "product.manual." + String(q.get("px") || "").replace(/[^a-z0-9]/g, "") + "-", sourceId: id, apply: ap, dropOrphans: q.get("orphans") === "1" });
    else if (q.get("do") === "dups") r = await C.supplierDups(st, id, { apply: ap });
    else if (q.get("do") === "forget") r = await C.forgetSupplierDeleted(st, id, { apply: ap });
    else if (q.get("do") === "auto") { const s = await st.get("source." + id); if (!s?.custom) { res.statusCode = 404; return res.end("{}"); } const pub = q.get("pub") !== "0", set = { autoUpdate: true, autoPublish: pub, schedule: "daily", custom: { ...s.custom, euReview: false } }; if (ap) await st.patchMany([s._id], set); r = { apply: ap, set: { autoUpdate: true, autoPublish: pub, schedule: "daily", euReview: false } }; }
    else if (q.get("do") === "load") { const { startLoad, kickCatalog } = await import("../lib/catalogrun.js"); const { publicUrl } = await import("./bot.js"); if (!ap) r = { apply: false }; else { const L = await startLoad(st, id, { resume: q.get("resume") === "1" }); await kickCatalog(publicUrl(req), id, L.runId, 1); r = { started: L.runId }; } }
    else r = { error: "do=sweep|migrate|auto|load" };
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(r, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=catwhy\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, st = getStore(), id = q.get("id");
    const { sourceWith, ADAPTERS, makeNet } = await import("../lib/sources.js"), { buildItem } = await import("../lib/pipeline.js"), { deletedSet } = await import("../lib/catalogload.js");
    const settings = await st.get("source." + id), src = sourceWith(settings, id), net = makeNet({});
    const { raws } = await ADAPTERS.shopify.collectionPage({ ...src, geoEu: false, euAjax: false }, "__all__", Number(q.get("page")) || 1, net, 50);
    const gone = await deletedSet(st), ex = await st.list("product", { brand: src.brand }, { fields: "_id, brand, modelSku, gtin, title, sourceTitle, overrides, pricing, variants[]{sku, gtin}" });
    const out = raws.slice(0, 50).map(raw => { const it = buildItem(raw, src, { existing: ex, pricingCfg: null, now: new Date().toISOString(), jobId: "x" }); return { t: it.model.title, kind: it.kind, id: it.model._id, deleted: gone.has(it.model._id), cat: it.model.category, issues: (it.issues || []).filter(i => i.level === "error").map(i => i.code).join(",") }; });
    const by = {}; out.forEach(o => { const k = o.kind + (o.deleted ? "+deleted" : ""); by[k] = (by[k] || 0) + 1; });
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ by, deletedTotal: gone.size, ex: out.slice(0, 15) }, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=bdump\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, st = getStore(), b = String(q.get("brand") || "").toLowerCase();
    const P = (await st.list("product", {}, { limit: 60000, fields: "_id, brand, title, modelSku, status, category, subcategory, gender, images, overrides, pricing, offers[0...1]{boutique, url, sourceId, currency}, variants[]{sku, color, size}" })).filter(p => String(p.brand || "").toLowerCase().includes(b));
    if (q.get("count")) { const C = {}; for (const p of P) { const k = (p.brand || "-") + "|" + (p.offers?.[0]?.sourceId || "-").replace(/^s-|-[0-9a-f]{4}$/g, "") + "|" + (p.offers?.[0]?.url ? String(p.offers[0].url).split("/")[2] : "-"); C[k] ||= {}; C[k][p.status] = (C[k][p.status] || 0) + 1; } res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify(C)); }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(P.map(p => ({ id: p._id, t: p.title, sku: p.modelSku, st: p.status, cat: p.category, sub: p.subcategory, g: p.gender, b: p.offers?.[0]?.boutique, cur: p.offers?.[0]?.currency, url: p.offers?.[0]?.url, src: p.offers?.[0]?.sourceId, vs: (p.variants || []).map(v => v.sku).filter(Boolean).slice(0, 12), ...(q.get("img") ? { ni: (p.images || []).length, im0: (p.images || [])[0]?.url || (p.images || [])[0] || null, ims: q.get("img") === "all" ? (p.images || []).map(i => i?.url || i) : undefined, cover: p.overrides?.cover ?? null, price: p.pricing?.price ?? p.pricing?.final ?? null, col: [...new Set((p.variants || []).map(v => v.color).filter(Boolean))].join("/") } : {}) })))); })();
  if (req.method === "GET" && /[?&]probe=srclist\b/.test(String(req.url || ""))) return (async () => { const st = getStore(); const S = await st.list("sourceSettings", {}, { limit: 500 }); const P = await st.list("product", {}, { limit: 60000, fields: "_id, status, offers[0...1]{sourceId}" }); const cnt = {}; for (const p of P) { const k = p.offers?.[0]?.sourceId || "-"; cnt[k] ||= {}; cnt[k][p.status] = (cnt[k][p.status] || 0) + 1; }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(S.map(s => ({ id: s.sourceId, name: s.custom?.name || null, brand: s.custom?.brand || null, home: s.custom?.home || null, catalog: !!s.custom?.catalog, geoEu: !!s.custom?.geoEu, schedule: s.schedule || null, autoUpdate: s.autoUpdate ?? null, autoPublish: s.autoPublish ?? null, autoRemove: s.autoRemove ?? null, lastRefreshAt: s.lastRefreshAt || null, lastCatalogAt: s.lastCatalogAt || null, load: s.load ? { status: s.load.status, saved: s.load.saved, found: s.load.found, updatedAt: s.load.updatedAt, lastError: s.load.lastError || "" } : null, products: cnt[s.sourceId] || {} })), null, 1)); })();
  if (req.method === "GET" && /[?&]probe=src\b/.test(String(req.url || ""))) return (async () => { const id = (String(req.url).match(/[?&]id=([a-z0-9-]+)/) || [])[1]; const s = id ? await getStore().get("source." + id) : null; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(s ? { schedule: s.schedule || null, lastRefreshAt: s.lastRefreshAt || null, load: s.load ? { status: s.load.status, updatedAt: s.load.updatedAt } : null, lastSync: s.lastSync ? { status: s.lastSync.status, at: s.lastSync.at } : null, catalog: !!(s.custom && s.custom.catalog) } : null)); })();
  if (req.method === "GET" && /[?&]probe=fam\b/.test(String(req.url || ""))) return (async () => { const q = decodeURIComponent((String(req.url).match(/[?&]q=([^&]+)/) || [])[1] || "").toLowerCase(); const { toStorefront } = await import("../lib/catalog.js");
    const list = await getStore().list("product", { status: "published" }, { limit: 30000, fields: "_id, brand, title, sourceTitle, category, subcategory, subFor, modelSku, colors, gender, images, variants, offers, pricing, overrides, status, stock, secPos" });
    const out = list.filter(p => String(p.title || "").toLowerCase().includes(q)).slice(0, 40).map(p => { const sf = toStorefront(p, Date.now(), { compact: true }); return sf && { t: sf.title, fam: sf.fam, col: sf.col, colors: (sf.colors || []).map(c => c.name), sku: p.modelSku, src: (p.offers || [])[0]?.sourceId, cat: sf.cat, sz: (sf.sizes || []).map(s => s.size + ":" + s.status).join(" "), nv: (p.variants || []).length, url: (p.offers || [])[0]?.url, chk: (p.offers || [])[0]?.checkedAt }; }).filter(Boolean);
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1)); })();
  if (req.method === "GET" && /[?&]probe=img\b/.test(String(req.url || ""))) return probeImg(res, decodeURIComponent((String(req.url).match(/[?&]u=([^&]+)/) || [])[1] || ""));
  if (req.method === "GET" && /[?&]probe=cat\b/.test(String(req.url || ""))) return probeCat(res);
  if (req.method === "GET" && /[?&]probe=sizes\b/.test(String(req.url || ""))) return probeSizes(res, (String(req.url).match(/[?&]host=([a-z0-9.-]+)/) || [])[1] || "ysl.com", (String(req.url).match(/[?&]cat=([a-z]+)/) || [])[1] || "clothing");
  if (req.method === "GET" && /[?&]probe=ysl\b/.test(String(req.url || ""))) return probeYsl(res);
  if (req.method === "GET" && /[?&]probe=count\b/.test(String(req.url || ""))) return probeCount(res, (String(req.url).match(/[?&]host=([a-z0-9.-]+)/) || [])[1] || "");
  if (req.method === "GET" && /[?&]probe=shops\b/.test(String(req.url || ""))) return probeShops(res, (String(req.url).match(/[?&]part=(\d)/) || [])[1] | 0);
  // снимок наличия с сайта бренда: админ берёт одноразовый токен, вкладка бренда присылает снимок (POST text/plain), сверка — на сервере
  if (req.method === "GET" && /[?&]probe=sels\b/.test(String(req.url || ""))) return (async () => { const st = getStore(), L = await st.list("selection", {}, { limit: 500 }), D = await st.list("seldraft", {}, { limit: 100 });
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ sent: L.map(x => ({ id: x._id, at: x.at, n: (x.ids || []).length, title: x.title, by: x.byName })).sort((a, b) => String(b.at).localeCompare(String(a.at))), drafts: D.map(x => ({ id: x._id, n: (x.ids || []).length, at: x.at })) })); })();
  // список «не нашли на страницах раздела» для проверки по страницам товаров на вкладке LV (CORS только для de.louisvuitton.com, по одноразовому токену)
  if (req.method === "GET" && /[?&]probe=lvtodo\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, st = getStore(), t = await st.get("settings.snapTok");
    res.setHeader("Access-Control-Allow-Origin", "https://de.louisvuitton.com"); res.setHeader("Content-Type", "application/json");
    if (!t || t.exp < Date.now() || q.get("t") !== t.tok) { res.statusCode = 403; return res.end("[]"); }
    const sn = await st.get("bsnap.lv"), seen = new Set(); for (const arr of Object.values(sn?.data || {})) for (const it of arr || []) { seen.add(String(it.sku).toUpperCase()); for (const v of it.v || []) if (v[0]) seen.add(String(v[0]).toUpperCase()); }
    const P = (await st.list("product", {}, { limit: 60000, fields: "_id, brand, modelSku, status, offers[0...1]{url}" })).filter(p => /louis vuitton/i.test(p.brand || "") && p.status === "published");
    res.end(JSON.stringify(P.map(p => [p._id, String(p.modelSku || "").toUpperCase(), p.offers?.[0]?.url || ""]).filter(x => x[2].includes("louisvuitton.com") && !seen.has(x[1])))); })();
  if (req.method === "GET" && /[?&]probe=hmpreview\b/.test(String(req.url || ""))) return (async () => { const nm = /[?&]name=hmtex\b/.test(String(req.url || "")) ? "hmtex" : "hmhome", sn = await getStore().get("bsnap." + nm); // публичный предпросмотр: только наше имя, наша цена, фото — без цен бутика
    const items = (sn?.data || []).map(x => { const n = x.pair ? 2 : 1, img = (((x.im || []).find(s => String(s).startsWith("front|")) || (x.im || [])[0] || "|").split("|")[1] || "");
      return { s: x.sku, t: (x.pair ? "Set of 2 " : "") + String(x.en || "").replace(/^Set of 2 /i, ""), p: Math.floor((x.p || 0) * n * 1.12 / 5) * 5, i: img, st: (x.store || x.ecom === false) ? 1 : 0, set: x.set || 0, pr: x.pair ? 1 : 0 }; }).filter(x => x.t && x.i);
    res.setHeader("Content-Type", "application/json"); res.setHeader("Cache-Control", "public, max-age=300"); res.end(JSON.stringify({ at: sn?.at || null, items })); })();
  if (req.method === "GET" && /[?&]probe=hmreview\b/.test(String(req.url || ""))) return (async () => { const sn = await getStore().get(/[?&]name=hmtex\b/.test(String(req.url || "")) ? "bsnap.hmtex" : "bsnap.hmhome"); res.setHeader("Content-Type", "application/json"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify({ at: sn?.at || null, items: sn?.data || [] })); })();
  if (req.method === "GET" && /[?&]probe=snaptok\b/.test(String(req.url || ""))) return (async () => { const { randomBytes } = await import("node:crypto"), tok = randomBytes(12).toString("hex");
    await getStore().put({ _id: "settings.snapTok", _type: "settings", tok, exp: Date.now() + Math.min(12, Math.max(1, Number(new URL(String(req.url), "http://x").searchParams.get("h")) || 3)) * 3600e3 }); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ tok })); })();
  // снимок (bsnap) как скрипт window.<var> — для вкладки сайта бренда, по временному токену snapTok (только чтение снимков)
  if (req.method === "GET" && /[?&]probe=bsnapjs\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, st = getStore(), t = await st.get("settings.snapTok");
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    if (!t || t.exp < Date.now() || q.get("t") !== t.tok) { res.statusCode = 403; return res.end("/* no */"); }
    const name = String(q.get("name") || "").replace(/[^a-z0-9-]/g, "").slice(0, 30), v = String(q.get("v") || "TBSNAP").replace(/[^A-Za-z]/g, "").slice(0, 20) || "TBSNAP", d = await st.get("bsnap." + name);
    res.end("window." + v + "=" + JSON.stringify(d ? d.data : null) + ";"); })();
  // обложки бренда: откуда взята обложка и какой вид фото бренда (A — первый на сайте), сколько фото
  if (req.method === "GET" && /[?&]probe=covaudit\b/.test(String(req.url || ""))) return (async () => { const b = String(new URL(String(req.url), "http://x").searchParams.get("brand") || ""); const L = await getStore().list("product", { brand: b }, { limit: 5000, fields: "_id, status, category, coverFrom, coverTile, images, title, overrides" });
    res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(L.map(p => { const v = (String(p.coverTile || "").match(/_([A-Z0-9]{1,3})\.jpg/i) || [])[1] || ""; return [p._id, p.status, p.category, p.coverFrom || "", v, (p.images || []).length, String(p.title || "").slice(0, 60), p.overrides?.cover ? (p.images || []).findIndex(i => i.url === p.overrides.cover || i.sourceUrl === String(p.overrides.cover).split("?")[0]) : null, (p.overrides?.imageOrder || []).length]; }))); })();
  // снимок целиком (админ / ключ)
  if (req.method === "GET" && /[?&]probe=bsnapget\b/.test(String(req.url || ""))) return (async () => { const name = String(new URL(String(req.url), "http://x").searchParams.get("name") || "").replace(/[^a-z0-9-]/g, "").slice(0, 30), d = await getStore().get("bsnap." + name); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(d ? { at: d.at, data: d.data } : null)); })();
  if (req.method === "POST" && /[?&]probe=snapput\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, st = getStore(), t = await st.get("settings.snapTok");
    if (!t || t.exp < Date.now() || q.get("t") !== t.tok) { res.statusCode = 403; return res.end("{}"); }
    let body = req.body; if (body && typeof body === "object" && !Buffer.isBuffer(body)) body = JSON.stringify(body); body = String(body || "");
    if (body.length > 4_000_000) { res.statusCode = 413; return res.end("{}"); }
    const name = String(q.get("name") || "x").replace(/[^a-z0-9-]/g, "").slice(0, 30); let data; try { data = JSON.parse(body); } catch { res.statusCode = 400; return res.end("{}"); }
    await st.put({ _id: "bsnap." + name, _type: "bsnap", at: new Date().toISOString(), data }); res.end(JSON.stringify({ ok: true })); })();
  if (req.method === "GET" && /[?&]probe=lvcmp\b/.test(String(req.url || ""))) return (async () => { const q = new URL(String(req.url), "http://x").searchParams, st = getStore(), sn = await st.get("bsnap." + (q.get("name") || "lv"));
    if (!sn) { res.statusCode = 404; return res.end("{}"); }
    const num = s => { const m = String(s || "").replace(/\./g, "").replace(",", ".").match(/[\d.]+/); return m ? Math.round(Number(m[0])) : null; };
    const lv = new Map(); for (const [k, arr] of Object.entries(sn.data || {})) for (const it of arr || []) { const sec = k.split("|")[0]; lv.set(String(it.sku).toUpperCase(), { n: it.n, p: num(it.p), sec, g: it.g }); for (const [id, n, p] of it.v || []) if (id && !lv.has(String(id).toUpperCase())) lv.set(String(id).toUpperCase(), { n, p: num(p) ?? num(it.p), sec, g: it.g, var: 1 }); }
    const P = (await st.list("product", {}, { limit: 60000, fields: "_id, brand, title, modelSku, status, category, subcategory, offers[0...1]{boutique, url}" })).filter(p => /louis vuitton/i.test(p.brand || ""));
    const skuOf = p => String(p.modelSku || (String(p.offers?.[0]?.url || "").match(/\/([A-Z0-9]{6})(?:[?#]|$)/) || [])[1] || "").toUpperCase();
    const out = { snapAt: sn.at, lvItems: lv.size, ours: P.length, found: {}, missing: {}, price: [], missingList: [], ourSkus: 0 }, seen = new Set();
    for (const p of P) { const sku = skuOf(p); if (sku) { out.ourSkus++; seen.add(sku); } const hit = sku && lv.get(sku), key = p.status + "|" + p.category;
      if (hit) { out.found[key] = (out.found[key] || 0) + 1; const b = p.offers?.[0]?.boutique; if (hit.p && b && Math.abs(hit.p - b) >= 1) out.price.push([p._id, sku, b, hit.p, p.title]); }
      else { out.missing[key] = (out.missing[key] || 0) + 1; if (p.status === "published") out.missingList.push([p._id, sku, p.category, p.subcategory, p.title]); } }
    const fresh = {}; for (const [sku, v] of lv) if (!v.var && !seen.has(sku)) fresh[v.sec] = (fresh[v.sec] || 0) + 1; out.newOnLv = fresh;
    out.priceUp = out.price.filter(x => x[3] > x[2]).length; out.priceDown = out.price.filter(x => x[3] < x[2]).length;
    if (!q.get("full")) { out.price = out.price.slice(0, 40); out.missingList = out.missingList.slice(0, 60); }
    res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(out, null, 1)); })();
  if (req.method !== "POST") { res.statusCode = 405; return res.end(); }
  let j = null;
  try {
    if (req.body && typeof req.body === "object") j = req.body;
    else if (typeof req.body === "string") j = JSON.parse(req.body.slice(0, 20000));
    else { let body = ""; for await (const c of req) { body += c; if (body.length > 20000) break; } j = JSON.parse(body.slice(0, 20000)); } console.log("DIAG " + JSON.stringify(j).slice(0, 15000)); } catch { console.log("DIAG bad"); }
  res.statusCode = 204; res.end();
}

import { safeFetch, parseRobots, robotsAllows } from "../lib/http.js";
async function probeMytheresa(res) {
  const H = "https://www.mytheresa.com", domains = ["www.mytheresa.com", "mytheresa.com"], out = { at: new Date().toISOString() };
  const look = async (name, url, types) => {
    try { const r = await safeFetch(url, { domains, types, maxBytes: 6_000_000, lang: "en-GB,en;q=0.9" });
      const t = r.text || ""; out[name] = { status: r.status, type: r.type, bytes: t.length, ldjson: (t.match(/application\/ld\+json/g) || []).length, product: /"@type"\s*:\s*"Product"/.test(t), price: (t.match(/"price"\s*:\s*"?([\d.,]+)/) || [])[1] || null, currency: (t.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/) || [])[1] || null,
        title: (t.match(/<title[^>]*>([^<]{0,160})/i) || [])[1] || null, text: t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400), scripts: (t.match(/<script[^>]*src="([^"]+)"/gi) || []).slice(0, 6).map(x => x.replace(/.*src="/, "").slice(0, 120)),
        challenge: /captcha|px-captcha|perimeterx|_abck|akamai|access denied|cf-chl|are you a human/i.test(t), head: t.slice(0, 160).replace(/\s+/g, " ") }; return t; }
    catch (e) { out[name] = { error: String(e && e.message || e).slice(0, 200) }; return ""; }
  };
  const rb = await look("robots", H + "/robots.txt", ["text/plain", "text/html"]);
  if (rb) { const R = parseRobots(rb); out.robotsRules = rb.split("\n").filter(l => /^(user-agent|disallow|allow|sitemap|crawl-delay)/i.test(l.trim())).slice(0, 60);
    out.allowed = { women: robotsAllows(R, "/euro/en/women/clothing"), product: robotsAllows(R, "/euro/en/women/x-p00123456") }; }
  const sm = (rb.match(/sitemap:\s*(\S+)/i) || [])[1];
  const smx = sm ? await look("sitemap", sm, ["application/xml", "text/xml", "text/plain"]) : "";
  const locs = (smx.match(/<loc>([^<]+)<\/loc>/g) || []).map(x => x.slice(5, -6)); out.sitemapLocs = locs.slice(0, 80); out.sitemapCount = locs.length;
  const psm = locs.find(u => /euro|en-de|de-en/i.test(u) && /product/i.test(u) && !/\.gz$/.test(u)) || locs.find(u => /product/i.test(u) && !/\.gz$/.test(u));
  let firstProduct = null;
  if (psm) { const px = await look("productSitemap", psm, ["application/xml", "text/xml", "text/plain"]); const pl = (px.match(/<loc>([^<]+)<\/loc>/g) || []).map(x => x.slice(5, -6)); out.productSitemapCount = pl.length; out.productSitemapSample = pl.slice(0, 5); firstProduct = pl.find(u => /-p\d{6,}/.test(u)) || pl[0] || null; }
  const cat = await look("category", H + "/euro/en/women/clothing", ["text/html"]);
  const purl = (cat.match(/href="(\/euro\/en\/women\/[^"]*-p\d{8}[^"]*)"/) || [])[1];
  const prod = purl ? H + purl : firstProduct;
  if (prod && domains.some(d => prod.includes("//" + d + "/"))) { const pt = await look("product", prod, ["text/html"]); out.productUrl = prod;
    const lds = (pt.match(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) || []).map(x => x.replace(/^<script[^>]*>|<\/script>$/gi, "")); out.productLd = lds.map(x => x.slice(0, 1500)); out.nextData = /__NEXT_DATA__/.test(pt); }
  console.log("PROBE " + JSON.stringify(out).slice(0, 12000));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

// какие европейские мультибренды отдают открытый каталог (как Sporty & Rich): фиксированный список, только чтение, через обычную проверку поставщика
import { detectSupplier } from "../lib/suppliers.js";
const SHOP_CANDIDATES = [
  ["smets.lu", "voostore.com", "andreas-murkudis.com", "jades24.com", "apropos-store.com", "lodenfrey.com", "julian-fashion.com", "antonioli.eu", "coltortiboutique.com", "giglio.com", "baseblu.com", "tizianafausti.com"],
  ["genteroma.com", "leam.com", "biffi.com", "dante5.com", "suitnegozi.com", "eraldo.com", "wiseboutique.com", "nugnes1920.com", "thedoublef.com", "vitkac.com", "eleonorabonucci.com", "modes.com"],
  ["lyst.com", "cettire.com", "24s.com", "luisaviaroma.com", "ssense.com", "brownsfashion.com", "theluxurycloset.com", "zalando-lounge.de", "breuninger.com", "ekseption.es", "stefaniamode.com", "boutiquematerfamilias.com"]
];
async function probeShops(res, part) {
  const list = SHOP_CANDIDATES[part] || SHOP_CANDIDATES[0], t0 = Date.now();
  const out = await Promise.all(list.map(async h => {
    try { const r = await Promise.race([detectSupplier("https://" + h), new Promise(r => setTimeout(r, 45000, { ok: false, reason: "долго не отвечает" }))]);
      return { host: h, ok: !!r.ok, currency: r.currency || null, eu: !!r.euPrices, market: r.market || null, geoEu: !!r.geoEu, sample: r.sample || 0, vendors: (r.vendors || []).slice(0, 25), vendorCount: r.vendorCount || 0, reason: r.reason || null };
    } catch (e) { return { host: h, ok: false, reason: String(e && e.message || e).slice(0, 160) }; }
  }));
  console.log("PROBE shops " + JSON.stringify(out.map(o => [o.host, o.ok, o.currency, o.vendorCount])).slice(0, 3000));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify({ ms: Date.now() - t0, out }, null, 1));
}

// сколько товаров ключевых брендов у открытого магазина (только из списка выше): листаем products.json, считаем товары в наличии
const KEY_BRANDS = { gucci: "Gucci", prada: "Prada", "saint laurent": "Saint Laurent", "miu miu": "Miu Miu", loewe: "Loewe", "bottega veneta": "Bottega Veneta", "the row": "The Row", balenciaga: "Balenciaga", valentino: "Valentino", "valentino garavani": "Valentino", fendi: "Fendi", "brunello cucinelli": "Brunello Cucinelli", "loro piana": "Loro Piana", "loropiana": "Loro Piana", khaite: "Khaite", "phoebe philo": "Phoebe Philo", celine: "Celine", "alaïa": "Alaïa", alaia: "Alaïa", moncler: "Moncler", toteme: "Toteme" };
async function probeCount(res, host) {
  const ok = SHOP_CANDIDATES.flat().includes(host); const out = { host, ok, total: 0, inStock: 0, brands: {}, pages: 0, complete: false };
  if (ok) { const t0 = Date.now();
    for (let page = 1; page <= 120 && Date.now() - t0 < 50000; page++) {
      let list = [];
      try { const r = await safeFetch(`https://${host}/products.json?limit=250&page=${page}`, { domains: [host, "www." + host], types: ["application/json"], maxBytes: 12_000_000, timeoutMs: 12000 }); list = JSON.parse(r.text || "{}").products || []; }
      catch (e) { out.error = String(e && e.message || e).slice(0, 160); break; }
      out.pages = page; if (!list.length) { out.complete = true; break; }
      for (const p of list) { out.total++; const live = (p.variants || []).some(v => v.available); if (live) out.inStock++;
        const b = KEY_BRANDS[String(p.vendor || "").toLowerCase().trim()]; if (b && live) out.brands[b] = (out.brands[b] || 0) + 1; }
      await new Promise(r => setTimeout(r, 250));
    }
  }
  console.log("PROBE count " + JSON.stringify(out));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

// сайт Saint Laurent: robots.txt, карта сайта, страница сумок — только чтение, без обхода защиты
async function probeYsl(res) {
  const H = "https://www.ysl.com", domains = ["www.ysl.com", "ysl.com"], out = {};
  const look = async (name, url, types) => {
    try { const r = await safeFetch(url, { domains, types, maxBytes: 8_000_000, lang: "en-GB,en;q=0.9" }); const t = r.text || "";
      out[name] = { status: r.status, bytes: t.length, title: (t.match(/<title[^>]*>([^<]{0,160})/i) || [])[1] || null, ld: (t.match(/application\/ld\+json/g) || []).length, products: (t.match(/"@type"\s*:\s*"Product"/g) || []).length,
        links: [...new Set((t.match(/href="([^"]*\/[^"]*-[A-Z0-9]{6,}[^"]*\.html)"/g) || []).map(x => x.slice(6, -1)))].slice(0, 5), text: t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) }; return t; }
    catch (e) { out[name] = { error: String(e && e.message || e).slice(0, 200) }; return ""; }
  };
  const rb = await look("robots", H + "/robots.txt", ["text/plain", "text/html"]);
  out.robotsRules = rb.split("\n").filter(l => /^(user-agent|disallow|allow|sitemap)/i.test(l.trim())).slice(0, 40);
  if (rb) { const R = parseRobots(rb); out.allowed = robotsAllows(R, "/en-de/shop-women/handbags"); }
  const sm = (rb.match(/sitemap:\s*(\S+)/i) || [])[1]; if (sm) { const x = await look("sitemap", sm, ["application/xml", "text/xml", "text/plain"]); out.sitemapLocs = (x.match(/<loc>([^<]+)<\/loc>/g) || []).slice(0, 15).map(v => v.slice(5, -6)); }
  await look("bags", H + "/en-de/shop-women/handbags", ["text/html"]);
  console.log("PROBE ysl " + JSON.stringify(out).slice(0, 6000));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

// сводка по товарам в базе (только числа и примеры id/брендов, без личных данных): откуда товары, сколько пустых
import { getStore } from "../lib/store.js";
import { gunzipSync } from "node:zlib";
async function probeDb(res) {
  const store = await getStore(); const out = {};
  try { if (store.q) out.docs = await store.q(`{"all":count(*),"product":count(*[_type=="product"]),"ourProduct":count(*[_type=="product" && _id in path("product.**")]),"asset":count(*[_type=="sanity.imageAsset"]),"importItem":count(*[_type=="importItem"]),"importJob":count(*[_type=="importJob"]),"drafts":count(*[_id in path("drafts.**")]),"types":array::unique(*[]._type)}`); } catch (e) { out.docsError = String(e.message).slice(0, 200); }
  try {
    const all = await store.list("product", {}, { limit: 60000, fields: "_id, brand, title, status, category, images[0...1]{url}, offers[0...1]{sourceId}, manual, createdAt" });
    const cnt = (f) => { const m = {}; all.forEach(p => { const k = f(p); m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 25); };
    out.total = all.length;
    out.byPrefix = cnt(p => String(p._id).split(".").slice(0, 2).join(".").replace(/^(product\.(manual|u))\..*/, "$1"));
    out.bySource = cnt(p => (p.offers || [])[0]?.sourceId || "(нет источника)");
    out.byStatus = cnt(p => p.status || "(нет)");
    out.byCategory = cnt(p => p.category || "(нет)");
    out.noTitle = all.filter(p => !p.title).length; out.noBrand = all.filter(p => !p.brand).length; out.noImage = all.filter(p => !(p.images || []).length).length;
    out.emptyBySource = cnt(p => (!p.title || !(p.images || []).length) ? ((p.offers || [])[0]?.sourceId || "(нет источника)") : "_ok");
    out.topBrands = cnt(p => p.brand || "(нет)");
    out.samples = all.filter(p => !p.title || !(p.images || []).length).slice(0, 8).map(p => ({ id: String(p._id).slice(0, 60), brand: p.brand || null, title: (p.title || "").slice(0, 40), src: (p.offers || [])[0]?.sourceId || null, createdAt: p.createdAt || null }));
    const types = await store.list("source", {}, { limit: 200, fields: "_id, name, kind, custom{home}" }).catch(() => []);
    out.sources = types.map(t => ({ id: t._id, name: t.name, home: t.custom?.home || null }));
  } catch (e) { out.error = String(e && e.message || e).slice(0, 300); }
  console.log("PROBE db " + JSON.stringify(out).slice(0, 5000));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

// перенос Trend Büro в отдельную базу: шаг копирования (только своё, повторять до done) и сверка. После done шаг ничего не делает.
async function migrate(res, mode) {
  let out;
  try { const { stores, migrateStep, migrateVerify } = await import("../lib/migrate.js"); const { oldS, newS } = stores();
    out = mode === "step" ? await migrateStep(oldS, newS) : await migrateVerify(oldS, newS); }
  catch (e) { out = { error: String(e && e.message || e).slice(0, 300), cause: String(e && e.cause && (e.cause.code || e.cause.message) || "").slice(0, 120) }; }
  console.log("MIGRATE " + mode + " " + JSON.stringify(out).slice(0, 2000));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

// путь фото с кнопки: 1) хранилище принимает файл (крошечная картинка, сразу удаляется); 2) сервер скачивает фото Saint Laurent и Mytheresa по ссылке (без сохранения)
async function probePhoto(res) {
  const out = {}; const store = await getStore();
  try { const buf = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z", "base64");
    const up = await store.uploadImage(buf, { filename: "probe.jpg", contentType: "image/jpeg" }); out.upload = { ok: !!up.url, cdn: String(up.url || "").split("/").slice(0, 5).join("/") };
    if (up.assetId && store.del) await store.del(up.assetId).catch(() => {}); }
  catch (e) { out.upload = { ok: false, why: String(e.message).slice(0, 200) }; }
  const { fetchBinary } = await import("../lib/images.js");
  for (const [k, u] of [["ysl", "https://saint-laurent.dam.kering.com/asset/ba997059-975d-4e64-b3db-7b15dfb980a8/eCom/A00FMUAAHXH1000_A.jpg?v=1"], ["mytheresa", "https://www.mytheresa.com/image/1094/1238/100/c2/P00670061.jpg"]]) {
    try { const b = await fetchBinary(u, [new URL(u).hostname]); out[k] = { ok: true, type: b.type, kb: Math.round(b.buf.length / 1024) }; }
    catch (e) { out[k] = { ok: false, why: String(e.message).slice(0, 160) }; }
  }
  console.log("PROBE photo " + JSON.stringify(out));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

// фото для макетов (фиксированный список с наших поставщиков, уменьшенные) — base64, только чтение
const MOCK_IMGS = [
  "https://saint-laurent.dam.kering.com/asset/bc42d3ca-6b5a-48eb-b0b3-d81174a9fa85/Medium/A00FMTAAHXH1000_A.jpg?v=1",
  "https://saint-laurent.dam.kering.com/asset/00115dac-8c6c-441f-be31-9d9d672e7efc/Medium/A00FMUAAHXH6178_A.jpg?v=1",
  "https://saint-laurent.dam.kering.com/asset/ba997059-975d-4e64-b3db-7b15dfb980a8/Medium/A00FMUAAHXH1000_A.jpg?v=1",
  "https://saint-laurent.dam.kering.com/asset/5750f306-3f27-4613-87ac-98e10bf75afd/Medium/A00IJM1F4AW2557_A.jpg?v=2",
  "https://cdn.shopify.com/s/files/1/2185/2813/files/A1050U_01_b1_s1_a1_dFA26.jpg?v=1788430157&width=420",
  "https://cdn.shopify.com/s/files/1/2185/2813/files/A0891U_06645_b1_s1_a1_17016ab7-96c0-4018-9aa2-f65e77f61b63.jpg?v=1767195125&width=420",
  "https://cdn.shopify.com/s/files/1/2185/2813/files/W5561R_0968_b1_s1_a2_dSP26_m18_c32b2296-22b6-4fcb-8c01-6d0cd09c8590.jpg?v=1775104180&width=420",
  "https://cdn.shopify.com/s/files/1/2185/2813/files/A0158U_01_b1_s1_a191_dSP26.jpg?v=1776874071&width=420"
];
async function probeMockImgs(res) {
  const { fetchBinary } = await import("../lib/images.js");
  const out = await Promise.all(MOCK_IMGS.map(async u => { try { const b = await fetchBinary(u, [new URL(u).hostname]); return { u, type: b.type, kb: Math.round(b.buf.length / 1024), b64: b.buf.length < 400000 ? b.buf.toString("base64") : null }; } catch (e) { return { u, err: String(e.message).slice(0, 100) }; } }));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out));
}

// размеры у загруженных с сайта бренда товаров: сколько с размерами и без (только чтение), плюс разбор пары страниц без размеров
async function probeSizes(res, host, cat = "clothing") {
  const store = await getStore(); const out = { host };
  const list = await store.q(`*[_type=="product" && _id in path("product.**") && sourceUrl match $h]{_id,title,category,subcategory,sizes,sourceUrl,sizeDebug,_updatedAt}`, { h: "*" + host + "*" });
  const by = {}; for (const p of list) { const k = p.category || "?"; by[k] = by[k] || { with: 0, without: 0 }; (p.sizes && p.sizes.length ? by[k].with++ : by[k].without++); }
  out.total = list.length; out.byCat = by;
  const no = list.filter(p => p.category === cat && !(p.sizes && p.sizes.length)).sort((a, b) => String(b._updatedAt).localeCompare(String(a._updatedAt))), yes = list.filter(p => p.category === cat && p.sizes && p.sizes.length);
  out.noSamples = no.slice(0, 12).map(p => [p.title, p.sourceUrl, p._updatedAt]); out.debug = list.filter(p => p.sizeDebug && p.category === "clothing").sort((a, b) => String(b._updatedAt).localeCompare(String(a._updatedAt))).slice(0, 5).map(p => [p.title, p._updatedAt, p.sizeDebug]); out.yesSamples = yes.slice(0, 6).map(p => [p.title, p.sizes, p.sourceUrl]);
  const dom = host.replace(/^www\./, ""); out.pages = [];
  for (const p of [...no.slice(0, 3), ...yes.slice(0, 1)]) {
    try { const r = await safeFetch(p.sourceUrl, { domains: [dom, "www." + dom], types: ["text/html"], maxBytes: 8_000_000, lang: "en-GB,en;q=0.9" }); const t = r.text || "";
      const ld = (t.match(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi) || []).map(x => x.replace(/<[^>]+>/g, "")).join(" ");
      const sz = t.match(/"sizes"\s*:\s*(\[[^\]]{0,600}\])/);
      out.pages.push({ url: p.sourceUrl, had: !!(p.sizes && p.sizes.length), status: r.status, bytes: t.length, ldHasVariant: /hasVariant/.test(ld), ldSize: (ld.match(/"size"\s*:\s*"[^"]{0,20}"/g) || []).slice(0, 8), sizesJson: sz ? sz[1].slice(0, 400) : null,
        sizeWords: [...new Set((t.match(/"(?:size|sizeLabel|displayValue)"\s*:\s*"[^"]{1,12}"/g) || []))].slice(0, 15), vattr: (t.match(/"variationAttributes"[\s\S]{0,900}/) || [""])[0].replace(/\s+/g, " ").slice(0, 900), oneSize: /one ?size|taille unique|\bU\b"/i.test(t) });
    } catch (e) { out.pages.push({ url: p.sourceUrl, error: String(e && e.message || e).slice(0, 160) }); }
  }
  console.log("PROBE sizes " + JSON.stringify(out).slice(0, 6000));
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

// витрина: сколько товаров опубликовано и сколько реально попадает в каталог, по брендам (только числа)
async function probeCat(res) {
  const store = await getStore(); const out = {};
  const { toStorefront } = await import("../lib/catalog.js");
  const list = await store.list("product", { status: "published" }, { limit: 30000, fields: "_id, brand, title, sourceTitle, category, gender, images, variants, offers, pricing, overrides, status, publishedAt, stock, secPos" });
  const now = Date.now(), by = {}, shown = {}, why = {};
  for (const p of list) { const b = p.brand || "?"; by[b] = (by[b] || 0) + 1; const sf = toStorefront(p, now, { compact: true }); if (sf) shown[b] = (shown[b] || 0) + 1; else { const r = !p.pricing?.ua ? "no-price" : !(p.images || []).length ? "no-images" : p.overrides?.hidden ? "hidden" : "other"; why[r] = (why[r] || 0) + 1; } }
  // фото: откуда, дубли, примеры; новинки по брендам
  const hosts = {}, dup = {}, news = {}, samples = {};
  for (const p of list) { const sf = toStorefront(p, now, { compact: true }); if (!sf) continue; const b = p.brand || "?";
    const ims = (sf.im || []).map(String); ims.forEach(u => { const h = (u.match(/^https?:\/\/([^/]+)/) || [, u[0] === "~" ? "shopify" : "?"])[1]; hosts[h] = (hosts[h] || 0) + 1; });
    const names = ims.map(u => u.split("?")[0].split("/").pop().replace(/[-_]\d{2,4}x\d{0,4}|_\d{3,4}(?=\.)/g, "").toLowerCase());
    if (new Set(names).size < names.length || new Set(ims).size < ims.length) dup[b] = (dup[b] || 0) + 1;
    if (sf.isNew) news[b] = (news[b] || 0) + 1;
    if (!samples[b] || samples[b].length < 3) (samples[b] = samples[b] || []).push({ id: sf.id, t: sf.title, im: ims.slice(0, 4) }); }
  { const fam = {}, fb = {}; for (const p of list) { const sf = toStorefront(p, now, { compact: true }); if (sf && sf.fam) { fam[sf.fam] = (fam[sf.fam] || []); fam[sf.fam].push(sf.title + " · " + (sf.col || "?")); fb[sf.fam] = p.brand; } }
    const multi = Object.entries(fam).filter(([, l]) => l.length > 1); out.colorFamilies = { total: multi.length, byBrand: multi.reduce((a, [k]) => (a[fb[k]] = (a[fb[k]] || 0) + 1, a), {}), examples: multi.slice(0, 6).map(([, l]) => l.slice(0, 5)) }; }
  out.imgHosts = hosts; out.prodWithDupImgs = dup; out.isNewByBrand = news; out.samples = samples;
  out.published = list.length; out.noPublishedAt = list.filter(p => !p.publishedAt).length; out.brands = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([b, n]) => [b, n, shown[b] || 0]); out.notShown = why;
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

// фото с нашего хранилища: отвечает ли и что отдаёт (только cdn.sanity.io, без личных данных)
async function probeImg(res, u) {
  const out = { u };
  if (!/^https:\/\/cdn\.sanity\.io\/images\/[a-z0-9]+\/[a-z0-9_-]+\/[a-f0-9]+-\d+x\d+\.(jpg|png|webp)(\?[a-z0-9=&_.%-]*)?$/i.test(u)) out.error = "только фото cdn.sanity.io";
  else for (const v of [u, u + (u.includes("?") ? "&" : "?") + "w=400&fit=max&auto=format&q=82"]) {
    try { const r = await fetch(v, { headers: { "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", Accept: "image/avif,image/webp,image/*" } }); const b = await r.arrayBuffer();
      out[v === u ? "orig" : "w400"] = { status: r.status, type: r.headers.get("content-type"), bytes: b.byteLength, acao: r.headers.get("access-control-allow-origin") }; }
    catch (e) { out[v === u ? "orig" : "w400"] = { error: String(e.message).slice(0, 120) }; }
  }
  // маленькая копия (для проверки, что на фото — товар, а не пустая заглушка)
  if (!out.error) { try { const r = await fetch(u + (u.includes("?") ? "&" : "?") + "w=240&fm=jpg&q=70", { headers: { Origin: "https://trendburo-app.vercel.app" } }); out.cors = r.headers.get("access-control-allow-origin"); out.thumb = Buffer.from(await r.arrayBuffer()).toString("base64"); } catch (e) { out.thumbErr = String(e.message).slice(0, 80); } }
  res.setHeader("Content-Type", "application/json; charset=utf-8"); res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}

async function pgMig(res, mode) {
  res.setHeader("Content-Type", "application/json; charset=utf-8"); let out;
  try {
    const { sanityStore, pgUrl } = await import("../lib/store.js"); const { PgStore, lazyNeon } = await import("../lib/pgstore.js");
    if (!pgUrl()) throw new Error("Нет DATABASE_URL — база Neon не подключена к проекту");
    const pg = new PgStore({ exec: lazyNeon(pgUrl()) }), san = sanityStore();
    const m = await import("../lib/pgmigrate.js");
    if (mode === "stats") out = { backend: process.env.DB_BACKEND || "sanity", pg: await pg.stats() };
    else if (mode === "step") out = await m.pgMigrateStep(san, pg);
    else if (mode === "delta") { const st = await pg.get("settings.pgmigrate"); if (!st?.startedAt) throw new Error("Сначала step"); out = await m.pgMigrateDelta(san, pg, st.startedAt); }
    else out = await m.pgMigrateVerify(san, pg);
  } catch (e) { out = { error: String(e.message).slice(0, 300) }; }
  console.log("[pgmig]", mode, JSON.stringify(out).slice(0, 1500)); // только количества, без данных
  res.statusCode = 200; res.end(JSON.stringify(out, null, 1));
}
/** Страница переезда: открыть один раз — сама гоняет step до конца, затем verify. Показывает только количества. */
function pgRunPage(res) {
  res.setHeader("Content-Type", "text/html; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); res.statusCode = 200;
  res.end(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Переезд базы</title>
<body style="font:16px/1.5 system-ui;padding:20px;max-width:560px;margin:auto;background:#f2f3f4;color:#26282c"><h2>Переезд базы в Neon</h2><div id=s>Начинаю…</div><pre id=o style="white-space:pre-wrap;font-size:12px"></pre>
<script>const s=document.getElementById('s'),o=document.getElementById('o');const j=m=>fetch('?pgmig='+m+'&t='+Date.now()).then(r=>r.json());
(async()=>{let r,i=0;do{r=await j('step');if(r.error){s.textContent='Ошибка: '+r.error;return}s.textContent='Перенесено документов: '+(r.copied||0)+(r.done?' — готово':' …');}while(!r.done&&++i<60);
const d=await j('delta');s.textContent+=' · догнал изменений: '+(d.copied||0)+' · сверяю…';const v=await j('verify');s.textContent=v.ok?'✅ Готово, всё сходится. Можно закрыть страницу.':'⚠️ Есть расхождения — Claude посмотрит.';o.textContent=Object.entries(v.types||{}).map(([k,x])=>k+': '+x.sanity+' → '+x.postgres+(x.ok?'':' ✗')).join('\\n');})();</script>`);
}
