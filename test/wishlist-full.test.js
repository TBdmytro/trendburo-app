/* Полный прогон вишлистов (15.12.2026): подарки по 100 и 200 €, «целиком», лимиты, статусы, скрытые цены, возврат оплаты. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../lib/store.js";
import * as W from "../lib/wishlist.js";

const prod = (id, price, status = "published") => ({ _id: "product." + id, _type: "product", status, title: "Item " + id, brand: "Dior", images: [{ url: "https://cdn.sanity.io/" + id + ".jpg" }], pricing: { ua: price } });
const future = () => new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
async function setup(opts) {
  const st = new MemoryStore(); for (const p of [prod("a", 1000), prod("b", 590), prod("c", 300)]) await st.put(p);
  const s = await W.wlSave(st, "customer.1", "Анна Коваль", { title: "ДН", occasion: "birthday", date: future(), term: "date", opts });
  return { st, code: s.body.list.code };
}
const pay = async (st, token) => { const [g] = await st.list("wlg", { token }, { limit: 1 }); await W.wlGiftSet(st, { id: g._id, link: "https://pay.example/" + token }, "Олена"); return W.wlGiftSet(st, { id: g._id, st: "paid" }, "Олена"); };

test("вишлист: подарки по 100 и 200 € складываются, вещь собирается полностью → «подаровано», дальше дарить нельзя", async () => {
  const { st, code } = await setup();
  const k = (await W.wlItem(st, "customer.1", { code, pid: "product.a" })).body.list.items[0].k;
  const amounts = [100, 200, 100, 200, 200];
  for (const [i, a] of amounts.entries()) { const r = await W.wlGift(st, { code, k, amount: a, name: "Гість " + i, contact: "@g" + i }); assert.equal(r.code, 200); assert.equal(r.body.amount, a); await pay(st, r.body.token); }
  let it = (await W.wlMine(st, "customer.1")).body.lists[0].items[0]; assert.equal(it.got, 800); assert.equal(it.left, 200); assert.equal(it.st, "part");
  const last = await W.wlGift(st, { code, k, amount: 500, name: "Ігор", contact: "+380" }); assert.equal(last.body.amount, 200, "больше остатка — урезается до остатка");
  await pay(st, last.body.token);
  it = (await W.wlMine(st, "customer.1")).body.lists[0].items[0]; assert.equal(it.got, 1000); assert.equal(it.left, 0); assert.equal(it.st, "done");
  assert.equal((await W.wlGift(st, { code, k, amount: 100, name: "X", contact: "@x" })).code, 400, "собранную вещь дарить нельзя");
  const mine = (await W.wlMine(st, "customer.1")).body.lists[0]; assert.equal(mine.total, 1000); assert.equal(mine.people, 6); assert.equal(mine.gifts.length, 6);
  assert.equal((await W.wlTopup(st, "customer.1", { code, k })).code, 400, "доплачивать нечего");
  await W.wlItemOrder(st, { code, k, order: "TB-123" }); assert.equal((await W.wlMine(st, "customer.1")).body.lists[0].items[0].st, "order");
});

test("вишлист: минимум 20 €, «только целиком», инкогніто выключено, возврат оплаты уменьшает собранное", async () => {
  const { st, code } = await setup({ part: false, anon: false });
  const k = (await W.wlItem(st, "customer.1", { code, pid: "product.b" })).body.list.items[0].k;
  assert.equal((await W.wlGift(st, { code, k, amount: 100, name: "A", contact: "@a" })).code, 400, "частями нельзя");
  const anon = await W.wlGift(st, { code, k, full: true, anon: true, name: "", contact: "@a" }); assert.equal(anon.code, 400, "инкогніто выключено — нужно имя");
  const f = await W.wlGift(st, { code, k, full: true, name: "Оля", contact: "@o" }); assert.equal(f.body.amount, 590);
  const paid = await pay(st, f.body.token); assert.equal(paid.body.item.st, "done");
  const [g] = await st.list("wlg", { token: f.body.token }, { limit: 1 });
  const back = await W.wlGiftSet(st, { id: g._id, st: "refund" }, "Олена"); assert.equal(back.body.item.got, 0); assert.equal(back.body.item.left, 590);
  const { st: st2, code: c2 } = await setup();
  const k2 = (await W.wlItem(st2, "customer.1", { code: c2, pid: "product.c" })).body.list.items[0].k;
  assert.equal((await W.wlGift(st2, { code: c2, k: k2, amount: 10, name: "A", contact: "@a" })).code, 400, "меньше 20 € нельзя");
  assert.equal((await W.wlGift(st2, { code: c2, k: k2, amount: 20, name: "A", contact: "@a" })).code, 200);
});

test("вишлист: скрытые цены — гость видит только процент; лимиты 40 вещей и 20 списков; удаление вещи без подарков", async () => {
  const { st, code } = await setup({ prices: false });
  const k = (await W.wlItem(st, "customer.1", { code, pid: "product.a" })).body.list.items[0].k;
  const g = await W.wlGift(st, { code, k, amount: 200, name: "A", contact: "@a" }); await pay(st, g.body.token);
  const pub = (await W.wlPublic(st, code)).body.items[0]; assert.equal(pub.price, undefined); assert.equal(pub.left, undefined); assert.equal(pub.pct, 20);
  const k2 = (await W.wlItem(st, "customer.1", { code, pid: "product.c" })).body.list.items[1].k;
  assert.equal((await W.wlItem(st, "customer.1", { code, del: k2 })).code, 200, "вещь без подарков удаляется");
  for (let i = 0; i < 39; i++) await W.wlItem(st, "customer.1", { code, pid: "product.b" });
  assert.equal((await W.wlItem(st, "customer.1", { code, pid: "product.b" })).code, 400, "больше 40 вещей нельзя");
  for (let i = 0; i < 19; i++) await W.wlSave(st, "customer.1", "Анна", { title: "L" + i });
  assert.equal((await W.wlSave(st, "customer.1", "Анна", { title: "21-й" })).code, 400, "больше 20 списков нельзя");
  assert.equal((await W.wlSave(st, "customer.2", "Чужой", { code, title: "взлом" })).code, 403, "чужой список не правится");
});

test("вишлист: двое жмут «целиком» одновременно — второй получает отказ, частичный подарок держит сумму", async () => {
  const { st, code } = await setup();
  const k = (await W.wlItem(st, "customer.1", { code, pid: "product.a" })).body.list.items[0].k;
  const p = await W.wlGift(st, { code, k, amount: 200, name: "A", contact: "@a" }); assert.equal(p.code, 200);
  const f1 = await W.wlGift(st, { code, k, full: true, name: "B", contact: "@b" }); assert.equal(f1.body.amount, 800, "целиком = остаток минус неоплаченные заявки");
  assert.equal((await W.wlGift(st, { code, k, full: true, name: "C", contact: "@c" })).code, 409);
  assert.equal((await W.wlGift(st, { code, k, amount: 100, name: "D", contact: "@d" })).code, 409, "свободной суммы нет");
});

test("вишлист: вещь с неоплаченной заявкой гостя не убрать; менеджер отменил заявку — можно", async () => {
  const { st, code } = await setup();
  const k = (await W.wlItem(st, "customer.1", { code, pid: "product.a" })).body.list.items[0].k;
  const g = await W.wlGift(st, { code, k, amount: 200, name: "A", contact: "@a" }); assert.equal(g.code, 200);
  const [rec] = await st.list("wlg", { token: g.body.token }, { limit: 1 });
  assert.equal((await W.wlItem(st, "customer.1", { code, del: k })).code, 400, "заявка");
  await W.wlGiftSet(st, { id: rec._id, link: "https://pay.example/1" }, "QA");
  assert.equal((await W.wlItem(st, "customer.1", { code, del: k })).code, 400, "ссылка на оплату выдана");
  await W.wlGiftSet(st, { id: rec._id, st: "cancel" }, "QA");
  assert.equal((await W.wlItem(st, "customer.1", { code, del: k })).code, 200);
});
