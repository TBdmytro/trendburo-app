import test from "node:test";
import assert from "node:assert/strict";
import { opFin, opFinAdd, opFinDel, opFinSet } from "../lib/finance.js";

const mem = () => { const M = new Map(); return { get: async id => M.get(id) || null, put: async d => { M.set(d._id, JSON.parse(JSON.stringify(d))); }, list: async t => [...M.values()].filter(x => x._type === t) }; };

test("expenses: add, list by year, delete and budget", async () => {
  const st = mem();
  const a = await opFinAdd(st, { cat: "driver", a: "120,5", d: "2026-11-27", note: "Киев" }, "Дмитрий");
  assert.equal(a.code, 200); assert.equal(a.body.item.a, 120.5); assert.equal(a.body.year, 2026);
  await opFinAdd(st, { cat: "nope", a: 18, d: "2027-01-03" }, "Дмитрий");
  assert.equal((await opFinAdd(st, { a: 0 })).code, 400);
  await opFinSet(st, { y: 2026, giftBudget: 500 });
  const r = (await opFin(st)).body;
  assert.equal(r.years[2026].list.length, 1); assert.equal(r.years[2026].giftBudget, 500); assert.equal(r.years[2027].list[0].cat, "other");
  const del = await opFinDel(st, { id: a.body.item.id, y: 2026 });
  assert.equal(del.body.item.a, 120.5);
  assert.equal((await opFin(st)).body.years[2026].list.length, 0);
  // «Вернуть»: тот же id добавляется обратно
  await opFinAdd(st, del.body.item, "Дмитрий"); assert.equal((await opFin(st)).body.years[2026].list[0].id, a.body.item.id);
});

test("расход: повтор с той же меткой не записывается второй раз", async () => {
  const st = mem(), d = { id: "mabc123xyz", cat: "gift", a: 50, d: "2026-12-17" };
  await opFinAdd(st, d, "Дмитрий"); const r = await opFinAdd(st, { ...d, a: 70 }, "Дмитрий");
  assert.equal(r.body.item.a, 50); assert.equal((await opFin(st)).body.years[2026].list.length, 1);
  await opFinAdd(st, { ...d, id: "mabc124xyz" }, "Дмитрий"); assert.equal((await opFin(st)).body.years[2026].list.length, 2);
});
