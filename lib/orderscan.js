/**
 * Новый заказ по скриншоту: Gemini читает 1–3 скриншота (переписка с клиентом в Instagram/Telegram,
 * страница вещи на сайте бренда, данные доставки) и возвращает клиента, вещи и доставку.
 * Менеджер всё проверяет на шаге «Итог» и только потом создаёт заказ. Скриншоты нигде не сохраняются.
 * Ключ — только GEMINI_API_KEY на сервере.
 */
import { toEur, FX_CURRENCIES } from "./fx.js";
import { ScreenError, SCREEN_MODEL } from "./screens.js";

const PROMPT = `Это скриншоты для заказа в байерском сервисе люксовых вещей (Trend Büro): переписка с клиентом в Instagram или Telegram,
страница вещи на сайте бренда, данные для доставки (Нова Пошта, адрес в Европе). Скриншотов может быть несколько — собери всё вместе.
Верни JSON:
- client: кто заказывает (не получатель!): name (имя, если видно), instagram (ник без @, если это Instagram — ник собеседника в шапке чата), telegram (ник без @), phone (как написан).
- items: вещи, которые клиент заказывает. Для каждой: brand (бренд, например "Dior"), title (модель без бренда), color, size, qty (число, по умолчанию 1),
  price — сумма, которую клиенту НАЗВАЛИ в переписке за эту вещь (число), currency — её валюта (EUR, USD, UAH…),
  boutique — цена на сайте бренда, если виден скриншот сайта (число), boutiqueCurrency.
  Если цены нет — 0. Одна вещь в нескольких размерах — отдельные вещи.
  cat — что это за вещь, одно слово: bag (сумка, рюкзак), slg (кошелёк, картхолдер), kids (детская одежда и обувь), luggage (чемодан), home (для дома: плед, посуда), shoes (обувь), clothes (одежда), sport (спортивная одежда и обувь: Alo, Nike, On, лосины, топы), acc (ремень, шарф, шапка, очки-не-оптика, аксессуар), jewelry (украшение), watch (часы), eyewear (очки), beauty (косметика, парфюм); если непонятно — пусто.
- delivery: кому и куда отправить: name (ФИО получателя), phone, country (если не Украина), city, npType ("branch" отделение, "locker" поштомат, "courier" курьер/адрес),
  npPoint (номер отделения или поштомата цифрами), postcode, address (улица и дом для курьера или Европы).
- dest: "ua" — Украина (Нова Пошта, украинский город), "eu" — страна Европы, "dxb" — Дубай/ОАЭ; если не понятно — "ua".
- note: коротко, что ещё важно из переписки (сроки, подарок, упаковка), иначе пусто.
Скриншоты пронумерованы по порядку, с 0. Бывает много вещей сразу (10–20): фото вещи (часто отдельным скрином) и скрин её страницы на сайте бренда — это ОДНА вещь, собери в одну запись по модели, цвету и артикулу.
Для каждой вещи: photoImg — номер скриншота, где лучше всего видна сама вещь (фото товара; не переписка и не мелкая иконка), -1 если такого нет;
photoBox — рамка вещи на этом скриншоте [ymin, xmin, ymax, xmax] в долях 0–1000 (только сама вещь, без текста и кнопок).
Ничего не выдумывай: чего не видно — пусто или 0. Наши собственные реплики (магазина) не путай с клиентом.`;

const SCAN_CATS = ["bag", "shoes", "clothes", "sport", "acc", "jewelry", "watch", "eyewear", "beauty", "slg", "kids", "luggage", "home"];
const S = { type: "STRING" }, N = { type: "NUMBER" };
const SCHEMA = {
  type: "OBJECT",
  properties: {
    client: { type: "OBJECT", properties: { name: S, instagram: S, telegram: S, phone: S } },
    items: { type: "ARRAY", items: { type: "OBJECT", properties: { brand: S, title: S, cat: S, color: S, size: S, qty: N, price: N, currency: S, boutique: N, boutiqueCurrency: S, photoImg: N, photoBox: { type: "ARRAY", items: N } } } },
    delivery: { type: "OBJECT", properties: { name: S, phone: S, country: S, city: S, npType: S, npPoint: S, postcode: S, address: S } },
    dest: S, note: S
  },
  required: ["client", "items", "delivery", "dest"]
};

const str = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const nick = v => str(v, 40).replace(/^@+/, "").replace(/^https?:\/\/(www\.)?(instagram\.com|t\.me)\//i, "").replace(/[/?#].*$/, "").replace(/[^A-Za-z0-9._]/g, "");
const phone = v => { const s = str(v, 30).replace(/[^\d+]/g, ""); return s.replace(/\D/g, "").length >= 9 ? s : ""; };
const eurOf = (v, cur, fx) => { const n = Number(v); if (!(n > 0 && n < 1e7)) return 0; const c = str(cur, 3).toUpperCase() || "EUR"; if (c === "EUR") return Math.round(n); if (!FX_CURRENCIES.includes(c)) return 0; const e = toEur(n, c, fx); return e ? Math.round(e) : 0; };

/** Ответ модели — только данные: чистим и ограничиваем. */
export function cleanOrderScan(r, fx, nImg = 16) {
  const c = r.client || {}, d = r.delivery || {};
  const items = (Array.isArray(r.items) ? r.items : []).slice(0, 40).map(i => ({
    brand: str(i.brand, 60), title: str(i.title, 120), color: str(i.color, 60), size: str(i.size, 16),
    cat: SCAN_CATS.includes(i.cat) ? i.cat : "",
    qty: Math.max(1, Math.min(20, Math.round(Number(i.qty) || 1))),
    price: eurOf(i.price, i.currency, fx), cost: eurOf(i.boutique, i.boutiqueCurrency || i.currency, fx),
    ...photoOf(i, nImg)
  })).filter(i => i.brand || i.title);
  const npType = ["branch", "locker", "courier"].includes(d.npType) ? d.npType : "branch";
  return {
    client: { name: str(c.name, 80), instagram: nick(c.instagram), telegram: nick(c.telegram), phone: phone(c.phone) },
    items,
    delivery: { name: str(d.name, 80), phone: phone(d.phone), country: str(d.country, 40), city: str(d.city, 60), npType, npPoint: str(d.npPoint, 10).replace(/[^\d]/g, ""), postcode: str(d.postcode, 12), address: str(d.address, 160) },
    dest: ["ua", "eu", "dxb"].includes(r.dest) ? r.dest : "ua",
    note: str(r.note, 300)
  };
}

/** Где на скриншоте фото вещи — чтобы приложение вырезало обложку. Мусор отбрасываем. */
function photoOf(i, nImg) {
  const k = Math.round(Number(i.photoImg)); if (!(k >= 0 && k < nImg)) return {};
  const b = (Array.isArray(i.photoBox) ? i.photoBox : []).map(Number); if (b.length !== 4 || b.some(x => !(x >= 0 && x <= 1000))) return { photoImg: k };
  const [y0, x0, y1, x1] = b; if (y1 - y0 < 40 || x1 - x0 < 40) return { photoImg: k };
  return { photoImg: k, photoBox: [y0, x0, y1, x1].map(Math.round) };
}

const typeOf = buf => buf[0] === 0xff && buf[1] === 0xd8 ? "image/jpeg" : buf[0] === 0x89 && buf[1] === 0x50 ? "image/png" : buf.slice(8, 12).toString() === "WEBP" ? "image/webp" : null;

/** imgs — base64 скриншотов (1–16). */
export async function readOrderScreens(imgs, { fx, fetchImpl = fetch, key = process.env.GEMINI_API_KEY, model = SCREEN_MODEL(), timeoutMs = 55000 } = {}) {
  if (!key) throw new ScreenError("Распознавание не подключено: нужен GEMINI_API_KEY в Vercel");
  const parts = [];
  for (const data of (Array.isArray(imgs) ? imgs : []).slice(0, 16)) {
    const buf = Buffer.from(String(data || ""), "base64"), type = typeOf(buf);
    if (!buf.length || buf.length > 3e6 || !type) throw new ScreenError("Нужен скриншот JPEG/PNG до 3 МБ", { status: 400 });
    parts.push({ inline_data: { mime_type: type, data: String(data) } });
  }
  if (!parts.length) throw new ScreenError("Нет скриншота", { status: 400 });
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), timeoutMs);
  let r;
  try {
    r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST", signal: ctrl.signal, headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts: [...parts, { text: PROMPT }] }], generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: SCHEMA } })
    });
  } catch (e) { throw new ScreenError(e.name === "AbortError" ? "Сканер не ответил вовремя — попробуйте ещё раз" : "Нет связи со сканером", { retryAfter: 10 }); }
  finally { clearTimeout(t); }
  if (r.status === 429) throw new ScreenError("Сканер занят (лимит Gemini) — попробуйте через минуту", { retryAfter: 40, status: 429 });
  if (!r.ok) throw new ScreenError("Сканер ответил ошибкой " + r.status, { status: r.status });
  const j = await r.json();
  const text = j.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
  let parsed; try { parsed = JSON.parse(text); } catch { throw new ScreenError("Не удалось прочитать ответ сканера"); }
  return cleanOrderScan(parsed, fx, parts.length);
}
