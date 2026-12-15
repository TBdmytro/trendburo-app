/* Финансы видят только владелец и отмеченные им сотрудники (15.12.2026). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../lib/store.js";
import { finWho, opFinAcc, opFinGrant } from "../lib/finaccess.js";

test("финансы: владелец — всегда; сотрудник — только отмеченный; клиент — никогда; снял роль — доступ пропал", async () => {
  const st = new MemoryStore();
  await st.put({ _id: "settings.notify", _type: "settings", chats: [{ id: 100 }] });
  const owner = { _id: "customer.100", _type: "customer", staff: true, tg: { id: 100 }, profile: { name: "Дмитрий" } };
  const mgr = { _id: "customer.200", _type: "customer", staff: true, tg: { id: 200, username: "mgr" }, profile: { name: "Олена" } };
  const cli = { _id: "customer.300", _type: "customer", tg: { id: 300 }, fin: true };
  for (const c of [owner, mgr, cli]) await st.put(c);
  const own = ["100"];
  assert.deepEqual(await finWho(st, 100, owner), { owner: true, fin: true });
  assert.equal((await finWho(st, 200, mgr)).fin, false, "сотрудник без отметки не видит");
  assert.equal((await finWho(st, 300, cli)).fin, false, "клиент не видит, даже с флагом");
  assert.equal((await opFinGrant(st, { id: 300, on: true }, "x", own)).code, 404, "клиенту открыть нельзя");
  assert.equal((await opFinGrant(st, { id: 100, on: false }, "x", own)).code, 400, "владельца не снять");
  assert.equal((await opFinGrant(st, { id: 200, on: true }, "Дмитрий", own)).code, 200);
  assert.equal((await finWho(st, 200, await st.get("customer.200"))).fin, true);
  const L = (await opFinAcc(st, own)).body.staff; assert.deepEqual(L.map(x => [x.id, x.fin, x.owner]), [["100", true, true], ["200", true, false]]);
  await st.patchMany(["customer.200"], { staff: false });
  assert.equal((await finWho(st, 200, await st.get("customer.200"))).fin, false, "сняли роль сотрудника — финансы закрылись");
});
