/**
 * Сторож приложения (владелец, 13.12.2026: «агент, который 24/7 следит за приложением»).
 * Каждые 10 минут (Vercel Cron → /api/cron?watch=1) проверяет: база, сайт, бета, карточка товара, оба Telegram-бота.
 * Пишет админам в Telegram только когда что-то сломалось (после 2 проверок подряд — без ложных тревог) и когда починилось.
 * Ничего не меняет: только смотрит.
 */
const ID = "watch.state";
const T = (ms, p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("нет ответа " + Math.round(ms / 1000) + " с")), ms))]);
const LABEL = { db: "База данных", site: "Сайт (главная)", beta: "Бета-версия", card: "Карточка товара", catalog: "Каталог", bot: "Бот магазина", adminbot: "Админ-бот", count: "Число товаров" };

async function page(fetchImpl, url, min) {
  const t0 = Date.now(), r = await T(15000, fetchImpl(url, { headers: { "User-Agent": "TB-watch" }, cache: "no-store" }));
  if (!r.ok) throw new Error("ответ " + r.status);
  const b = await r.text(); if (b.length < min) throw new Error("пустая страница (" + b.length + " байт)");
  return { ms: Date.now() - t0 };
}
async function hook(tgFn, token, path) {
  if (!token) return { skip: true };
  const h = await T(10000, tgFn("getWebhookInfo", {}, { token }));
  if (!h.url || !h.url.endsWith(path)) throw new Error("вебхук не подключён");
  const recent = h.last_error_date && Date.now() / 1000 - h.last_error_date < 15 * 60;
  if (recent) throw new Error("ошибка Telegram: " + String(h.last_error_message || "").slice(0, 80));
  if ((h.pending_update_count || 0) > 50) throw new Error("не обработано сообщений: " + h.pending_update_count);
  return { pending: h.pending_update_count || 0 };
}

/** Одна проверка. deps: { base, fetchImpl, tg, toAdmins, now } */
export async function runWatch(store, deps) {
  const { base, fetchImpl = fetch, tg, toAdmins, now = Date.now() } = deps;
  const prev = (await store.get(ID).catch(() => null)) || { _id: ID, _type: "watch", fails: {}, n: 0 };
  const res = {}, run = async (k, f) => { try { res[k] = { ok: true, ...(await f()) }; } catch (e) { res[k] = { ok: false, msg: String(e.message || e).slice(0, 160) }; } };
  let pubN = 0, someId = "";
  // база: быстрый запрос одной вещи (обычно < 1 с). Подсчёт всех 31 000+ товаров идёт 10–20 с и в :00/:30 упирался в 15 с —
  // это была ложная тревога «база не отвечает». Подсчёт теперь отдельно, с запасом, и его медленность — не тревога.
  await run("db", async () => { const t0 = Date.now(), [p] = await T(20000, store.list("product", { status: "published" }, { limit: 1, fields: "_id" })); if (!p) throw new Error("опубликованных товаров нет"); return { ms: Date.now() - t0 }; });
  await run("count", async () => { const t0 = Date.now(); try { pubN = await T(45000, store.count("product", { status: "published" })); } catch { return { skip: true, slow: true }; } const last = prev.n || 0; if (pubN && last && pubN < last * 0.8) throw new Error(`товаров стало ${pubN} (было ${last})`); return { n: pubN, ms: Date.now() - t0 }; });
  await Promise.all([
    run("site", () => page(fetchImpl, base + "/", 20000)),
    run("beta", () => page(fetchImpl, base + "/beta.html", 20000)),
    run("card", async () => { const [p] = await T(10000, store.list("product", { status: "published" }, { limit: 1, fields: "_id" })); someId = p?._id || ""; if (!someId) return { skip: true }; const d = await T(10000, store.get(someId)); if (!d) throw new Error("товар не читается"); if (!(d.images || []).length) throw new Error("у товара нет фото"); return {}; }),
    run("bot", () => hook(tg, process.env.TELEGRAM_BOT_TOKEN || "", "/api/bot")),
    run("adminbot", () => hook(tg, process.env.TELEGRAM_ADMIN_BOT_TOKEN || "", "/api/adminbot"))
  ]);
  // тревога — после 2 неудач подряд; «починилось» — если о поломке уже писали
  const fails = { ...(prev.fails || {}) }, bad = [], fixed = [];
  for (const [k, r] of Object.entries(res)) {
    const f = fails[k];
    if (!r.ok) { const c = (f?.c || 0) + 1; fails[k] = { since: f?.since || new Date(now).toISOString(), c, msg: r.msg, sent: f?.sent || false }; if (c >= 2 && !fails[k].sent) { bad.push(k); fails[k].sent = true; } }
    else if (f) { if (f.sent) fixed.push([k, f]); delete fails[k]; }
  }
  const lines = [];
  if (bad.length) lines.push("🔴 <b>Сторож Trend Büro: проблема</b>", ...bad.map(k => `• ${LABEL[k] || k}: ${fails[k].msg}`));
  if (fixed.length) lines.push("🟢 <b>Починилось</b>", ...fixed.map(([k, f]) => `• ${LABEL[k] || k} (не работало с ${new Date(f.since).toLocaleTimeString("uk-UA", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })})`));
  let sent = 0; if (lines.length && toAdmins) { try { sent = await toAdmins(store, { text: lines.join("\n"), parse_mode: "HTML", disable_web_page_preview: true }); } catch {} }
  const doc = { _id: ID, _type: "watch", at: new Date(now).toISOString(), n: pubN || prev.n || 0, fails, last: res, runs: (prev.runs || 0) + 1, alerts: (prev.alerts || 0) + (bad.length ? 1 : 0) };
  await store.put(doc).catch(() => {});
  return { ok: !Object.keys(fails).length, checks: res, alerted: bad, fixed: fixed.map(x => x[0]), sent };
}

export async function getWatch(store) { return (await store.get(ID).catch(() => null)) || { none: true }; }
