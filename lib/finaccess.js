/* Доступ к финансам (15.12.2026, владелец: «только отмеченные видят финансы, это секретная информация»).
   Владелец — тот, кто подключён к уведомлениям админки (adminChats). Видит финансы всегда и решает, кому ещё открыть.
   Сотрудник видит финансы, только если владелец отметил его (customer.fin) И он всё ещё сотрудник (снял роль — доступ пропал сам).
   Клиенты и не отмеченные сотрудники — 403 на сервере; в приложении у них нет кнопки «Финансы» и недельного заработка. */
import { adminChats } from "./access.js";
import { customerId } from "./customers.js";

export async function finWho(store, uid, c) {
  const owner = (await adminChats(store).catch(() => [])).includes(String(uid));
  return { owner, fin: owner || (!!c?.staff && c?.fin === true) };
}

/** Список сотрудников с отметкой «видит финансы» — только для владельца. */
export async function opFinAcc(store, ownerIds) {
  const L = await store.list("customer", { staff: true }, { limit: 200 });
  const own = new Set((ownerIds || []).map(String));
  return { code: 200, body: { staff: L.map(c => ({ id: String(c.tg?.id || c._id.replace(/^customer\./, "")), name: c.profile?.name || c.tg?.name || "", username: c.tg?.username || "", fin: own.has(String(c.tg?.id)) || c.fin === true, owner: own.has(String(c.tg?.id)) }))
    .sort((a, b) => (b.owner - a.owner) || (b.fin - a.fin) || a.name.localeCompare(b.name)) } };
}

/** Владелец отмечает / снимает. Отметить можно только сотрудника; себя (владельца) снять нельзя. */
export async function opFinGrant(store, d, by, ownerIds) {
  const id = String(d?.id || "").replace(/\D/g, "").slice(0, 20); if (!id) return { code: 400, body: { error: "Нет сотрудника" } };
  if ((ownerIds || []).map(String).includes(id)) return { code: 400, body: { error: "Владелец видит финансы всегда" } };
  const c = await store.get(customerId(id)).catch(() => null);
  if (!c || c._type !== "customer" || !c.staff) return { code: 404, body: { error: "Это не сотрудник" } };
  const on = !!d.on; await store.patchMany([c._id], { fin: on, finBy: String(by || "").slice(0, 60), finAt: new Date().toISOString() });
  return { code: 200, body: { id, fin: on } };
}
