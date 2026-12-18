import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../lib/store.js";
import { opPult, opReqNew, opReqSave, opReqParse, setPult } from "../lib/pult.js";

test("пульт: заявка создаётся отдельно от заказов, ведётся по этапам, счётчики верные", async () => {
  const st = new MemoryStore();
  await st.put({ _id: "customer.1", _type: "customer", tg: { username: "marina.kyiv" }, profile: { name: "Марина" } });
  await st.put({ _id: "lead.o1", _type: "lead", kind: "order", status: "paid" });
  await st.put({ _id: "product.x", _type: "product", status: "incoming" });
  assert.equal((await opReqNew(st, { want: {} }, "Д")).code, 400, "пустая заявка не создаётся");
  const r = await opReqNew(st, { cust: "customer.1", want: { brand: "Chanel", type: "shoes", size: "38", budget: "2000" }, img: "https://cdn.sanity.io/x.jpg", guess: { brand: 1, evil$: 1 } }, "Дмитрий");
  assert.equal(r.code, 200); const q = r.body.req;
  assert.equal(q.stage, "new"); assert.equal(q.who.nick, "marina.kyiv"); assert.equal(q.want.budget, 2000); assert.deepEqual(q.guess, { brand: true });
  assert.equal((await st.list("lead", {})).length, 1, "в заказы заявка не попала");
  await setPult(st, { tasks: [{ t: "Дубли LV", st: "done" }], hacked: 1 });
  let p = (await opPult(st)).body;
  assert.equal(p.counts.reqs, 1); assert.equal(p.counts.orders, 1); assert.equal(p.counts.approve, 1); assert.equal(p.tasks.length, 1);
  assert.equal((await st.get("settings.pult")).hacked, undefined);
  const s2 = await opReqSave(st, { id: q._id, stage: "taken" }, "Аня"); assert.equal(s2.body.req.stage, "taken"); assert.equal(s2.body.req.takenBy, "Аня");
  await opReqSave(st, { id: q._id, stage: "order" }, "Аня"); p = (await opPult(st)).body; assert.equal(p.counts.reqs, 0);
  assert.equal((await opReqSave(st, { id: "lead.o1", stage: "taken" }, "x")).code, 404, "заказ этим не правится");
});

test("пульт: разбор скрина — ответ сервиса превращается в поля; сервис недоступен — пустая догадка без ошибки", async () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
  const fake = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ brand: "Chanel", type: "shoes", model: "", color: "Black", size: "38", budget: 0, nick: "@marina.kyiv", sure: { brand: true } }) }] } }] }));
  const r = await opReqParse({ data: jpg }, { key: "k", fetchImpl: fake });
  assert.equal(r.body.guess.brand, "Chanel"); assert.equal(r.body.guess.nick, "marina.kyiv"); assert.equal(r.body.guess.budget, null);
  const bad = await opReqParse({ data: jpg }, { key: "k", fetchImpl: async () => new Response("", { status: 429 }) });
  assert.equal(bad.code, 200); assert.equal(bad.body.guess, null);
  assert.equal((await opReqParse({ data: "aGVsbG8=" }, { key: "k" })).code, 400, "не картинка");
});

test("напоминания: выходные → понедельник 10:00 по Германии; наступившее уходит команде один раз; сводка раз в день (17.12)", async () => {
  const { autoRemind, berlinAt, tzParts, runReminders } = await import("../lib/pult.js");
  const sat = Date.parse("2026-12-19T14:00:00Z"), a = autoRemind(sat); // суббота
  assert.equal(a.at, new Date(berlinAt(2026, 12, 21, 10, 0)).toISOString()); assert.equal(tzParts(Date.parse(a.at)).h, 10); assert.equal(tzParts(Date.parse(a.at)).wd, 0);
  assert.equal(autoRemind(Date.parse("2026-12-16T12:00:00Z")), null, "среда днём — без напоминания");
  const fri = autoRemind(Date.parse("2026-12-18T20:30:00Z")); assert.equal(tzParts(Date.parse(fri.at)).wd, 0, "пятница вечером → понедельник");
  assert.equal(new Date(berlinAt(2026, 7, 6, 10, 0)).toISOString(), "2026-07-06T08:00:00.000Z", "летом 10:00 = 08:00 UTC");
  const st = new MemoryStore(), msgs = [], toAdmins = async (s, b) => { msgs.push(b.text); return 1; };
  const r = (await opReqNew(st, { who: { nick: "olga" }, want: { brand: "Loro Piana", type: "shoes", size: "39" }, remindAt: "2026-12-21T09:00:00Z", remindNote: "проверить лоферы" }, "Д")).body.req;
  assert.equal(r.remindAt, "2026-12-21T09:00:00.000Z");
  assert.equal((await runReminders(st, { toAdmins, now: Date.parse("2026-12-21T08:00:00Z") })).sent, 0, "рано — не шлём");
  const x = await runReminders(st, { toAdmins, now: Date.parse("2026-12-21T09:05:00Z"), appLink: "https://t.me/b?startapp=" });
  assert.equal(x.sent, 1); assert.match(msgs[0], /Loro Piana/); assert.match(msgs[0], /startapp=rq_/); assert.ok(x.digest, "понедельник 10:05 — утренняя сводка");
  const y = await runReminders(st, { toAdmins, now: Date.parse("2026-12-21T09:15:00Z") }); assert.equal(y.sent, 0); assert.ok(!y.digest, "второй раз за день не шлём");
  const NOW = { now: Date.parse("2026-12-18T12:00:00Z") };
  const s2 = await opReqSave(st, { id: r._id, remindAt: "2026-12-28T09:00:00Z" }, "Д", NOW); assert.equal(s2.body.req.remindSent, null, "новое время — снова отправится");
  assert.equal((await opReqSave(st, { id: r._id, remindAt: "вчера" }, "Д")).code, 400);
  // 18.12 (п.66): прошедшее время не принимается — иначе напоминание уйдёт сразу; то же время, что уже стоит, можно прислать снова (смена заметки)
  const past = await opReqSave(st, { id: r._id, remindAt: "2026-12-01T09:00:00Z" }, "Д", NOW);
  assert.equal(past.code, 400); assert.match(past.body.error || JSON.stringify(past.body), /прошла/);
  assert.equal((await st.get(r._id)).remindAt, "2026-12-28T09:00:00.000Z", "старое напоминание на месте");
  const again = await opReqSave(st, { id: r._id, remindAt: "2026-12-28T09:00:00.000Z", remindNote: "Спросить бутик" }, "Д", { now: Date.parse("2026-12-29T12:00:00Z") });
  assert.equal(again.code, 200, "то же время после срока — не ошибка");
  assert.equal((await opReqSave(st, { id: r._id, remindAt: "2026-12-18T11:55:00Z" }, "Д", NOW)).code, 200, "5 минут назад — ещё можно (часы телефона)");
});

test("уведомления: пуш тем, у кого значок, Telegram — остальным; ждём бутик 4 ч; застрявшие заказы пачкой (17.12)", async () => {
  const { runReminders } = await import("../lib/pult.js"), { opPushSub, pushTeam } = await import("../lib/push.js");
  const st = new MemoryStore(), tgTo = [], pushed = [];
  assert.equal((await opPushSub(st, { sub: { endpoint: "https://evil.example.com/x", keys: { p256dh: "a".repeat(80), auth: "b".repeat(20) } } }, "1", "Д")).code, 400, "чужой адрес — нет");
  assert.equal((await opPushSub(st, { sub: { endpoint: "https://web.push.apple.com/QQ123", keys: { p256dh: "a".repeat(80), auth: "b".repeat(20) } } }, "111", "Дмитрий")).code, 200);
  const toAdmins = async (s, b, send, key, m, only) => { tgTo.push([...(only || [])]); return (only || []).size || 0; }, adminChats = async () => ["111", "222"];
  const sendImpl = async (sub, body) => { pushed.push(JSON.parse(body)); };
  const r = (await opReqNew(st, { who: { nick: "olga" }, want: { brand: "Loro Piana", type: "shoes" }, remindAt: "2026-12-21T09:00:00Z" }, "Д")).body.req;
  await opReqSave(st, { id: r._id, waitShop: true }, "Д");
  const w = await st.get(r._id); w.waitShop.at = "2026-12-21T04:00:00Z"; await st.put(w);
  await st.put({ _id: "lead.a", _type: "lead", kind: "order", status: "work", createdAt: "2026-12-17T09:00:00Z", cname: "Ольга", delivery: {} });
  const x = await runReminders(st, { toAdmins, adminChats, sendImpl, now: Date.parse("2026-12-21T09:05:00Z") });
  assert.equal(x.sent, 2, "напоминание + бутик молчит");
  assert.ok(pushed.some(p => /Loro Piana/.test(p.title) && /req=/.test(p.url)), "пуш ведёт на заявку");
  assert.ok(pushed.some(p => /Бутик молчит 5 ч/.test(p.title)));
  assert.ok(pushed.some(p => /Нет адреса/.test(p.title) && /Ольга/.test(p.body)), "заказ без адреса пачкой");
  assert.ok(tgTo.filter(t => t.length).every(t => t.join() === "222"), "Telegram только тому, у кого нет значка");
  const y = await runReminders(st, { toAdmins, adminChats, sendImpl, now: Date.parse("2026-12-21T10:00:00Z") });
  assert.equal(y.orders, 0, "тот же заказ — не раньше чем через 3 дня");
  const z = await runReminders(st, { toAdmins, adminChats, sendImpl, now: Date.parse("2026-12-21T14:00:00Z") }); assert.equal(z.sent, 1, "бутик — второй раз через 4 ч");
  await opReqSave(st, { id: r._id, waitShop: false }, "Д"); assert.equal((await st.get(r._id)).waitShop, null);
  assert.equal((await pushTeam(st, { title: "t" }, { sendImpl: async () => { const e = new Error("gone"); e.statusCode = 410; throw e; } })).n, 0);
  assert.equal((await st.list("pushsub", {})).length, 0, "мёртвая подписка удалена");
});
