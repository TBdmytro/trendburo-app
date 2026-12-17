/** Уведомления от приложения «TB Офис» (17.12): Web Push на телефоны команды — без засорения Telegram.
 *  Ключи VAPID создаются один раз и лежат в базе (settings.vapid). Подписка — только у сотрудников, адрес — только у известных push-служб.
 *  Кому пуш не дошёл (значок не поставлен) — тому сообщение в Telegram, как раньше. */
import webpush from "web-push";
import { createHash } from "node:crypto";

const KEY_ID = "settings.vapid";
const ok = body => ({ code: 200, body }), err = (code, error) => ({ code, body: { error } });
const s1 = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
/* только настоящие push-службы браузеров (Apple, Google, Mozilla, Microsoft) — сервер не шлёт запросы на чужие адреса */
const PUSH_HOST = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|googleapis\.com|push\.services\.mozilla\.com|mozaws\.net|notify\.windows\.com)(:443)?\//i;

export async function vapid(store) {
  let k = await store.get(KEY_ID).catch(() => null);
  if (!k?.pub || !k?.priv) { const g = webpush.generateVAPIDKeys(); k = { _id: KEY_ID, _type: "settings", pub: g.publicKey, priv: g.privateKey, at: new Date().toISOString() }; await store.put(k); }
  return k;
}
const subId = endpoint => "pushsub." + createHash("sha256").update(String(endpoint)).digest("hex").slice(0, 24);

export async function opPushKey(store) { return ok({ key: (await vapid(store)).pub }); }

export async function opPushSub(store, d, uid, by) {
  const s = d?.sub || {}, endpoint = String(s.endpoint || ""), keys = s.keys || {};
  if (!PUSH_HOST.test(endpoint) || endpoint.length > 900) return err(400, "Этот браузер не поддерживает уведомления");
  if (!/^[A-Za-z0-9_-]{40,200}$/.test(String(keys.p256dh || "")) || !/^[A-Za-z0-9_-]{10,60}$/.test(String(keys.auth || ""))) return err(400, "Неверная подписка");
  const doc = { _id: subId(endpoint), _type: "pushsub", uid: s1(uid, 40), by: s1(by, 80), sub: { endpoint, keys: { p256dh: String(keys.p256dh), auth: String(keys.auth) } }, ua: s1(d.ua, 140), at: new Date().toISOString() };
  await store.put(doc);
  return ok({ on: true });
}
export async function opPushOff(store, d, uid) {
  const id = subId(d?.endpoint || ""); const x = await store.get(id).catch(() => null);
  if (x && x._type === "pushsub" && String(x.uid) === String(uid)) await store.del(id);
  return ok({ on: false });
}

/** Отправить всем подпискам команды (или только этим uid). Мёртвые подписки (404/410) удаляются. → { n, got:Set(uid) } */
export async function pushTeam(store, payload, { only = null, sendImpl = null } = {}) {
  const subs = (await store.list("pushsub", {}, { limit: 300 }).catch(() => [])).filter(x => !only || only.has(String(x.uid)));
  const got = new Set(); let n = 0;
  if (!subs.length) return { n, got };
  const k = await vapid(store), send = sendImpl || ((sub, body, opt) => webpush.sendNotification(sub, body, opt));
  webpush.setVapidDetails("mailto:info@trendburo.com.ua", k.pub, k.priv);
  const body = JSON.stringify({ title: s1(payload.title, 80) || "Trend Büro", body: s1(payload.body, 240), url: String(payload.url || "/beta.html?go=office").slice(0, 300), tag: s1(payload.tag, 60), badge: Number(payload.badge) || 0 });
  for (const x of subs) {
    try { await send(x.sub, body, { TTL: 12 * 3600, urgency: "high" }); n++; got.add(String(x.uid)); }
    catch (e) { if (e?.statusCode === 404 || e?.statusCode === 410) { try { await store.del(x._id); } catch {} } }
  }
  return { n, got };
}

/** Команде: пуш тем, у кого стоит значок; остальным админам — Telegram. */
export async function notifyTeam(store, msg, { toAdmins, adminChats, send, sendImpl } = {}) {
  const p = await pushTeam(store, msg, { sendImpl }).catch(() => ({ n: 0, got: new Set() }));
  let tgN = 0;
  if (toAdmins) {
    const rest = adminChats ? new Set((await adminChats(store)).map(String).filter(c => !p.got.has(c))) : null;
    if (!rest || rest.size) { try { tgN = await toAdmins(store, { text: msg.text || [msg.title, msg.body].filter(Boolean).join("\n") + (msg.link ? "\n\nОткрыть: " + msg.link : ""), disable_web_page_preview: true }, send, "", "sendMessage", rest); } catch {} }
  }
  return { push: p.n, tg: tgN };
}
