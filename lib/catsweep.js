/**
 * Каталог поставщика живёт сам (Alo Yoga, Sporty & Rich): после полного ночного прохода магазина
 * убираем с витрины то, чего у магазина больше нет или что распродано целиком.
 *  - за проход копим адреса (handle) всего, что магазин сейчас продаёт (catseen.<поставщик>);
 *  - в конце: товары этого поставщика, которых нет в списке, — опубликованные скрываем (вернутся сами, когда снова появятся),
 *    неопубликованные удаляем (без «запомнить удалённые» — появятся снова, загрузятся заново);
 *  - защита: проход с ошибками страниц, слишком короткий список или «пропало» больше трети — ничего не трогаем, только пишем причину.
 */
import { setStatus } from "./publish.js";
import { rememberDeleted } from "./catalogload.js";

const handleOf = u => (String(u || "").match(/\/products\/([^/?#]+)/) || [])[1]?.toLowerCase() || "";
const seenId = sourceId => "catseen." + sourceId;

/** Добавить handle'ы страницы в список текущего прохода. */
export async function addSeen(store, sourceId, runId, handles = []) {
  if (!handles.length) return;
  const id = seenId(sourceId), d = await store.get(id);
  const cur = d && d.runId === runId ? d : { _id: id, _type: "catseen", sourceId, runId, handles: [] };
  const set = new Set(cur.handles || []); handles.forEach(h => h && set.add(String(h).toLowerCase()));
  await store.put({ _id: id, _type: "catseen", sourceId, runId, handles: [...set], at: new Date().toISOString() });
}

/** Товары поставщика, которых нет у магазина. apply=false — только посчитать. */
export async function sweepGone(store, sourceId, runId, { apply = false, maxShare = 0.35, minSeen = 50, by = "автообновление" } = {}) {
  const d = await store.get(seenId(sourceId));
  if (!d || (runId && d.runId !== runId)) return { skipped: "нет списка этого прохода" };
  const seen = new Set(d.handles || []);
  const mine = (await store.list("product", {}, { limit: 60000, fields: "_id, status, sourceUrl, offers[0...1]{sourceId, url}" }))
    .filter(p => p.offers?.[0]?.sourceId === sourceId && ["published", "draft", "incoming"].includes(p.status));
  const gone = mine.filter(p => { const h = handleOf(p.sourceUrl || p.offers?.[0]?.url); return h && !seen.has(h); });
  const res = { seen: seen.size, products: mine.length, gone: gone.length, hide: gone.filter(p => p.status === "published").length, del: gone.filter(p => p.status !== "published").length };
  if (seen.size < minSeen) return { ...res, skipped: "магазин отдал слишком мало товаров" };
  if (mine.length && gone.length > mine.length * maxShare) return { ...res, skipped: "пропало больше трети — похоже на сбой, ничего не трогаем" };
  if (apply && gone.length) {
    const pub = gone.filter(p => p.status === "published").map(p => p._id), rest = gone.filter(p => p.status !== "published").map(p => p._id);
    if (pub.length) await setStatus(store, pub, "draft", by + ": нет у бренда");
    for (let i = 0; i < rest.length; i += 200) await store.delMany(rest.slice(i, i + 200));
  }
  return { ...res, apply, ex: gone.slice(0, 10).map(p => handleOf(p.sourceUrl || p.offers?.[0]?.url)) };
}

/**
 * Sporty & Rich: раньше вещи добавлялись кнопкой («product.manual.sportyandric-…»), теперь их ведёт поставщик.
 * Для каждой «ручной» вещи ищем вещь поставщика с тем же адресом: переносим статус (опубликована), наши правки (обложка, пол, «новинка»…)
 * и разделы сайта, ручную копию удаляем. Ручные без пары: магазин их больше не продаёт — опубликованные скрываем, остальные удаляем.
 */
export async function migrateManual(store, { prefix, sourceId, apply = false, dropOrphans = false } = {}) {
  const all = await store.list("product", {}, { limit: 60000, fields: "_id, status, sourceUrl, overrides, webSections, isNew, offers[0...1]{sourceId, url}" });
  const sup = new Map();
  for (const p of all) if (p.offers?.[0]?.sourceId === sourceId) { const h = handleOf(p.sourceUrl || p.offers[0].url); if (h) sup.set(h, p); }
  const man = all.filter(p => p._id.startsWith(prefix) && ["published", "draft", "incoming"].includes(p.status));
  const pairs = [], orphans = [];
  for (const m of man) { const t = sup.get(handleOf(m.sourceUrl || m.offers?.[0]?.url)); if (t) pairs.push([m, t]); else orphans.push(m); }
  const res = { manual: man.length, supplier: sup.size, pairs: pairs.length, publish: 0, orphans: orphans.length, orphansPub: orphans.filter(p => p.status === "published").length };
  // одна вещь поставщика может быть парой двум ручным (дубли кнопки) — опубликована, если опубликована хоть одна
  const byT = new Map(); for (const [m, t] of pairs) { if (!byT.has(t._id)) byT.set(t._id, { t, ms: [] }); byT.get(t._id).ms.push(m); }
  const toPub = [...byT.values()].filter(x => x.t.status !== "published" && x.ms.some(m => m.status === "published"));
  res.publish = toPub.length;
  if (apply) {
    const now = new Date().toISOString();
    for (const { t, ms } of byT.values()) {
      const m = ms.find(x => x.status === "published") || ms[0], doc = await store.get(t._id); if (!doc) continue;
      const keep = Object.fromEntries(Object.entries(m.overrides || {}).filter(([k]) => ["cover", "imageOrder", "imgOff", "gender", "category", "subcategory", "isNew", "newUntil", "sale", "title", "dims", "material", "stock"].includes(k)));
      const set = { overrides: { ...keep, ...(doc.overrides || {}) }, webSections: [...new Set([...(doc.webSections || []), ...ms.flatMap(x => x.webSections || [])])] };
      if (ms.some(x => x.status === "published") && doc.status !== "published") Object.assign(set, { status: "published", publishedAt: now, history: [...(doc.history || []).slice(-49), { at: now, by: "Claude: перенос с кнопки", action: "status", from: doc.status, to: "published" }] });
      await store.patchEach([{ id: t._id, set }]);
    }
    const del = pairs.map(([m]) => m._id);
    for (let i = 0; i < del.length; i += 200) await store.delMany(del.slice(i, i + 200));
    if (dropOrphans && orphans.length) {
      const pub = orphans.filter(p => p.status === "published").map(p => p._id), rest = orphans.filter(p => p.status !== "published").map(p => p._id);
      if (pub.length) await setStatus(store, pub, "draft", "Claude: нет у бренда");
      for (let i = 0; i < rest.length; i += 200) await store.delMany(rest.slice(i, i + 200));
    }
  }
  return { ...res, apply, exOrphans: orphans.slice(0, 8).map(p => handleOf(p.sourceUrl || p.offers?.[0]?.url)) };
}

/**
 * Дубли внутри одного поставщика: магазин иногда выкладывает ту же вещь вторым товаром (Sporty & Rich: «…-fw26-90s-streetwear»).
 * Одно название + цвет + цена бутика = одна вещь. Оставляем опубликованную (или самую раннюю), остальные удаляем и запоминаем —
 * ночная загрузка их больше не вернёт.
 */
export async function supplierDups(store, sourceId, { apply = false } = {}) {
  const L = (await store.list("product", {}, { limit: 60000, fields: "_id, status, title, colors, gender, overrides, pricing{boutique}, createdAt, offers[0...1]{sourceId}" }))
    .filter(p => p.offers?.[0]?.sourceId === sourceId && ["published", "draft", "incoming"].includes(p.status));
  const norm = v => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const G = new Map();
  for (const p of L) { const k = [norm(p.overrides?.title || p.title), norm((p.colors || [])[0]), p.overrides?.gender || p.gender || "", p.pricing?.boutique || ""].join("|"); if (!G.has(k)) G.set(k, []); G.get(k).push(p); }
  const del = [], ex = [];
  for (const [k, arr] of G) { if (arr.length < 2) continue;
    arr.sort((a, b) => (a.status === "published" ? 0 : 1) - (b.status === "published" ? 0 : 1) || String(a.createdAt).localeCompare(String(b.createdAt)));
    del.push(...arr.slice(1).map(p => p._id)); if (ex.length < 12) ex.push(k + " → оставить " + arr[0]._id + " (" + arr[0].status + "), убрать " + (arr.length - 1)); }
  if (apply && del.length) { await rememberDeleted(store, del); for (let i = 0; i < del.length; i += 200) await store.delMany(del.slice(i, i + 200)); }
  return { apply, products: L.length, del: del.length, ex };
}

/**
 * Товары поставщика, когда-то удалённые (например, когда Sporty & Rich вели кнопкой), — забыть, чтобы ночная загрузка снова их брала.
 * Читаем только список магазина (products.json), без цен; сопоставляем по тем же id, что даёт загрузка.
 */
export async function forgetSupplierDeleted(store, sourceId, { apply = false, maxPages = 12 } = {}) {
  const { sourceWith, ADAPTERS, makeNet } = await import("./sources.js"), { buildItem } = await import("./pipeline.js"), { deletedSet } = await import("./catalogload.js");
  const settings = await store.get("source." + sourceId); if (!settings) throw new Error("Поставщик не найден");
  const src = sourceWith(settings, sourceId), net = makeNet({}), gone = await deletedSet(store), hit = new Set();
  for (let page = 1; page <= maxPages; page++) {
    const { raws, more } = await ADAPTERS.shopify.collectionPage({ ...src, geoEu: false, euAjax: false, market: src.market }, "__all__", page, net, 250);
    for (const raw of raws) { const it = buildItem(raw, src, { existing: [], pricingCfg: null, now: new Date().toISOString(), jobId: "x" }); if (gone.has(it.model._id)) hit.add(it.model._id); }
    if (!more) break;
  }
  if (apply && hit.size) { const d = await store.get("settings.deleted"); await store.put({ _id: d._id, _type: "settings", ids: (d.ids || []).filter(i => !hit.has(i)), at: new Date().toISOString() }); }
  return { apply, forget: hit.size };
}
