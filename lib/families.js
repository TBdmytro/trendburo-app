// Семьи клиентов (владелец, 11.12.2026): муж и жена / мама и дочь заказывают отдельно, а для нас это один клиент.
// Один документ families = { list:[{id,name,keys:[ключ клиента],by,at}] }. Ключ клиента — как soCliKey в приложении
// (cust… / tg<id> / @username / n:<имя>). Клиент в одной семье максимум; у каждого остаются свои заказы и адреса.
const ID = "families";
const ok = body => ({ code: 200, body }), bad = error => ({ code: 400, body: { error } });
const key = k => { const s = String(k || "").trim(); return s.length >= 2 && s.length <= 120 ? s : ""; };

async function doc(store) {
  const d = await store.get(ID);
  return d && d._type === "families" ? d : { _id: ID, _type: "families", list: [] };
}

export async function opFam(store) { return ok({ list: (await doc(store)).list || [] }); }

/** создать или изменить семью: {id?, name, keys[]}; ключи убираются из других семей */
export async function opFamSave(store, d = {}, by = "") {
  const keys = [...new Set((Array.isArray(d.keys) ? d.keys : []).map(key).filter(Boolean))].slice(0, 12);
  if (keys.length < 2) return bad("Выберите хотя бы двух клиентов");
  const name = String(d.name || "").replace(/\s+/g, " ").trim().slice(0, 60) || "Сім'я";
  const D = await doc(store);
  const id = /^[a-z0-9]{6,20}$/.test(String(d.id || "")) ? String(d.id) : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  let list = (D.list || []).filter(f => f.id !== id).map(f => ({ ...f, keys: (f.keys || []).filter(k => !keys.includes(k)) })).filter(f => f.keys.length >= 2);
  const fam = { id, name, keys, by: String(by || "").slice(0, 60), at: new Date().toISOString() };
  list = [...list, fam];
  D.list = list; await store.put(D);
  return ok({ fam, list });
}

/** разъединить семью целиком ({id}) или убрать одного человека ({id, key}) */
export async function opFamDel(store, d = {}) {
  const D = await doc(store), id = String(d.id || ""), k = key(d.key);
  D.list = (D.list || []).map(f => f.id !== id ? f : k ? { ...f, keys: f.keys.filter(x => x !== k) } : null).filter(f => f && f.keys.length >= 2);
  await store.put(D);
  return ok({ list: D.list });
}
