// Финансы: расходы (водитель, подарки, пакеты, открытки, сладкое…) и бюджет на подарки — по годам.
// Один документ на год: finance.<год> = { list:[{id,cat,a,d,note,by,at}], giftBudget }. Видит и меняет только владелец (уведомления админки).
const CATS = ["driver", "gift", "pack", "card", "sweet", "other"];
const docId = y => "finance." + y;
const yearOf = d => { const m = /^(\d{4})-\d{2}-\d{2}$/.exec(String(d || "")); return m ? +m[1] : new Date().getFullYear(); };
const ok = body => ({ code: 200, body }), bad = error => ({ code: 400, body: { error } });

async function getYear(store, y) {
  const d = await store.get(docId(y));
  return d && d._type === "finance" ? d : { _id: docId(y), _type: "finance", year: y, list: [], giftBudget: 0 };
}

/** все годы, где есть расходы или бюджет, — клиенту одним ответом (данных мало: десятки строк в месяц) */
export async function opFin(store) {
  const docs = (await store.list("finance", {}, { limit: 50 })).filter(x => /^finance\.\d{4}$/.test(x._id));
  const years = {};
  for (const x of docs) years[x.year || +x._id.slice(8)] = { list: (x.list || []).slice(-2000), giftBudget: Number(x.giftBudget) || 0, goals: x.goals || {} };
  return ok({ years, cats: CATS });
}

export async function opFinAdd(store, d, by) {
  const a = Math.round(Number(String(d.a ?? "").replace(",", ".")) * 100) / 100;
  if (!(a > 0 && a < 1e6)) return bad("Сумма?");
  const cat = CATS.includes(d.cat) ? d.cat : "other";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(d.d || "")) ? String(d.d) : new Date().toISOString().slice(0, 10);
  const y = yearOf(date), doc = await getYear(store, y);
  const id = /^[a-z0-9]{6,20}$/.test(String(d.id || "")) ? String(d.id) : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  if (doc.list.some(x => x.id === id)) return ok({ item: doc.list.find(x => x.id === id), year: y }); // повтор той же кнопки
  const item = { id, cat, a, d: date, note: String(d.note || "").replace(/\s+/g, " ").trim().slice(0, 120), by: String(by || "").slice(0, 60), at: new Date().toISOString() };
  doc.list = [...(doc.list || []), item]; await store.put(doc);
  return ok({ item, year: y });
}

export async function opFinDel(store, d) {
  const y = Number(d.y) || yearOf(d.d), doc = await getYear(store, y), id = String(d.id || "");
  const item = (doc.list || []).find(x => x.id === id); if (!item) return ok({ gone: true });
  doc.list = doc.list.filter(x => x.id !== id); await store.put(doc);
  return ok({ item, year: y });
}

export async function opFinSet(store, d) {
  const y = Number(d.y) || new Date().getFullYear(); if (y < 2020 || y > 2100) return bad("Год?");
  if (d.goal !== undefined) { // цель месяца (вкладка «План»)
    const m = Number(d.m), g = Math.round(Number(d.goal) || 0); if (!(m >= 1 && m <= 12)) return bad("Месяц?"); if (g < 0 || g > 1e8) return bad("Цель?");
    const doc = await getYear(store, y); doc.goals = { ...(doc.goals || {}), [m]: g }; await store.put(doc); return ok({ year: y, goals: doc.goals });
  }
  const b = Math.round(Number(d.giftBudget) || 0); if (b < 0 || b > 1e7) return bad("Бюджет?");
  const doc = await getYear(store, y); doc.giftBudget = b; await store.put(doc);
  return ok({ year: y, giftBudget: b });
}
