import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../lib/store.js";
import { addSeen, sweepGone, supplierDups } from "../lib/catsweep.js";

const prod = (i, status, extra = {}) => ({ _id: "product.u." + i, _type: "product", status, title: "Tee " + i, colors: ["White"], sourceUrl: "https://shop.com/products/tee-" + i, offers: [{ sourceId: "s-x", url: "https://shop.com/products/tee-" + i }], pricing: { boutique: 100 }, history: [], ...extra });

test("каталог: снимаем то, чего нет у магазина; при сбое — ничего", async () => {
  const st = new MemoryStore();
  for (let i = 0; i < 60; i++) await st.put(prod(i, i < 55 ? "published" : "draft"));
  await addSeen(st, "s-x", "run1", Array.from({ length: 58 }, (_, i) => "tee-" + i)); // нет 58 (draft) и 59 (draft)
  const r = await sweepGone(st, "s-x", "run1", { apply: true });
  assert.equal(r.gone, 2); assert.equal(r.del, 2);
  assert.equal(await st.get("product.u.59"), null);
  // магазин отдал мало — сбой, не трогаем
  await addSeen(st, "s-x", "run2", ["tee-1"]);
  const r2 = await sweepGone(st, "s-x", "run2", { apply: true });
  assert.ok(r2.skipped); assert.equal((await st.get("product.u.5")).status, "published");
});

test("каталог: дубли одного поставщика — остаётся опубликованная", async () => {
  const st = new MemoryStore();
  await st.put(prod(1, "draft", { title: "Logo Tee" })); await st.put(prod(2, "published", { title: "Logo Tee" })); await st.put(prod(3, "draft", { title: "Other" }));
  const r = await supplierDups(st, "s-x", { apply: true });
  assert.equal(r.del, 1); assert.equal(await st.get("product.u.1"), null); assert.ok(await st.get("product.u.2"));
});
