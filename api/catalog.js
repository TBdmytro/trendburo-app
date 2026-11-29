/** Публичный каталог для витрины: только опубликованные товары, без закупок и техданных. */
import { getStore } from "../lib/store.js";
import { toStorefront } from "../lib/catalog.js";
import { publicContent } from "../lib/cms.js";
import { popKey } from "./pop.js";
import { userFrom } from "../lib/tgauth.js";
import { customerId } from "../lib/customers.js";
import { accessSettings, accessOf } from "../lib/access.js";
import { readSession } from "../lib/auth.js";
import { allow, tooMany } from "../lib/ratelimit.js";

/* Каталог собирается не чаще раза в 20 с на экземпляр сервера; одновременные запросы ждут одну сборку (база не получает толпу одинаковых запросов) */
const MEMO = [null, null, null];
const TTL = 3 * 60e3; // 3 минуты: правки видны чуть позже, зато база не собирает каталог по каждому заходу
let FRESH = false; // каталог сбросили после правки в админке — собираем заново, а не отдаём сохранённый
export function _resetCatalogMemo() { MEMO[0] = MEMO[1] = MEMO[2] = null; CUST.clear(); FRESH = true; STAMP = null; }
/* «Отпечаток» базы (время последней правки товаров/коллекций/баннеров): смотрим не чаще раза в минуту на экземпляр.
   Не изменился — отдаём готовый каталог хоть час, без пересборки (раньше пересобирали 27 000 товаров каждые 3 минуты — основная нагрузка сервера) */
const CHECK = 60e3, HARD = 30 * 60e3;
let STAMP = null;
async function stampNow(store) {
  if (typeof store.catStamp !== "function") return null;
  if (STAMP && Date.now() - STAMP.at < CHECK) return STAMP.p;
  const p = store.catStamp().catch(() => null); STAMP = { at: Date.now(), p };
  return p;
}
// короткая метка содержимого каталога (без времени сборки): телефон присылает свою — тот же каталог отдаём одной строкой, а не 20 МБ
async function tagOf(body) { const { createHash } = await import("node:crypto"); const i = body.lastIndexOf(',"generatedAt"'); return createHash("sha1").update(i > 0 ? body.slice(0, i) : body).digest("hex").slice(0, 16); }
export async function catalogTag(compact) { const k = compact === 2 ? 2 : compact ? 1 : 0, body = await catalogBody(compact), m = MEMO[k]; if (m && m.body === body) { if (!m.tag) m.tag = await tagOf(body); return m.tag; } return tagOf(body); }
// доступ клиента — из памяти на 2 минуты (без запроса к базе при каждом открытии приложения)
const CUST = new Map();
async function custCached(store, id) { const m = CUST.get(id); if (m && Date.now() - m.at < 120e3) return m.c; const c = await store.get(customerId(id)); if (CUST.size > 5000) CUST.clear(); if (c?.access === "ok") CUST.set(id, { c, at: Date.now() }); return c; } // помним только «пускаем» — одобренный только что попадает сразу
// готовый каталог хранится и в базе (сжатым): новый экземпляр сервера (после выкладки или простоя) отдаёт его сразу,
// а не собирает 23 000 товаров 10–15 с — раньше в это время сайт «висел» на заставке
const SAVED_AT = [0, 0, 0]; const LOADP = [null, null, null];
async function savedCatalog(store, k) { try { const d = await store.get("settings.catcache" + k); if (!d || !d.gz || Date.now() - Date.parse(d.at) > 12 * 3600e3) return null; const { gunzipSync } = await import("node:zlib"); return { body: gunzipSync(Buffer.from(d.gz, "base64")).toString("utf8"), at: Date.parse(d.at), stamp: d.stamp || null }; } catch { return null; } }
async function saveCatalog(store, k, body, stamp) { if (!stamp && Date.now() - SAVED_AT[k] < 5 * 60e3) return; SAVED_AT[k] = Date.now(); try { const { gzipSync } = await import("node:zlib"); const at = new Date().toISOString(); await store.put({ _id: "settings.catcache" + k, _type: "settings", at, stamp: stamp || null, gz: gzipSync(Buffer.from(body)).toString("base64") }); if (stamp) await store.put({ _id: "settings.catmeta" + k, _type: "settings", at, stamp }); } catch {} }
// другой экземпляр сервера уже собрал каталог под этот отпечаток — берём его готовым (маленький документ-метка, потом сам каталог)
async function savedFor(store, k, stamp) { try { const m = await store.get("settings.catmeta" + k); if (!m || m.stamp !== stamp) return null; const sv = await savedCatalog(store, k); return sv && sv.stamp === stamp ? sv : null; } catch { return null; } }
// прогрев лёгкого каталога после выкладки (без него первый покупатель ждал бы сборку 27 000 товаров)
export async function warmCatalog(v = 2) { _resetCatalogMemo(); const b = await catalogBody(v); /* всегда свежая сборка: иначе прогрев мог пересохранить старый каталог */ SAVED_AT[v] = 0; await saveCatalog(getStore(), v, b, MEMO[v]?.stamp); return b.length; }
export const catalogBodyFor = c => catalogBody(c); // для диагностики (только с ключом)
async function catalogBody(compact) {
  const k = compact === 2 ? 2 : compact ? 1 : 0; let m = MEMO[k];
  const st = await stampNow(getStore()); m = MEMO[k];
  if (m && m.body && !m.wait) {
    if (st && m.stamp) { if (st === m.stamp && Date.now() - m.at < HARD) return m.body; }
    else if (Date.now() - m.at < TTL) return m.body;
  }
  if (!m && !FRESH) { const L = LOADP[k] = LOADP[k] || savedCatalog(getStore(), k); const sv = await L; LOADP[k] = null; m = MEMO[k]; if (!m && sv) MEMO[k] = m = { body: sv.body, at: sv.stamp && sv.stamp === st ? sv.at : 0, stamp: sv.stamp || null }; if (m && st && m.stamp === st && Date.now() - m.at < HARD) return m.body; }
  else if (m && m.body && st && m.stamp !== st && !m.wait && !FRESH) { const sv = await savedFor(getStore(), k, st); if (sv && MEMO[k] === m) { MEMO[k] = m = { body: sv.body, at: Date.now(), stamp: st }; return m.body; } }
  if (m && m.wait && Date.now() - (m.waitAt || 0) < 90e3) return m.body || m.wait; // сборка уже идёт — отдаём прежний каталог, не ждём. Старше 90 с — сборка оборвалась (сервер «заморозили» после ответа), иначе каталог застревал на часы: собираем заново
  const wait = (async () => {
    const store = getStore();
    // без потолка в 5000: товаров на витрине стало больше — новые бренды (Saint Laurent) не попадали в каталог
    const list = await store.list("product", { status: "published" }, { order: "publishedAt desc", limit: 30000,
      fields: "_id, brand, title, sourceTitle, category, subcategory, subFor, modelSku, colors, gender, images, variants, offers, pricing, overrides, status, publishedAt, stock, secPos, webSections, sourceUrl, kit, dia" });
    const now = Date.now();
    const products = list.map(p => toStorefront(p, now, { compact: !!compact, lean: compact === 2 })).filter(Boolean);
    // популярность у покупателей (просмотры, избранное, корзина) — витрина ставит такие товары выше
    try { const pop = (await store.get("stats.pop"))?.scores || {}; for (const x of products) { const v = pop[popKey(x.id)]; if (v > 0) x.pop = v; } } catch {}
    let content = null; try { content = await publicContent(store, new Date(now)); } catch { content = null; }
    // коллекции брендов (включённые в админке): товары — по разделу сайта бренда, где их брала кнопка
    try { const { ensureAlhambra } = await import("../lib/alhambra.js"); await ensureAlhambra(store); } catch {}
    let collections = []; try { const { activeCollections } = await import("../lib/collections.js"); const shown = new Set(products.map(x => x.id)); collections = activeCollections(await store.list("collection", {}, { limit: 500 }), list, { now: new Date(now) }).map(c => ({ ...c, ids: c.ids.filter(i => shown.has(i)) })).filter(c => c.ids.length).map(c => ({ ...c, n: c.ids.length })); } catch { collections = []; }
    return JSON.stringify({ products, content, collections, generatedAt: new Date(now).toISOString(), demo: !!store.demo });
  })();
  MEMO[k] = { ...(m || {}), wait, waitAt: Date.now() };
  const done = wait.then(body => { MEMO[k] = { body, at: Date.now(), stamp: st || null }; const sv = saveCatalog(getStore(), k, body, st); try { globalThis[Symbol.for("@vercel/request-context")]?.get?.()?.waitUntil?.(sv); } catch {} return body; }, e => { MEMO[k] = m && m.body ? { body: m.body, at: m.at, stamp: m.stamp } : null; throw e; });
  if (m && m.body && !FRESH) { done.catch(() => {}); try { globalThis[Symbol.for("@vercel/request-context")]?.get?.()?.waitUntil?.(done.catch(() => {})); } catch {} return m.body; } // Vercel: дособрать свежий каталог после ответа, а не «заморозить» сборку // есть прежний каталог — отдаём сразу, свежий соберётся в фоне
  done.then(() => { FRESH = false; }, () => {});
  try { const body = await done; return body; }
  catch (e) { MEMO[k] = m && m.body ? { body: m.body, at: m.at } : null; throw e; }
}

export default async function handler(req, res) {
  if (!allow(req, "cat", 60, 60000)) return tooMany(res); // защита от флуда с одного адреса
  // Личный раздел «Мониторинг»: плитки отдаются только по коду владельца
  const wm = String(req.url || "").match(/[?&]watch=(\d{6})/);
  if (wm) {
    try {
      const w = await getStore().get("settings.watch");
      res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "no-store");
      if (!w || w.code !== wm[1]) { await new Promise(r => setTimeout(r, 800)); res.statusCode = 404; return res.end(JSON.stringify({ error: "Неверный код" })); }
      res.statusCode = 200; return res.end(JSON.stringify({ tiles: w.tiles || [] }));
    } catch (e) { res.statusCode = 503; return res.end(JSON.stringify({ error: "Недоступно" })); }
  }
  // закрытый сайт: каталог только клиентам с открытым доступом (подпись Telegram в заголовке x-tb-auth)
  let closed = false;
  try {
    const store = getStore(), acc = await accessSettings(store);
    // закрытый сайт — всегда; открытый — только запросы со входом (чтобы заблокированный не видел каталог в своём кабинете)
    if (acc.closed || req.headers["x-tb-auth"]) {
      closed = true;
      let b = null; try { b = JSON.parse(decodeURIComponent(String(req.headers["x-tb-auth"] || ""))); } catch {}
      const u = b ? userFrom(b) : null, c = u ? await custCached(store, u.id) : null;
      // администратор (вход в админку в этом же браузере) видит витрину как клиент — для проверки
      let adm = null; try { adm = readSession(req); } catch {}
      if (!adm && accessOf(c, acc) !== "ok") { res.statusCode = 403; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); return res.end(JSON.stringify({ error: "Доступ по приглашению", code: "closed", access: c ? accessOf(c, acc) : "none" })); }
    }
  } catch (e) { console.error("catalog access:", e.message); res.statusCode = 503; res.setHeader("Cache-Control", "no-store"); return res.end(JSON.stringify({ error: "Недоступно" })); }
  const compact = /[?&]v=3\b/.test(String(req.url || "")) ? 2 : /[?&]v=2\b/.test(String(req.url || "")); // v=3 — лёгкий: 2 фото и размеры строками (остальные фото — по ?pid= при открытии товара)
  // все фото одного товара (лёгкий каталог несёт только первые два)
  if (/[?&]pid=product\.[a-z0-9._-]{3,120}/.test(String(req.url || ""))) {
    try { const id = String(req.url).match(/[?&]pid=(product\.[a-z0-9._-]{3,120})/)[1], p = await getStore().get(id), { storefrontImages } = await import("../lib/catalog.js");
      res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", closed ? "private, max-age=300" : "public, max-age=300, s-maxage=300"); res.statusCode = 200;
      return res.end(JSON.stringify({ id, im: p && p.status === "published" ? storefrontImages(p) : [] })); }
    catch (e) { res.statusCode = 503; res.setHeader("Cache-Control", "no-store"); return res.end('{"im":null}'); }
  }
  // только выбранные вещи (добірка по ссылке): телефон клиента ещё качает весь каталог — карточку товара открываем сразу по этим данным
  if (/[?&]ids=/.test(String(req.url || ""))) {
    try { const ids = [...new Set(String(new URL(req.url, "http://x").searchParams.get("ids") || "").split(",").filter(x => /^product\.[a-z0-9._-]{3,120}$/.test(x)))].slice(0, 40);
      const docs = (await getStore().getMany(ids)).filter(p => p && p.status === "published"), now = Date.now();
      const products = docs.map(p => toStorefront(p, now, { compact: true, lean: compact === 2 })).filter(Boolean);
      res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", closed ? "private, max-age=120" : "public, max-age=120, s-maxage=120"); res.statusCode = 200;
      return res.end(JSON.stringify({ products })); }
    catch (e) { res.statusCode = 503; res.setHeader("Cache-Control", "no-store"); return res.end('{"products":null}'); }
  }
  // только «Що нового» и настройки витрины — маленький ответ: телефон со старым сохранённым каталогом сразу видит свежую плашку
  if (/[?&]site=1\b/.test(String(req.url || ""))) {
    try { const { getSite } = await import("../lib/cms.js"); const site = await getSite(getStore()); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "private, no-store"); res.statusCode = 200; return res.end(JSON.stringify({ whatsnew: site.whatsnew })); }
    catch (e) { res.statusCode = 503; res.setHeader("Cache-Control", "no-store"); return res.end('{"whatsnew":null}'); }
  }
  // только коллекции (баннеры главной) — маленький ответ: телефон со старым сохранённым каталогом сразу видит новые обложки
  if (/[?&]colls=1\b/.test(String(req.url || ""))) {
    try { const body = await catalogBody(compact), i = body.lastIndexOf(',"collections":'), k = body.lastIndexOf(',"generatedAt"');
      res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "private, no-store"); res.statusCode = 200;
      return res.end('{"collections":' + (i > 0 && k > i ? body.slice(i + 15, k) : "[]") + "}"); }
    catch (e) { res.statusCode = 503; res.setHeader("Cache-Control", "no-store"); return res.end('{"collections":null}'); }
  }
  try {
    const body = await catalogBody(compact), mk = MEMO[compact === 2 ? 2 : compact ? 1 : 0];
    let tag = null; try { tag = mk && mk.body === body ? (mk.tag || (mk.tag = await tagOf(body))) : await tagOf(body); } catch {}
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (tag) res.setHeader("X-Cat-Tag", tag);
    // у телефона уже этот же каталог (прислал свою метку) — отвечаем одной строкой вместо 20 МБ
    const have = (String(req.url || "").match(/[?&]h=([a-f0-9]{16})\b/) || [])[1];
    if (tag && have === tag) { res.setHeader("Cache-Control", "private, no-store"); res.statusCode = 200; return res.end(JSON.stringify({ same: true, tag })); }
    // кэш на CDN: свежий 30 с; дальше (до суток) отдаётся сразу из кэша, а обновление идёт в фоне — первый покупатель после простоя не ждёт сборку каталога
    res.setHeader("Cache-Control", closed ? "private, no-store" : "public, s-maxage=120, stale-while-revalidate=86400");
    if (closed) res.setHeader("Vary", "x-tb-auth");
    res.statusCode = 200;
    res.end(body);
  } catch (e) {
    const last = MEMO[compact === 2 ? 2 : compact ? 1 : 0];
    if (last && last.body) { res.statusCode = 200; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", closed ? "private, no-store" : "public, s-maxage=10"); return res.end(last.body); }
    res.statusCode = 503; res.setHeader("Content-Type", "application/json; charset=utf-8");
    // Код причины без секретов — чтобы по ответу было видно, что чинить
    const m = String(e && e.message || "");
    const reason = /не настроена|не настроена|SANITY_PROJECT_ID/.test(m) ? "no-config"
      : /Sanity query (\d+)/.test(m) ? "sanity-" + m.match(/Sanity query (\d+)/)[1]
      : /fetch failed|ENOTFOUND|getaddrinfo/i.test(m) ? "sanity-unreachable" : "other";
    let adm = null; try { adm = readSession(req); } catch {}
    console.log("CATALOG fail " + m.replace(/postgres(ql)?:\/\/\S+/gi, "[db]").slice(0, 300));
    // администратору — текст ошибки (без адресов и ключей), чтобы сразу было видно, что чинить
    res.end(JSON.stringify({ products: [], error: "Каталог временно недоступен", reason, ...(adm ? { detail: m.replace(/postgres(ql)?:\/\/\S+/gi, "[db]").replace(/(key|token|secret|password)=\S+/gi, "$1=[…]").slice(0, 300) } : {}) }));
  }
}
