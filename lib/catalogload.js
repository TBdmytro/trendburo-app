/**
 * Простая загрузка каталога поставщика порциями — без фоновых задач, блокировок и очередей.
 * Админка просит «страницу N раздела R», сервер за один запрос: читает страницу у магазина,
 * собирает товары и сразу записывает их в «Товары». Остановка = админка просто не просит следующую.
 * Каждая порция независима: повтор безопасен (товар с тем же адресом перезаписывается, дублей нет).
 */
import { sourceWith, ADAPTERS, makeNet, assertEuPrices } from "./sources.js";
import { buildItem } from "./pipeline.js";
import { publishItems } from "./publish.js";
import { getFx, refreshFx } from "./fx.js";
import { upgradeEuSource } from "./suppliers.js";

/** Сколько разных названий полей занимает каждый тип документов (лимит Sanity — 2000 на всю базу). */
export async function dbStats(store) {
  if (!store.exportAll) return null;
  const docs = await store.exportAll();
  const all = new Set(), by = {};
  const walk = (o, p, set) => { if (Array.isArray(o)) o.forEach(x => walk(x, p + "[]", set)); else if (o && typeof o === "object") for (const k in o) walk(o[k], p + "." + k, set); else set.add(p + ":" + (o === null ? "null" : typeof o)); };
  for (const d of docs) { if (String(d._type || "").startsWith("sanity.") || String(d._id).startsWith("_.")) continue; const t = d._type || "?"; const set = by[t] ||= new Set(); walk(d, "", set); }
  for (const [t, set] of Object.entries(by)) set.forEach(x => all.add(t + x));
  return { total: all.size, docs: docs.length, byType: Object.entries(by).map(([t, set]) => ({ type: t, fields: set.size, docs: docs.filter(d => d._type === t).length })).sort((x, y) => y.fields - x.fields) };
}

/**
 * Разовый перевод базы на новый формат словарей (см. toDb в store.js) — по частям, не дольше budgetMs за вызов
 * (у сервера 60 секунд на запрос). Прогресс хранится в settings.dbv, следующий вызов продолжает с того же места.
 * База упёрлась в лимит 2000 названий полей, поэтому сначала только освобождаем место:
 *  1) удаляем служебные записи старых загрузок (задачи и их промежуточные позиции);
 *  2) товары записываем без наличия по размерам (новых названий не добавляет, старые уходят);
 *  3) товары записываем целиком уже в новом формате. Ни один товар не удаляется.
 */
/** Можно ли уже записывать новые товары: старые словари из базы убраны (шаг «full» только восстанавливает наличие у старых товаров). */
export async function dbReady(store) {
  const st = await store.get("settings.dbv");
  return !!st && (st.v >= 3 || ["full", "done"].includes(st.step));
}

export async function migrateDb(store, { budgetMs = 35000 } = {}) {
  const t0 = Date.now(), left = () => Date.now() - t0 < budgetMs;
  const st = (await store.get("settings.dbv")) || { _id: "settings.dbv", _type: "settings", v: 0 };
  if (st.v >= 3) return { done: true, ready: true };
  st.step ||= "clean"; st.removed ||= 0; st.fixed ||= 0;
  const save = () => store.put({ _id: st._id, _type: "settings", v: st.v || 0, step: st.step, removed: st.removed, fixed: st.fixed, cursor: st.cursor || "", at: new Date().toISOString() });
  const plain = d => { const { _rev, _createdAt, _updatedAt, ...x } = d; return x; };
  if (st.step === "clean") {
    for (const t of ["importJob", "importItem"]) {
      while (left()) { const ids = (await store.list(t, {}, { fields: "_id", limit: 200 })).map(x => x._id); if (!ids.length) break; await store.delMany(ids); st.removed += ids.length; }
    }
    if (left()) { st.step = "strip"; st.cursor = ""; }
    await save(); if (!left()) return { done: false, ready: false, step: st.step, removed: st.removed, fixed: st.fixed };
  }
  const ids = (await store.list("product", {}, { fields: "_id", limit: 50000, order: "_id asc" })).map(p => p._id);
  for (const step of ["strip", "full"]) {
    if (st.step !== step) continue;
    let i = st.cursor ? ids.findIndex(x => x > st.cursor) : 0; if (i < 0) i = ids.length;
    while (i < ids.length && left()) {
      const docs = await store.getMany(ids.slice(i, i + 25));
      // strip: наличие убираем из полей, но сохраняем строкой в _av (одно постоянное поле) — full вернёт его на место
      await store.putMany(docs.map(d => step === "strip" ? { ...plain(d), offers: (d.offers || []).map(({ availability, _av, ...o }) => availability !== undefined ? { ...o, _av: JSON.stringify(availability) } : (_av ? { ...o, _av } : o)) } : plain(d)));
      if (step === "full") st.fixed += docs.length;
      st.cursor = ids[Math.min(i + 25, ids.length) - 1]; i += 25;
    }
    if (i >= ids.length) { st.step = step === "strip" ? "full" : "done"; st.cursor = ""; if (st.step === "done") st.v = 3; }
    await save();
    if (!left() && st.step !== "done") return { done: false, ready: st.step === "full", step: st.step, removed: st.removed, fixed: st.fixed };
  }
  return { done: st.v >= 3, ready: st.v >= 3 || st.step === "full", step: st.step, removed: st.removed, fixed: st.fixed };
}

/**
 * Место в базе: у бесплатной базы есть предел числа записей. Служебные записи загрузок (строки предпросмотра уже опубликованных
 * товаров, старые задачи) удаляем — товары, баннеры и заказы не трогаем. В журнал — сколько чего лежит в базе.
 */
/** Удалённые в админке товары: запоминаем, чтобы ночная и ручная загрузка каталога не возвращала их снова (скрытыми). */
export async function rememberDeleted(store, ids) {
  if (!ids?.length) return;
  const d = (await store.get("settings.deleted")) || { _id: "settings.deleted", _type: "settings", ids: [] };
  const set = new Set(d.ids || []); ids.forEach(i => set.add(i));
  await store.put({ _id: d._id, _type: "settings", ids: [...set].slice(-30000), at: new Date().toISOString() });
}
/** «Взять снова»: забыть, что вы удаляли товары этого сайта (product.manual.<сайт>-…) — кнопка снова сможет их добавить. */
export async function forgetDeleted(store, prefix) {
  const d = await store.get("settings.deleted"); if (!d?.ids?.length || !prefix) return 0;
  const keep = d.ids.filter(i => !i.startsWith(prefix)), n = d.ids.length - keep.length;
  if (n) await store.put({ _id: d._id, _type: "settings", ids: keep, at: new Date().toISOString() });
  return n;
}
export async function deletedSet(store) { return new Set(((await store.get("settings.deleted")) || {}).ids || []); }

export async function freeSpace(store, { budgetMs = 15000 } = {}) {
  const t0 = Date.now(), left = () => Date.now() - t0 < budgetMs; let removed = 0;
  const week = new Date(Date.now() - 7 * 864e5).toISOString(), day = new Date(Date.now() - 864e5).toISOString();
  try {
    if (store.q) console.log("DBCOUNT " + JSON.stringify(await store.q(`{"all":count(*),"product":count(*[_type=="product" && _id in path("product.**")]),"foreignProduct":count(*[_type=="product" && !(_id in path("product.**"))]),"importItem":count(*[_type=="importItem"]),"importJob":count(*[_type=="importJob"]),"asset":count(*[_type=="sanity.imageAsset"]),"drafts":count(*[_id in path("drafts.**")]),"lead":count(*[_type=="lead"])}`)));
    // строки предпросмотра: уже опубликованные, отменённые — и всё старше недели (кроме ожидающих проверки свежих)
    const items = store.q
      ? await store.q(`*[_type=="importItem" && (defined(publishedAs) || createdAt < $week || kind in ["error","excluded"])][0...4000]._id`, { week })
      : (await store.list("importItem", {}, { fields: "_id, publishedAs, createdAt, kind" })).filter(i => i.publishedAs || i.createdAt < week || ["error", "excluded"].includes(i.kind)).map(i => i._id);
    for (let i = 0; i < items.length && left(); i += 200) { await store.delMany(items.slice(i, i + 200)); removed += Math.min(200, items.length - i); }
    const jobs = (await store.list("importJob", {}, { fields: "_id, status, finishedAt, createdAt" })).filter(j => ["done", "cancelled", "failed"].includes(j.status) && (j.finishedAt || j.createdAt || "") < day).map(j => j._id);
    if (jobs.length && left()) { await store.delMany(jobs.slice(0, 200)); removed += Math.min(200, jobs.length); }
  } catch (e) { console.log("DBCLEAN error " + String(e && e.message || e).slice(0, 200)); }
  console.log("DBCLEAN " + JSON.stringify({ removed, ms: Date.now() - t0 }));
  return removed;
}

export async function loadCatalogPage(store, sourceId, { handle = "__all__", page = 1, limit = 50, fetchImpl = fetch, now = new Date().toISOString() } = {}) {
  // база ещё готовится — этот вызов целиком уходит на подготовку, админка сразу попросит ту же страницу снова
  const mig = (await dbReady(store)) ? { ready: true } : await migrateDb(store);
  if (!mig.ready) return { found: 0, saved: 0, published: 0, filtered: 0, skipped: 0, errors: [], more: true, migrating: mig };
  // первая страница: сначала освобождаем место в базе от служебных записей прошлых загрузок
  if ((Number(page) || 1) === 1) await freeSpace(store);
  let settings = await store.get("source." + sourceId);
  // магазин в долларах: на первой странице проверяем, отдаёт ли он цены Германии (тогда — европейский прайс без курса)
  if ((Number(page) || 1) === 1) settings = await upgradeEuSource(store, sourceId, settings, { fetchImpl });
  const src = sourceWith(settings, sourceId);
  if (src.adapter !== "shopify" || !src.catalog) throw new Error("Порционная загрузка — только для поставщиков, подключённых по ссылке");
  if (src.shopCurrency && src.shopCurrency !== "EUR") { await refreshFx(store, { fetchImpl }).catch(() => {}); src.fx = await getFx(store); }
  const net = makeNet({ fetchImpl });
  // Европа по стране посетителя: на первой странице раздела убеждаемся, что магазин отдаёт евро
  if (src.geoEu && (Number(page) || 1) === 1) await assertEuPrices(src, net);
  const nonEu = !!(src.shopCurrency && src.shopCurrency !== "EUR");
  const { raws, more, seen = [], jsFail = 0 } = await ADAPTERS.shopify.collectionPage(src, String(handle || "__all__"), Math.max(1, Number(page) || 1), net, Math.min(250, Math.max(20, Number(limit) || 100)));

  const pricingCfg = (await store.get("settings.pricing"))?.config || null;
  const onlyCats = src.cats?.length ? src.cats : null;
  const onlyBrands = src.brands?.length ? src.brands.map(b => String(b).toLowerCase()) : null;
  const cache = new Map();
  const existingFor = async brand => { const k = brand || "_"; if (!cache.has(k)) cache.set(k, await store.list("product", brand ? { brand } : {}, { fields: "_id, brand, modelSku, gtin, title, sourceTitle, overrides, pricing, variants[]{sku, gtin}" })); return cache.get(k); };

  const out = { found: raws.length, saved: 0, published: 0, filtered: 0, skipped: 0, errors: [], more: !!more, seen, jsFail };
  const gone = await deletedSet(store);  // удалённые админом — не возвращаем
  // бренды, которые вы удалили целиком, — новые товары этих брендов не берём
  const { brandKey } = await import("./normalize.js"); const blocked = new Set(((await store.get("settings.blockedBrands")) || {}).list || []);
  const built = [];
  for (const raw of raws) {
    const item = buildItem(raw, src, { existing: await existingFor(src.brand || raw.brand), pricingCfg, now, jobId: "catalog", urlHints: handle === "__all__" ? "" : handle });
    // фильтр поставщика не пускает новые товары; уже загруженные обновляем (например, если поменялась категория)
    if (item.kind !== "update" && ((onlyCats && !onlyCats.includes(item.model.category)) || (onlyBrands && !onlyBrands.includes(String(item.model.brand || "").toLowerCase())))) { out.filtered++; continue; }
    if (item.kind === "error" || item.kind === "excluded") { out.skipped++; continue; }
    if (item.kind !== "update" && (gone.has(item.model._id) || blocked.has(brandKey(item.model.brand)))) { out.skipped++; out.deleted = (out.deleted || 0) + 1; continue; }
    built.push(item);
  }
  if (!built.length) return out;
  // поставщик только что перешёл на прайс Германии: цены уже опубликованных товаров не меняем сами — обновления ждут проверки
  if (settings?.custom?.euReview && settings?.autoUpdate === false) {
    const live = new Set();
    for (const it of built) if (it.kind === "update" && it.match?.matchId) { const pr = await store.get(it.match.matchId).catch(() => null); if (pr && pr.status === "published") live.add(it._id); }
    if (live.size) { for (const it of built.filter(i => live.has(i._id))) await store.put(it); out.held = (out.held || 0) + live.size; built.splice(0, built.length, ...built.filter(i => !live.has(i._id))); }
    if (!built.length) return out;
  }

  // запись как до 13:45, когда сохранились первые 118: каждый товар читается и записывается отдельно, по очереди
  const auto = !!settings?.autoPublish && !nonEu, ready = i => i.pricing.ua > 0 && !i.pricing.blocked && !i.pricing.needsReview && i.model.images.length;
  const opts = { by: auto ? "автовыгрузка" : "каталог поставщика", fetchImpl, pricingCfg, items: Object.fromEntries(built.map(i => [i._id, i])), catalog: true, src, now };
  // скрытое человеком (владелец, менеджер, Claude) остаётся скрытым; снова на витрину — новое, ещё не показанное и снятое автообновлением («нет у бренда»), когда вернулось
  const AUTO_BY = /^(каталог поставщика|автовыгрузка|расписание|автообновление|Claude: перенос)/;
  const upIds = auto ? built.filter(i => i.kind === "update" && i.match?.matchId).map(i => i.match.matchId) : [];
  const keepHidden = new Set();
  if (upIds.length) for (const p of (await store.getMany(upIds)).filter(Boolean)) {
    if (p.status === "published") continue;
    const last = [...(p.history || [])].reverse().find(h => ["status", "publish", "draft"].includes(h.action));
    if (last && !AUTO_BY.test(String(last.by || ""))) keepHidden.add(p._id);
  }
  const pubIds = auto ? built.filter(i => ready(i) && !(i.kind === "update" && keepHidden.has(i.match?.matchId))).map(i => i._id) : [], draftIds = built.map(i => i._id).filter(id => !pubIds.includes(id));
  // по 6 товаров одновременно, каждый — отдельной записью; чтобы уложиться в 60 секунд сервера
  const r = [], jobs = [...pubIds.map(id => [id, "published"]), ...draftIds.map(id => [id, "draft"])];
  const one = async ([id, status]) => {
    try { r.push(...await publishItems(store, [id], { ...opts, status })); }
    catch (e) { r.push({ id, ok: false, reason: "Не сохранён " + (built.find(i => i._id === id)?.model.title || "") + ": " + e.message }); }
  };
  for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(one));
  for (const x of r) {
    if (!x.ok) { if (x.reason) out.errors.push(x.reason); continue; }
    out.saved++; if (x.status === "published") out.published++;
  }
  // отметка для админки: когда и сколько загружено
  if (settings) { await store.patchMany([settings._id], { lastCatalogAt: now }).catch(() => {}); }
  out.errors = out.errors.slice(0, 5);
  return out;
}

/** Разовое выравнивание названий брендов у уже загруженных товаров (см. canonBrand): «Sporty-&-Rich» → «Sporty & Rich». */
export async function fixBrands(store, { limit = 5000 } = {}) {
  const { canonBrand, detectSubcategory, SUBVER, headCategory } = await import("./normalize.js");
  const { singleBrand } = await import("./suppliers.js");
  // один запрос на все товары (раньше было три — «Товары» открывались долго)
  const all = await store.list("product", {}, { limit: 60000, fields: "_id, brand, title, sourceTitle, description, category, subcategory, subVer, subFor, webSections, overrides, status, createdAt, images[0...1]{url}, offers[0...1]{sourceId}" });
  // сайт одного бренда (Sporty & Rich, Alo): у поставщика один бренд — у всех его товаров он же
  const want = new Map();
  for (const s of await store.list("sourceSettings", {}, { limit: 500, fields: "_id, sourceId, custom" }).catch(() => [])) {
    if (!s.custom) continue;
    const mine = all.filter(p => (p.offers || [])[0]?.sourceId === s.sourceId);
    let b = s.custom.brand || null;
    if (!b && mine.length >= 20) { b = singleBrand(mine.map(p => p.brand)); if (b) { const doc = await store.get(s._id); if (doc?.custom && !doc.custom.brand) { doc.custom.brand = b; await store.put(doc); } } }
    if (b) for (const p of mine) want.set(p._id, b);
  }
  const target = p => want.get(p._id) || canonBrand(p.brand);
  const items = [], put = (id, set) => { const ex = items.find(x => x.id === id); if (ex) Object.assign(ex.set, set); else items.push({ id, set }); };
  for (const p of all) if (p.brand && target(p) !== p.brand) put(p._id, { brand: target(p) });
  // товары с кнопки «В Trend Büro», ошибочно попавшие в одежду (раньше «coated canvas» считалось «coat»): сумка по описанию → «Сумки»
  const BAG = /\b(bags?|handbags?|totes?|clutch(es)?|crossbody|shoulder bag|hobo|cabas|pouch(es)?|backpacks?)\b/i, CLOTH = /\b(dress(es)?|coats?|jackets?|pants|trousers|jeans|knitwear|sweaters?|shirts?|t-shirts?|skirts?|shorts|blazers?|suits?|swimwear)\b/i;
  for (const p of all) if (/^product\.manual\.[a-z0-9]+-/.test(p._id) && (p.overrides?.category || p.category) === "clothing" && !p.overrides?.category && BAG.test((p.title || "") + " " + (p.description || "")) && !CLOTH.test(p.title || "")) { put(p._id, { category: "bags" }); p.category = "bags"; }
  // одежда, попавшая в «Украшения», «Другое», «Аксессуары» (раньше в названиях не узнавались боди, майки, кардиганы…): по главному слову названия → «Одежда»
  const HEADCLOTH = /\b(dress(es)?|gowns?|coats?|trench(es)?|parkas?|capes?|jackets?|blazers?|bombers?|blousons?|vests?|gilets?|pants|trousers|jeans|shorts|bermudas?|skirts?|knit(wear)?|sweaters?|jumpers?|cardigans?|pullovers?|hoodies?|sweatshirts?|shirts?|t-shirts?|tees?|tops?|tanks?|camis?|camisoles?|polos?|blouses?|bodysuits?|lingerie|bras?|bralettes?|briefs|corsets?|bustiers?|leggings?|joggers?|tracksuits?|jumpsuits?|swim(wear|suits?)?|bikinis?)\b/i;
  const HEADOTHER = /\b(rings?|earrings?|necklaces?|bracelets?|brooch(es)?|cuffs?|belts?|scarf|scarves|hats?|caps?|gloves?|wallets?|card ?(holder|case)s?|bags?|books?|candles?|sunglasses|keychains?|key ?rings?|socks?)\b/i;
  for (const p of all) {
    if (!/^product\.manual\.[a-z0-9]+-/.test(p._id) || p.overrides?.category) continue;
    if (p.category === "clothing") { // «Knitted Runners» — обувь: название говорит «обувь/сумка», а главного слова одежды нет
      if (!headCategory(p.title) && !headCategory(p.sourceTitle)) { const { detectCategory } = await import("./normalize.js"); const tc = detectCategory(p.title); if (tc === "shoes" || tc === "bags") { put(p._id, { category: tc }); p.category = tc; } }
      continue; }
    // из сумок и обуви — только по главному слову названия («Kapuzenjacke mit Reißverschluss» с «Tasche» в описании — куртка)
    if (["bags", "shoes"].includes(p.category)) { if (headCategory(p.title) === "clothing" || headCategory(p.sourceTitle) === "clothing") { put(p._id, { category: "clothing" }); p.category = "clothing"; } continue; }
    if (!["jewelry", "other", "accessories", "fragrance"].includes(p.category)) continue;
    const head = String(p.title || "").toLowerCase().split(/\s+(?:in|with|featuring|and|from|for)\s+/)[0];
    // + немецкие/французские названия (Rock, Hose, Kleid, Bluse, Jacke, Poloshirt…) — см. headCategory
    if ((HEADCLOTH.test(head) && !HEADOTHER.test(head)) || headCategory(p.title) === "clothing" || headCategory(p.sourceTitle) === "clothing") { put(p._id, { category: "clothing" }); p.category = "clothing"; }
  }
  // предмет в названии решает окончательно: «Wendegürtel» из денима — ремень, «Fischerhut» — шляпа, «Horizon 55 Koffer» — дорожная сумка,
  // «Uhrenetui» — аксессуар (не часы). Шапка без слова-предмета («Monogram aus Denim mit Monogram-Blüten») — по разделу сайта бренда («Hüte», «Gürtel», «Schals» → аксессуары)
  { const { objCategory } = await import("./normalize.js"); const ACC_SEC = /\/(accessoires|accessories|accessori|accesorios)\/|g[uü]rtel|gurtel|hute|h[uü]te|m[uü]tzen|schals|scarves|belts|hats/i;
    for (const p of all) {
      if (!/^product\.manual\.[a-z0-9]+-/.test(p._id) || p.overrides?.category) continue;
      let oc = objCategory(p.title) || objCategory(p.sourceTitle);
      if (!oc && p.category === "clothing" && !headCategory(p.title) && !headCategory(p.sourceTitle) && ACC_SEC.test((p.webSections || []).join(" "))) oc = "accessories";
      if (oc && oc !== p.category && ["clothing", "shoes", "bags", "accessories", "watches", "other"].includes(p.category || "other")) { put(p._id, { category: oc }); p.category = oc; } } }
  // подраздел (футболки, куртки, тоуты, кроссовки…): по названию, потом по разделу сайта, потом по описанию.
  // Пересчитываем, когда поменялись правила (SUBVER) или категория; выставленный вручную подраздел не трогаем.
  for (const p of all) {
    if (p.overrides?.subcategory) continue;
    const c = p.overrides?.category || p.category; if (!c) continue; if (p.subVer === SUBVER && p.subFor === c && p.subcategory) continue;
    const sec = (p.webSections || []).slice(-1).join(" ").toLowerCase().split(/[/_-]+/).reverse();
    const sub = detectSubcategory(c, p.sourceTitle || p.title, p.title, sec, p.description) || null;
    if (sub !== (p.subcategory || null) || p.subVer !== SUBVER || p.subFor !== c) put(p._id, { subcategory: sub, subVer: SUBVER, subFor: c || null });
  }
  // дубли с сайтов брендов: одна и та же вещь под двумя артикулами (у LV бывает: 1AIX14 и 1AIX16 — те же фото, цена и размеры) — оставляем одну, вторую прячем (видно в админке: «дубль …»)
  { const G = new Map();
    for (const p of all) { const u = p.images?.[0]?.url; if (!u || !/^product\.manual\.[a-z0-9]+-/.test(p._id) || p.overrides?.hidden || p.overrides?.notDup) continue; const k = (p.brand || "") + "|" + u; if (!G.has(k)) G.set(k, []); G.get(k).push(p); }
    const score = p => (p.status === "published" ? 4 : 0) + (/[äöüß]/i.test(p.title || "") ? 0 : 1);
    for (const arr of G.values()) { if (arr.length < 2) continue; arr.sort((a, b) => (score(b) - score(a)) || String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
      for (const p of arr.slice(1)) put(p._id, { overrides: { ...(p.overrides || {}), hidden: true, dupOf: arr[0]._id } }); } }
  const todo = items.slice(0, limit);
  if (todo.length && store.patchEach) await store.patchEach(todo);
  if (todo.length) console.log("BRANDFIX " + JSON.stringify({ fixed: todo.length, sample: [...new Set(all.filter(p => p.brand && target(p) !== p.brand).map(p => p.brand + " → " + target(p)))].slice(0, 10) }));
  return todo.length;
}

/** Одежда и обувь с сайтов брендов без размеров — «уточнить наличие» (не «в корзину»): размер и наличие подтвердит менеджер. */
export async function askNoSizes(store, { limit = 400 } = {}) {
  const all = await store.list("product", {}, { limit: 60000, fields: "_id, category, overrides, sizes, hasPre" });
  const ids = all.filter(p => /^product\.manual\.[a-z0-9]+-/.test(p._id) && ["clothing", "shoes"].includes(p.overrides?.category || p.category) && !(p.sizes || []).length && !p.hasPre).map(p => p._id).slice(0, limit);
  let n = 0;
  for (const p of ids.length ? await store.getMany(ids) : []) {
    const o = (p.offers || [])[0]; if (!o) continue;
    o.availability = Object.fromEntries(Object.entries(o.availability || {}).map(([k, v]) => [k, { ...v, status: v && v.status === "online" ? "ask" : v?.status }]));
    o.onlineOrder = Object.values(o.availability).some(a => a.status === "online"); p.hasPre = true;
    await store.put(p); n++;
  }
  return n;
}

/** Повторы фото у товаров с сайтов брендов (одно фото в нескольких размерах) — убрать, оставив крупное. Частями, курсор в settings.imgDedupe. */
export async function dedupeAll(store, opts = {}) { return trimAll(store, opts); } // склейка дублей выключена (перед и зад сумки похожи); вместо неё — пустые поля вокруг фото

/** Уже загруженные фото с сайтов брендов: во всю вертикальную рамку 4:5 (см. imgtrim.js). Частями, с места остановки. */
export async function trimAll(store, { budgetMs = 40000, fetchImpl = fetch, prefix = "product.manual." } = {}) {
  const { trimUrl } = await import("./imgtrim.js");
  const V = 3, t0 = Date.now(); let st = (await store.get("settings.imgTrim")) || { _id: "settings.imgTrim", _type: "settings", cursor: "", v: V };
  if (st.v !== V) st = { _id: "settings.imgTrim", _type: "settings", cursor: "", v: V }; // правило обрезки поменялось — проходим заново
  if (st.done) return { done: true, changed: 0 };
  const all = (await store.list("product", {}, { limit: 60000, order: "_id asc", fields: "_id, images[]{url}, overrides" })).filter(p => p._id.startsWith(prefix) && p._id > (st.cursor || "") && (p.images || []).some(i => /^https:\/\/cdn\.sanity\.io\//.test(i.url)));
  let changed = 0, checked = 0, cursor = st.cursor || "";
  for (const p of all) {
    if (Date.now() - t0 > budgetMs) break;
    const urls = (p.images || []).map(i => i.url), next = await Promise.all(urls.map(u => /^https:\/\/cdn\.sanity\.io\//.test(u) ? trimUrl(u.split("?")[0], { fetchImpl }) : u)); checked++; cursor = p._id;
    if (next.some((u, i) => u !== urls[i])) {
      const doc = await store.get(p._id); if (!doc) continue;
      const map = new Map(urls.map((u, i) => [u, next[i]]));
      doc.images = (doc.images || []).map(i => map.has(i.url) && map.get(i.url) !== i.url ? { ...i, url: map.get(i.url) } : i);
      if (doc.overrides?.cover && map.has(doc.overrides.cover)) doc.overrides = { ...doc.overrides, cover: map.get(doc.overrides.cover) };
      if ((doc.overrides?.imageOrder || []).length) doc.overrides = { ...doc.overrides, imageOrder: doc.overrides.imageOrder.map(u => map.get(u) || u) };
      delete doc._rev; delete doc._createdAt; delete doc._updatedAt; await store.put(doc); changed++;
    }
  }
  const done = checked === all.length;
  await store.put({ _id: st._id, _type: "settings", cursor: done ? "" : cursor, done, v: V, at: new Date().toISOString(), lastChanged: changed });
  if (changed) console.log("IMGTRIM " + JSON.stringify({ checked, changed, done }));
  return { done, checked, changed, left: all.length - checked };
}
async function _unusedDedupe(store, { budgetMs = 40000 } = {}) {
  const { dedupeImages } = await import("./imgdedupe.js");
  const t0 = Date.now(), st = (await store.get("settings.imgDedupe")) || { _id: "settings.imgDedupe", _type: "settings", cursor: "", v: 1 };
  if (st.done && st.v === 1) return { done: true, changed: 0 };
  const all = (await store.list("product", {}, { limit: 60000, order: "_id asc", fields: "_id, images[]{url}" })).filter(p => /^product\.manual\.[a-z0-9]+-/.test(p._id) && p._id > (st.cursor || "") && (p.images || []).length > 1);
  let changed = 0, checked = 0, cursor = st.cursor || "";
  for (const p of all) {
    if (Date.now() - t0 > budgetMs) break;
    const urls = (p.images || []).map(i => i.url), keep = await dedupeImages(urls); checked++; cursor = p._id;
    if (keep.length && keep.length < new Set(urls).size) {
      const doc = await store.get(p._id); if (!doc) continue;
      const ks = new Set(keep), first = new Map(); (doc.images || []).forEach(i => { if (ks.has(i.url) && !first.has(i.url)) first.set(i.url, i); });
      doc.images = keep.map(u => first.get(u)).filter(Boolean); delete doc._rev; delete doc._createdAt; delete doc._updatedAt;
      await store.put(doc); changed++;
    }
  }
  const done = checked === all.length;
  await store.put({ _id: st._id, _type: "settings", cursor: done ? "" : cursor, done, v: 1, at: new Date().toISOString(), lastChanged: changed });
  if (changed) console.log("IMGDEDUPE " + JSON.stringify({ checked, changed, done }));
  return { done, checked, changed, left: all.length - checked };
}
