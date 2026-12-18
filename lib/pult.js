/** Пульт сотрудника: заявки (отдельно от заказов — свой тип документа «req»), счётчики, поручения и агенты.
 *  Заявка ведётся по линии этапов: Новая → Взял → Нашли → Предложили → Заказ (или «Закрыта»). */
const ok = body => ({ code: 200, body }), err = (code, error) => ({ code, body: { error } });
const s1 = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
export const RSTAGES = ["new", "taken", "found", "offered", "order", "closed"];
const TYPES = ["bag", "shoes", "clothing", "jewelry", "accessory", "watch", "sport", "slg", "eyewear", "beauty", "kids", "luggage", "home", "other"];

/* Напоминания по заявкам (17.12): время — по Германии (бутики). Заявка в выходные или поздно вечером → само напомнит утром рабочего дня в 10:00. */
const TZ = "Europe/Berlin", WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function tzParts(ms) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(new Date(ms));
  const g = t => f.find(x => x.type === t)?.value; return { y: +g("year"), m: +g("month"), d: +g("day"), h: +g("hour") % 24, mi: +g("minute"), wd: WD.indexOf(g("weekday")) };
}
/** Дата+время по Германии → момент UTC (учитывает летнее/зимнее время). */
export function berlinAt(y, m, d, h = 10, mi = 0) {
  const want = Date.UTC(y, m - 1, d, h, mi); let t = want;
  for (let i = 0; i < 3; i++) { const p = tzParts(t); t = want - (Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - t); }
  return t;
}
/** Само-напоминание: суббота, воскресенье или после 20:00 — на следующий рабочий день в 10:00. Иначе null. */
export function autoRemind(now = Date.now()) {
  const p = tzParts(now); let add = 0, why = "";
  if (p.wd === 5) { add = 2; why = "выходные — бутики закрыты, уточнить в понедельник"; }
  else if (p.wd === 6) { add = 1; why = "выходные — бутики закрыты, уточнить в понедельник"; }
  else if (p.h >= 20) { add = p.wd === 4 ? 3 : 1; why = "заявка поздно вечером — уточнить утром"; }
  else if (p.h < 8) { add = 0; why = "заявка ночью — уточнить утром"; }
  else return null;
  const b = new Date(Date.UTC(p.y, p.m - 1, p.d + add));
  return { at: new Date(berlinAt(b.getUTCFullYear(), b.getUTCMonth() + 1, b.getUTCDate(), 10, 0)).toISOString(), why };
}
/** Прошедшее время напоминания (больше 10 мин назад) не принимаем — иначе уйдёт сразу (17.12 п.66). */
const remindPast = (t, now = Date.now()) => !!t && Date.parse(t) < now - 10 * 6e4;
const remindOk = v => { const t = Date.parse(String(v || "")); return t > Date.UTC(2025, 0, 1) && t < Date.now() + 400 * 864e5 ? new Date(t).toISOString() : null; };

function reqOut(r) {
  const { _rev, _type, _createdAt, _updatedAt, ...x } = r; return x;
}

/** Всё для экрана «Пульт» одним запросом. */
export async function opPult(store) {
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const [reqs, orders, incoming, cfg] = await Promise.all([
    store.list("req", {}, { order: "createdAt desc", limit: 300 }),
    store.list("lead", { kind: "order" }, { limit: 2000, fields: "status, test" }).catch(() => []),
    store.count("product", { status: "incoming" }).catch(() => 0),
    store.get("settings.pult").catch(() => null)]);
  const list = reqs.filter(r => r.stage !== "closed" || String(r.stageAt || r.createdAt) > since).map(reqOut);
  const now = Date.now(), urgent = list.filter(r => r.stage === "new" && now - Date.parse(r.createdAt) > 2 * 3600e3).length;
  const activeOrders = orders.filter(o => !o.test && !["delivered", "cancelled"].includes(o.status)).length;
  return ok({ reqs: list, counts: { reqs: list.filter(r => !["order", "closed"].includes(r.stage)).length, orders: activeOrders, approve: incoming + (cfg?.approveExtra || 0), urgent },
    approvals: (cfg?.approvals || []).slice(0, 12), tasks: (cfg?.tasks || []).slice(0, 30), agents: (cfg?.agents || []).slice(0, 12), agentsAt: cfg?.agentsAt || null });
}

/** Новая заявка с пульта (кнопка «+ Заявка»). */
export async function opReqNew(store, d, by) {
  const w = d.want && typeof d.want === "object" ? d.want : {};
  const want = { brand: s1(w.brand, 40), type: TYPES.includes(w.type) ? w.type : "", model: s1(w.model, 80), color: s1(w.color, 40), size: s1(w.size, 20), budget: Number(w.budget) > 0 ? Math.round(Number(w.budget)) : null };
  const img = /^https:\/\/[^\s]{8,600}$/.test(String(d.img || "")) ? String(d.img) : "";
  if (!want.brand && !want.model && !want.type && !img && !s1(d.note, 10)) return err(400, "Добавьте фото или опишите вещь");
  let cust = null, who = { name: s1(d.who?.name, 60), nick: s1(String(d.who?.nick || "").replace(/^@+/, ""), 40) };
  if (d.cust) { const c = await store.get(String(d.cust)).catch(() => null); if (c && c._type === "customer") { cust = c._id; who = { name: c.profile?.name || c.tg?.name || who.name, nick: c.tg?.username || c.insta || who.nick }; } }
  const { randomBytes } = await import("node:crypto");
  const code = randomBytes(3).toString("hex").toUpperCase(), now = new Date().toISOString();
  const doc = { _id: "req." + randomBytes(7).toString("hex"), _type: "req", code, stage: "new", stageAt: now, createdAt: now, by: s1(by, 80), source: ["pult", "bot", "voice", "client"].includes(d.source) ? d.source : "pult",
    cust, who, want, img, guess: d.guess && typeof d.guess === "object" ? Object.fromEntries(Object.entries(d.guess).filter(([k]) => /^[a-z]{2,10}$/.test(k)).slice(0, 10).map(([k, v]) => [k, !!v])) : {},
    matches: (Array.isArray(d.matches) ? d.matches : []).map(String).filter(x => /^product\.[a-z0-9._-]{3,120}$/.test(x)).slice(0, 3),
    note: s1(d.note, 500), history: [{ at: now, by: s1(by, 80), stage: "new" }] };
  { const own = remindOk(d.remindAt), au = own ? null : (d.autoRemind === false ? null : autoRemind(Date.parse(now)));
    if (own) { doc.remindAt = own; doc.remindNote = s1(d.remindNote, 160); } else if (au) { doc.remindAt = au.at; doc.remindNote = au.why; doc.remindAuto = true; } }
  await store.put(doc);
  return ok({ req: reqOut(doc) });
}

/** Этап, заметка, правка полей заявки. */
export async function opReqSave(store, d, by, opts = {}) {
  const r = await store.get(String(d.id || "")); if (!r || r._type !== "req") return err(404, "Заявка не найдена");
  const now = new Date().toISOString();
  if (d.stage && RSTAGES.includes(d.stage) && d.stage !== r.stage) { r.stage = d.stage; r.stageAt = now; r.history = [...(r.history || []).slice(-30), { at: now, by: s1(by, 80), stage: d.stage }]; if (d.stage === "taken" && !r.takenBy) r.takenBy = s1(by, 80); }
  if (d.note !== undefined) r.note = s1(d.note, 500);
  if (d.want && typeof d.want === "object") { const w = d.want; r.want = { ...(r.want || {}), ...(w.brand !== undefined ? { brand: s1(w.brand, 40) } : {}), ...(w.size !== undefined ? { size: s1(w.size, 20) } : {}), ...(w.color !== undefined ? { color: s1(w.color, 40) } : {}), ...(w.model !== undefined ? { model: s1(w.model, 80) } : {}), ...(w.budget !== undefined ? { budget: Number(w.budget) > 0 ? Math.round(Number(w.budget)) : null } : {}), ...(TYPES.includes(w.type) ? { type: w.type } : {}) }; }
  if (d.order) r.order = s1(d.order, 60);
  if (d.remindAt !== undefined) { const t = d.remindAt ? remindOk(d.remindAt) : null; if (d.remindAt && !t) return err(400, "Неверная дата напоминания");
    if (t && t !== r.remindAt && remindPast(t, opts.now)) return err(400, "Эта дата уже прошла — выберите позже");
    if (t !== r.remindAt) { r.remindAt = t; r.remindSent = null; r.remindAuto = false; r.history = [...(r.history || []).slice(-30), { at: now, by: s1(by, 80), remind: t || "убрано" }]; } }
  if (d.remindNote !== undefined) r.remindNote = s1(d.remindNote, 160);
  if (d.waitShop !== undefined) { if (d.waitShop && !r.waitShop) { r.waitShop = { at: now, by: s1(by, 80), note: s1(d.waitNote, 120) }; r.history = [...(r.history || []).slice(-30), { at: now, by: s1(by, 80), wait: "написали бутику" }]; }
    else if (!d.waitShop && r.waitShop) { r.history = [...(r.history || []).slice(-30), { at: now, by: s1(by, 80), wait: "бутик ответил · " + Math.max(1, Math.round((Date.parse(now) - Date.parse(r.waitShop.at)) / 6e4)) + " мин" }]; r.waitShop = null; } }
  await store.put(r);
  return ok({ req: reqOut(r) });
}

const PARSE_PROMPT = `You read a screenshot or photo sent to a luxury personal-shopping service (clients from Ukraine; texts may be Ukrainian, Russian, German, English).
Find what the client wants. Return JSON only:
brand — fashion house if visible (logo, monogram, text) else "";
type — one of bag, shoes, clothing, jewelry, accessory, watch, other;
model — model/product name if readable (e.g. "Neverfull MM", "Le 19", "Love bracelet") else "";
color — main color in simple English;
size — size the client asks for (from text) else "";
budget — number in EUR if the client names a budget or the price is visible, else 0;
nick — Instagram/Telegram username of the CLIENT shown as the chat header or sender (without @), else "";
sure — object of booleans {brand, type, model, size, nick}: true only when clearly visible.`;
const PSCHEMA = { type: "OBJECT", properties: { brand: { type: "STRING" }, type: { type: "STRING" }, model: { type: "STRING" }, color: { type: "STRING" }, size: { type: "STRING" }, budget: { type: "NUMBER" }, nick: { type: "STRING" },
  sure: { type: "OBJECT", properties: { brand: { type: "BOOLEAN" }, type: { type: "BOOLEAN" }, model: { type: "BOOLEAN" }, size: { type: "BOOLEAN" }, nick: { type: "BOOLEAN" } } } }, required: ["brand", "type"] };

/** Разобрать скрин: бренд, тип, модель, цвет, размер, бюджет, ник клиента. Ошибка сервиса — пустой ответ, заявку заполняют руками. */
export async function opReqParse(d, { key = process.env.GEMINI_API_KEY, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const data = String(d.data || ""); if (!data || data.length > 4.8e6) return err(400, "Нет фото");
  const mime = /^\/9j\//.test(data) ? "image/jpeg" : /^iVBOR/.test(data) ? "image/png" : /^UklGR/.test(data) ? "image/webp" : null;
  if (!mime) return err(400, "Нужен JPEG, PNG или WebP");
  if (!key) return ok({ guess: null, why: "нет ключа распознавания" });
  const models = (process.env.GEMINI_VISION_MODEL ? [process.env.GEMINI_VISION_MODEL] : []).concat(["gemini-flash-latest", "gemini-flash-lite-latest"]);
  const errs = [];
  for (const model of models) {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: "POST", signal: ctrl.signal, headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: PARSE_PROMPT }, { inline_data: { mime_type: mime, data } }] }], generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: PSCHEMA } }) });
      if (!r.ok) throw new Error("ответ " + r.status);
      const j = await r.json(), g = JSON.parse(j.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "{}");
      return ok({ guess: { brand: s1(g.brand, 40), type: TYPES.includes(g.type) ? g.type : "", model: s1(g.model, 80), color: s1(g.color, 40), size: s1(g.size, 20), budget: Number(g.budget) > 0 ? Math.round(Number(g.budget)) : null, nick: s1(String(g.nick || "").replace(/^@+/, ""), 40), sure: g.sure || {} } });
    } catch (e) { errs.push(e.name === "AbortError" ? "долго" : e.message); }
    finally { clearTimeout(t); }
  }
  console.log("REQPARSE fail " + errs.join("; "));
  return ok({ guess: null, why: "распознавание сейчас не отвечает" });
}

/** Поручения, одобрения и статус агентов на пульте — пишет Claude после работы. */
export async function setPult(store, patch) {
  const cur = (await store.get("settings.pult").catch(() => null)) || { _id: "settings.pult", _type: "settings" };
  const next = { ...cur, ...Object.fromEntries(Object.entries(patch || {}).filter(([k]) => ["tasks", "agents", "approvals", "approveExtra", "agentsAt"].includes(k))), at: new Date().toISOString() };
  delete next._rev; delete next._createdAt; delete next._updatedAt;
  await store.put(next); return next;
}

const fmtBerlin = iso => { const p = tzParts(Date.parse(iso)); return `${["пн", "вт", "ср", "чт", "пт", "сб", "вс"][p.wd]} ${String(p.d).padStart(2, "0")}.${String(p.m).padStart(2, "0")} ${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`; };
const TYPE_RU = { bag: "сумка", shoes: "обувь", clothing: "одежда", jewelry: "украшение", accessory: "аксессуар", watch: "часы", sport: "спорт", slg: "кошелёк", eyewear: "очки", beauty: "бьюти", kids: "детское", luggage: "чемодан", home: "для дома" };
const reqLine = r => { const w = r.want || {}; return [r.who?.nick ? "@" + r.who.nick : r.who?.name || "", [w.brand, w.model || TYPE_RU[w.type], w.size && "р. " + w.size, w.color].filter(Boolean).join(" · ")].filter(Boolean).join(" — ") || "заявка"; };
/** Сторож каждые 10 минут (17.12): наступившие напоминания, «бутик молчит 4 ч», заказы, которые застряли, и утренняя сводка.
 *  Сначала пуш на телефоны (значок «TB Офис»), кому не дошло — Telegram. Клиентам ничего не пишет. */
const WAIT_H = 4;
const NUDGE = [ // заказы: что напомнить, после скольких дней, текст
  ["noaddr", l => !l.handover && (l.noAddress || !(l.delivery && (l.delivery.city || l.delivery.address))), 2, "📦 Нет адреса больше 2 дней"],
  ["unpaid", l => l.payLater && !l.paidAt, 3, "💳 Не оплачено больше 3 дней"],
  ["ship", l => ["bought", "received", "packed"].includes(l.status), 5, "🚚 Выкуплен, но не отправлен 5+ дней"]];
const lastAt = l => { const h = (l.history || []).filter(x => x.status); return Date.parse(h.length ? h[h.length - 1].at : (l.stageAt || l.createdAt || 0)) || 0; };
const lName = l => l.cname || l.tg?.name || (l.tg?.username ? "@" + l.tg.username : "") || l.code || "заказ";
export async function runReminders(store, { toAdmins, adminChats, send, now = Date.now(), appLink = "", sendImpl } = {}) {
  const { notifyTeam } = await import("./push.js");
  const tell = msg => notifyTeam(store, msg, { toAdmins, adminChats, send, sendImpl });
  const reqs = await store.list("req", {}, { order: "createdAt desc", limit: 400 }).catch(() => []);
  const open = reqs.filter(r => !["order", "closed"].includes(r.stage));
  const p = tzParts(now), work = p.wd < 5 && p.h >= 9 && p.h < 20, day = `${p.y}-${p.m}-${p.d}`;
  const rqUrl = r => "/beta.html?go=office&req=" + String(r._id).replace(/^req\./, ""), rqLink = r => appLink ? appLink + "rq_" + String(r._id).replace(/^req\./, "") : "";
  let sent = 0;
  // 1. напоминания по заявкам — по одному
  for (const r of open.filter(r => r.remindAt && !r.remindSent && Date.parse(r.remindAt) <= now).slice(0, 12)) {
    const stage = ({ new: "новая, никто не взял", taken: "взяли в работу", found: "нашли вещь", offered: "предложили клиенту" })[r.stage] || r.stage;
    await tell({ title: "⏰ " + reqLine(r), body: [r.remindNote, r.note && "Заметка: " + r.note, "Этап: " + stage].filter(Boolean).join(" · "), url: rqUrl(r), tag: "rq-" + r._id, link: rqLink(r),
      text: `⏰ Напоминание · заявка ${r.code || ""}\n${reqLine(r)}${r.remindNote ? "\n" + r.remindNote : ""}${r.note ? "\nЗаметка: " + r.note : ""}\nЭтап: ${stage}${rqLink(r) ? "\n\nОткрыть: " + rqLink(r) : ""}` });
    sent++; r.remindSent = new Date(now).toISOString(); r.history = [...(r.history || []).slice(-30), { at: r.remindSent, by: "напоминание", remind: "отправлено" }];
    try { await store.put(r); } catch {}
  }
  // 2. «ждём бутик» дольше 4 часов — в рабочее время, не чаще раза в 4 часа, максимум 2 раза
  if (work) for (const r of open.filter(r => r.waitShop?.at && now - Date.parse(r.waitShop.at) > WAIT_H * 3600e3 && (r.waitShop.n || 0) < 2 && (!r.waitShop.last || now - Date.parse(r.waitShop.last) > WAIT_H * 3600e3)).slice(0, 8)) {
    const hrs = Math.round((now - Date.parse(r.waitShop.at)) / 3600e3);
    await tell({ title: `🏬 Бутик молчит ${hrs} ч`, body: reqLine(r) + " — напомнить консультанту", url: rqUrl(r), tag: "ws-" + r._id, link: rqLink(r) });
    sent++; r.waitShop = { ...r.waitShop, n: (r.waitShop.n || 0) + 1, last: new Date(now).toISOString() }; try { await store.put(r); } catch {}
  }
  // 3. заказы, которые застряли — пачкой по виду, раз в день, в рабочее время
  let orders = 0, digest = false;
  const needLeads = work || (p.wd < 5 && p.h >= 10 && p.h < 13);
  const leads = needLeads ? await store.list("lead", { kind: "order" }, { limit: 2000, fields: "_id, status, test, payLater, paidAt, createdAt, stageAt, history, delivery, noAddress, handover, cname, tg, code" }).catch(() => []) : [];
  const L = leads.filter(l => !l.test && !["delivered", "cancelled"].includes(l.status));
  if (work) {
    const st = (await store.get("pult.nudges").catch(() => null)) || { _id: "pult.nudges", _type: "settings", seen: {} }, seen = st.seen || {};
    let changed = false;
    for (const [k, test, days, title] of NUDGE) {
      const hit = L.filter(l => test(l) && now - (k === "ship" ? lastAt(l) : Date.parse(l.createdAt || 0)) > days * 864e5 && (!seen[l._id + ":" + k] || now - Date.parse(seen[l._id + ":" + k]) > 3 * 864e5));
      if (!hit.length) continue;
      await tell({ title: `${title}: ${hit.length}`, body: hit.slice(0, 5).map(lName).join(", ") + (hit.length > 5 ? " и ещё " + (hit.length - 5) : ""), url: "/beta.html?go=office&tab=orders", tag: "nd-" + k, link: appLink ? appLink + "office" : "" });
      hit.forEach(l => { seen[l._id + ":" + k] = new Date(now).toISOString(); }); orders += hit.length; changed = true;
    }
    if (changed) { st.seen = Object.fromEntries(Object.entries(seen).filter(([, v]) => now - Date.parse(v) < 30 * 864e5)); delete st._rev; try { await store.put(st); } catch {} }
  }
  // 4. утренняя сводка — будни, 10:00–13:00 по Германии, один раз; только в Telegram (одно сообщение в день)
  if (p.wd < 5 && p.h >= 10 && p.h < 13 && toAdmins) {
    const st = (await store.get("pult.digest").catch(() => null)) || { _id: "pult.digest", _type: "settings" };
    if (st.day !== day) {
      const late = open.filter(r => r.stage === "new" && now - Date.parse(r.createdAt) > 2 * 3600e3), today = open.filter(r => r.remindAt && Date.parse(r.remindAt) <= now + 10 * 3600e3), wait = open.filter(r => r.waitShop?.at);
      const owe = L.filter(l => l.payLater && !l.paidAt && now - Date.parse(l.createdAt || 0) > 3 * 864e5), noAddr = L.filter(l => NUDGE[0][1](l));
      const lines = [today.length && `⏰ Напоминаний на сегодня: ${today.length}` + today.slice(0, 6).map(r => "\n · " + reqLine(r)).join(""), wait.length && `🏬 Ждём ответ бутика: ${wait.length}`, late.length && `🟠 Заявки, которые никто не взял: ${late.length}`, owe.length && `💳 Ждём оплату больше 3 дней: ${owe.length}`, noAddr.length && `📦 Заказы без адреса: ${noAddr.length}`, open.length && `📋 Заявок в работе: ${open.length}`].filter(Boolean);
      if (lines.length) { try { await toAdmins(store, { text: `Доброе утро! Сводка Trend Büro\n\n${lines.join("\n")}${appLink ? "\n\nОфис: " + appLink + "office" : ""}`, disable_web_page_preview: true }, send); digest = true; } catch {} }
      st.day = day; st.at = new Date(now).toISOString(); delete st._rev; try { await store.put(st); } catch {}
    }
  }
  return { sent, orders, digest };
}
