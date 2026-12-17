import test from "node:test";
import assert from "node:assert/strict";
import { readOrderScreens, cleanOrderScan } from "../lib/orderscan.js";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]).toString("base64");

test("scan: client, items, delivery cleaned; prices to EUR; nothing invented", async () => {
  const answer = { client: { name: "Ольга", instagram: "@olga.p", telegram: "", phone: "067 111 22 33" },
    items: [{ brand: "Dior", title: "Saddle Bag", color: "Black", size: "", qty: 1, price: 4510, currency: "EUR", boutique: 4100, boutiqueCurrency: "EUR" }, { brand: "", title: "" }, { brand: "Golden Goose", title: "Super-Star", size: "38", price: 700, currency: "USD" }],
    delivery: { name: "Ольга Петренко", phone: "+380671112233", city: "Київ", npType: "branch", npPoint: "№ 12", address: "" }, dest: "ua", note: "к пятнице" };
  let sent;
  const fetchImpl = async (url, o) => { sent = JSON.parse(o.body); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }) }; };
  const r = await readOrderScreens([png, png], { fx: { rates: { USD: { rate: 1.17 } } }, fetchImpl, key: "k" });
  assert.equal(sent.contents[0].parts.length, 3);
  assert.equal(r.client.instagram, "olga.p"); assert.equal(r.client.phone, "0671112233");
  assert.equal(r.items.length, 2); assert.equal(r.items[0].price, 4510); assert.equal(r.items[0].cost, 4100);
  assert.equal(r.items[1].price, Math.round(700 / 1.17)); assert.equal(r.items[1].size, "38");
  assert.equal(r.delivery.npPoint, "12"); assert.equal(r.dest, "ua"); assert.equal(r.note, "к пятнице");
});

test("scan: bad image refused, unknown values dropped", async () => {
  await assert.rejects(() => readOrderScreens(["aGVsbG8="], { key: "k", fetchImpl: async () => ({}) }), /JPEG|PNG/);
  const c = cleanOrderScan({ client: { phone: "12" }, items: [], delivery: { npType: "rocket" }, dest: "moon" }, {});
  assert.equal(c.client.phone, ""); assert.equal(c.delivery.npType, "branch"); assert.equal(c.dest, "ua");
});

test("скрин → категория вещи: только из списка, иначе пусто (17.12)", () => {
  const c = cleanOrderScan({ client: {}, items: [{ brand: "Dior", title: "Lady Dior", cat: "bag" }, { brand: "Alo", title: "Leggings", cat: "sport" }, { brand: "X", title: "Y", cat: "rocket" }], delivery: {}, dest: "ua" }, {});
  assert.deepEqual(c.items.map(i => i.cat), ["bag", "sport", ""]);
});
