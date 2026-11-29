import test from "node:test";
import assert from "node:assert/strict";
import { opClientsLite } from "../lib/staffops.js";

// получатели из прошлых заказов: сам клиент и другие люди, свежие первыми, без повторов
test("clients list carries past recipients", async () => {
  const cs = [{ _id: "customer.o1", offline: true, profile: { name: "Ольга Петренко", phone: "+380671112233" } }];
  const dv = (name, phone, city, np) => ({ name, phone, city, npType: "branch", npPoint: np, address: "" });
  const ls = [
    { _id: "l1", cust: "customer.o1", status: "delivered", total: 500, createdAt: "2026-10-01", dest: "ua", delivery: dv("Ольга Петренко", "0671112233", "Київ", "12") },
    { _id: "l2", cust: "customer.o1", status: "delivered", total: 300, createdAt: "2026-11-01", dest: "ua", delivery: dv("Марія Коваль", "+380501234567", "Львів", "5") },
    { _id: "l3", cust: "customer.o1", status: "work", total: 200, createdAt: "2026-11-20", dest: "ua", delivery: dv("Ольга Петренко", "+38 067 111 22 33", "Київ", "40") },
    { _id: "l4", cust: "customer.o1", status: "work", total: 100, createdAt: "2026-11-21", handover: true, delivery: { city: "Київ" } },
  ];
  const store = { list: async t => (t === "customer" ? cs : ls) };
  const r = await opClientsLite(store), c = r.body.clients[0];
  assert.equal(c.rc.length, 2);
  assert.equal(c.rc[0].name, "Ольга Петренко"); assert.equal(c.rc[0].npPoint, "40"); assert.equal(c.rc[0].self, true); assert.equal(c.rc[0].n, 2);
  assert.equal(c.rc[1].name, "Марія Коваль"); assert.equal(c.rc[1].self, false);
  assert.equal(c.rcm, undefined);
});
