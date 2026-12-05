/**
 * Конвейер одной позиции: нормализация → дубли → цены → проверка полей → строка предпросмотра.
 * Ничего не публикует. Публикация — отдельным действием администратора (lib/publish.js).
 */
import { normalize, hash, CATEGORIES } from "./normalize.js";
import { findMatch, leadMax, LEAD_LIMIT } from "./match.js";
import { priceOffer, mergeConfig, roundTo, unifiedPrice } from "./pricing.js";
import { orderImages } from "./images.js";

// надбавка в евро до процента — по бренду (Golden Goose: сначала +10 €, потом +10%)
export const BRAND_ADD = { "golden goose": 10 };
// свой процент наценки по бренду и категории (вместо обычных 10%): Hermès — обувь +12%
export const BRAND_PCT = { hermes: { shoes: 0.12, home: 0.12 } }; // Hermès: обувь и посуда (Art de la table) +12%
const brandKey = b => String(b || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
// своя наценка на модели: вместо процента — фиксированные € к цене бутика (Loro Piana Summer Walk / Open Walk: +200 €);
// меховые версии (Lammfell, Shearling, Pelz…) — по обычному правилу (+10%)
// своя комиссия по бренду для недорогих вещей (по цене бутика): Louis Vuitton — сумки дешевле 1500 € и всё остальное (косметички, картхолдеры…) дешевле 500 € — +12%
export const BRAND_BAND = [
  { brand: "louis vuitton", cats: ["bags"], below: 1500, pct: 0.12, label: "Louis Vuitton: сумки до 1500 €" },
  { brand: "louis vuitton", notCats: ["bags"], below: 500, pct: 0.12, label: "Louis Vuitton: до 500 €" },
  // Loro Piana: головные уборы (кепки, шапки, панамы, береты), мужские и женские — +12% (владелец, 18.11)
  { brand: "loro piana", subs: ["hats"], re: /(\b(hats?|caps?|beanies?|berets?|bucket|baseball|cappell\w*|berrett\w*|chapeau|bonnet|cloche|fedora|balaclava|cagoule|passamontagna|turban)\b|m[uü]tzen?\b|kappen?\b|h[uü]te?\b)/i, below: Infinity, pct: 0.12, label: "Loro Piana: головные уборы +12%" },
  // Sporty & Rich (владелец, 20.11): до 50 € +20 €, 50–150 € +30 €, 150–400 € +40 €, от 400 € +10%; обувь до 400 € +40 €, дальше +10%. flat — ровно эти суммы.
  // Корзина (2+ вещи, −10 € за вещь; от 400 € по бутику — весь заказ +10%) и доставка +10 € до 300 € — считаются на сайте в корзине (srCart в index.html)
  { brand: "sporty & rich", cats: ["shoes"], below: Infinity, pct: 0.10, flat: true, tiers: [[400, 40]], label: "Sporty & Rich: обувь до 400 € +40 €, дальше +10%" },
  { brand: "sporty & rich", below: Infinity, pct: 0.10, flat: true, tiers: [[50, 20], [150, 30], [400, 40]], label: "Sporty & Rich: до 50 € +20 €, до 150 € +30 €, до 400 € +40 €, дальше +10%" },
  { brand: "stone island", below: Infinity, pct: 0.10, tiers: [[250, 30], [400, 40]], label: "Stone Island: до 250 € +30 €, до 400 € +40 €, дальше +10%" }, // владелец, 16.11
  // Rimowa, чемоданы по размеру (владелец, 01.12): +10% к цене бутика и сверху ровная сумма — Cabin / Compact / Pilot +30 €, Check-In M / Trunk S +40 €, Check-In L / Trunk / Trunk Plus / XL +50 €; остальное Rimowa — общее правило
  { brand: "rimowa", cats: ["bags"], reAny: /\bcheck-?\s?in\s+m\b|\btrunk\s+s\b/i, below: Infinity, pct: 0.10, plus: 40, label: "Rimowa Check-In M / Trunk S: +10% +40 €" },
  { brand: "rimowa", cats: ["bags"], reAny: /\bcheck-?\s?in\s+l\b|\btrunk\b/i, below: Infinity, pct: 0.10, plus: 50, label: "Rimowa Check-In L / Trunk: +10% +50 €" },
  { brand: "rimowa", cats: ["bags"], reAny: /^(?!.*\bfor\b).*\b(cabin|compact|pilot)\b/i, below: Infinity, pct: 0.10, plus: 30, label: "Rimowa Cabin: +10% +30 €" }
];
export function brandBand(brand, category, boutique, prod = null) {
  const b = brandKey(brand), c = category || "other";
  const subOk = r => !r.subs || (prod && (r.subs.includes(prod.sub) || (r.re && ["accessories", "other"].includes(c) && r.re.test(String(prod.title || "")))));
  return BRAND_BAND.find(r => r.brand === b && boutique > 0 && boutique < r.below && (!r.cats || r.cats.includes(c)) && (!r.notCats || !r.notCats.includes(c)) && subOk(r) && (!r.reAny || (prod && r.reAny.test(String(prod.title || ""))))) || null;
}
export const MODEL_ADD = [{ brand: "loro piana", re: /\b(summer|open)\b[\w\s-]{0,25}?\bwalk\b/i, add: 250, label: "Summer / Open Walk", maxBoutique: 1199.99 }];
export const FUR_RE = /(lammfell|schaffell|shearling|pelz|fellfutter|\bfell\b|\bfur\b|fourrure|pelliccia|montone|nerz|\bmink\b|zobel|sable|мех)/i;
export function modelAdd(brand, prod) {
  if (!prod) return null; const b = String(brand || "").toLowerCase().trim(), t = String(prod.title || "");
  const r = MODEL_ADD.find(x => x.brand === b && x.re.test(t)); if (!r) return null;
  const furTxt = [t, ...(prod.materials || []), prod.description || ""].join(" ");
  return FUR_RE.test(furTxt) ? null : r;
}
export function priceFor(offer, cfgIn, pinned, category = null, brand = "", prod = null) {
  let cfg = mergeConfig(cfgIn);
  let ma = !(pinned > 0) && offer.boutique > 0 && offer.sourceKind !== "eyewear-supplier" ? modelAdd(brand, prod) : null;
  if (ma && ma.maxBoutique && offer.boutique > ma.maxBoutique) ma = null; // дорогие версии (от 1200 € у бутика) — обычные +10%
  if (ma) { const v = roundTo(offer.boutique + ma.add, cfg.step || 5, "up");
    return { rule: "+" + ma.add + " € (" + ma.label + ")", ua: v, eu: v, dxb: v, steps: [`Цена бутика ${offer.boutique} € + ${ma.add} € (${ma.label}) = ${v} €`], blocked: false, needsReview: false, reasons: [], spread: null, purchase: null, boutique: offer.boutique, currency: offer.currency, region: offer.region }; }
  { const bb = !(pinned > 0) && offer.sourceKind !== "eyewear-supplier" ? brandBand(brand, category, offer.boutique, prod) : null;
    if (bb) { const mins = cfg.official?.minAdd || {}, minAdd = bb.tiers ? ((bb.tiers.find(t => offer.boutique < t[0]) || [0, 0])[1]) : bb.min > 0 ? bb.min : Number(mins[category] ?? mins.default) || 0, add = bb.plus > 0 ? offer.boutique * bb.pct + bb.plus : bb.flat && minAdd > 0 ? minAdd : Math.max(offer.boutique * bb.pct, minAdd), v = roundTo(offer.boutique + add, cfg.step || 5, "up"), pct = Math.round(bb.pct * 100);
      return { rule: "+" + pct + "%" + (bb.plus > 0 ? " +" + bb.plus + " €" : "") + " (" + bb.label + ")", ua: v, eu: v, dxb: v, steps: [bb.plus > 0 ? `Цена бутика ${offer.boutique} € +${pct}% +${bb.plus} € = ${v} € (${bb.label})` : add > offer.boutique * bb.pct ? `Цена бутика ${offer.boutique} € + минимум ${minAdd} € = ${v} € (${bb.label})` : `Цена бутика ${offer.boutique} € +${pct}% = ${v} € (${bb.label})`], blocked: false, needsReview: false, reasons: [], spread: null, purchase: offer.purchase ?? null, boutique: offer.boutique, currency: offer.currency, region: offer.region }; } }
  // единое правило из «Правил цен» — одинаково для всех товаров (кроме очков поставщиков); закреплённая цена главнее
  if (cfg.unified?.on && offer.sourceKind !== "eyewear-supplier") {
    const r = pinned > 0 ? { final: pinned, rule: "закреплённая цена", steps: [`Закреплено: ${pinned} €`], reasons: [], blocked: false, needsReview: false } : unifiedPrice(offer.boutique, category, cfg);
    return { rule: r.rule, ua: r.final, eu: r.final, dxb: r.final, steps: r.steps, blocked: r.blocked, needsReview: r.needsReview, reasons: r.reasons, spread: null, purchase: offer.purchase ?? null, boutique: offer.boutique, currency: offer.currency, region: offer.region };
  }
  // магазины-поставщики (Alo Yoga и др.): одна наценка во все регионы
  if (offer.sourceKind === "retailer" && cfg.official.retailerMarkup) cfg = { ...cfg, official: { ...cfg.official, markup: { ...cfg.official.markup, ...cfg.official.retailerMarkup } } };
  // своя наценка у товара (кнопка «В Trend Büro»: +10% к цене бутика) — одна цена во все регионы, вверх до шага округления
  // минимальная наценка — как на сайте: по категории из «Настроек цен» (обувь 40 €, одежда 15 € …): наценка = max(процент, минимум)
  const bpct = BRAND_PCT[brandKey(brand)]?.[category]; if (bpct > 0 && offer.flatMarkup > 0) offer = { ...offer, flatMarkup: bpct };
  const pre = Number(BRAND_ADD[String(brand || "").toLowerCase().trim()]) || 0;
  if (offer.flatMarkup > 0 && !(pinned > 0) && offer.boutique > 0 && pre > 0) {
    const pct = Math.round(offer.flatMarkup * 100), v = roundTo((offer.boutique + pre) * (1 + offer.flatMarkup), cfg.step || 5, "up");
    return { rule: "+" + pre + " € +" + pct + "%", ua: v, eu: v, dxb: v, steps: [`Цена бутика ${offer.boutique} € + ${pre} € = ${offer.boutique + pre} €, +${pct}% = ${v} €`], blocked: false, needsReview: false, reasons: [], spread: null, purchase: null, boutique: offer.boutique, currency: offer.currency, region: offer.region };
  }
  if (offer.flatMarkup > 0 && !(pinned > 0) && offer.boutique > 0) {
    const mins = cfg.official?.minAdd || {}, minAdd = Number(mins[category] ?? mins.default) || 0, pct = Math.round(offer.flatMarkup * 100);
    const add = Math.max(offer.boutique * offer.flatMarkup, minAdd), v = roundTo(offer.boutique + add, cfg.step || 5, brandKey(brand) === "hermes" ? "down" : "up"); /* Hermès: вниз до 5 € (владелец, 18.11: 895 +12% = 1002,40 → 1000) */
    return { rule: add > offer.boutique * offer.flatMarkup ? "+" + minAdd + " € (минимум)" : "+" + pct + "%", ua: v, eu: v, dxb: v,
      steps: [add > offer.boutique * offer.flatMarkup ? `Цена бутика ${offer.boutique} € + минимум ${minAdd} € = ${v} €` : `Цена бутика ${offer.boutique} € +${pct}% = ${v} €`], blocked: false, needsReview: false, reasons: [], spread: null, purchase: null, boutique: offer.boutique, currency: offer.currency, region: offer.region };
  }
  if (offer.sourceKind === "eyewear-supplier") {
    const r = priceOffer({ kind: "eyewear-supplier", boutique: offer.boutique, purchase: offer.purchase, pinned }, cfg);
    return { rule: r.rule, ua: r.final, eu: r.final, dxb: r.final, steps: r.steps, blocked: r.blocked, needsReview: r.needsReview, reasons: r.reasons, spread: r.spread, purchase: r.purchase, boutique: offer.boutique, currency: offer.currency, region: offer.region };
  }
  // закреплённая цена — это цена для Украины; Европа и Дубай пересчитываются от неё своими коэффициентами
  const by = {}; let base = null;
  for (const d of ["ua", "eu", "dxb"]) {
    const pin = pinned > 0 ? (d === "ua" ? pinned : roundTo(pinned * (1 + cfg.official.markup[d]) / (1 + cfg.official.markup.ua), cfg.step, cfg.rounding)) : null;
    const r = priceOffer({ kind: "official", boutique: offer.boutique, dest: d, purchase: offer.purchase, pinned: pin, category, retailer: offer.sourceKind === "retailer" }, cfg); by[d] = r.final; if (d === "ua") base = r;
  }
  return { rule: base.rule, ...by, steps: base.steps, blocked: base.blocked, needsReview: base.needsReview, reasons: base.reasons, spread: base.spread, purchase: base.purchase, boutique: offer.boutique, currency: offer.currency, region: offer.region };
}

/**
 * @param raw     сырой товар из адаптера/файла
 * @param src     источник (sourceWith)
 * @param ctx     {existing: product[], pricingCfg, now, jobId, urlHints}
 */
export function buildItem(raw, src, ctx) {
  const cfg = mergeConfig(ctx.pricingCfg);
  const n = normalize(raw, src, { now: ctx.now, urlHints: ctx.urlHints });
  const issues = [...n.issues];
  const match = findMatch(n, ctx.existing || []);
  const existing = match.matchId ? (ctx.existing || []).find(p => p._id === match.matchId) : null;
  const pinned = existing?.overrides?.pinnedPrice || null;
  const pricing = priceFor(n.offer, cfg, pinned, n.model.category);
  pricing.reasons.forEach(t => issues.push({ level: pricing.blocked ? "error" : "warn", code: pricing.blocked ? "price-blocked" : "price-review", text: t }));

  // фото: порядок по источнику, предметные раньше «на модели»; обложка должна быть надёжной
  const ord = orderImages(n.model.images.map(i => i.url));
  n.model.images = ord.images.map(url => ({ url, rights: src.imageRights }));
  if (ord.images.length && !ord.coverSure) issues.push({ level: "warn", code: "cover", text: "Нет предметного фото — выберите обложку вручную" });
  n.variants.forEach(v => { v.images = orderImages(v.images.map(i => i.url)).images.map(url => ({ url, rights: src.imageRights })); });
  const colorsWithSameImages = n.variants.filter(v => v.color).map(v => v.images[0]?.url).filter(Boolean);
  if (new Set(n.variants.map(v => v.color).filter(Boolean)).size > 1 && new Set(colorsWithSameImages).size === 1)
    issues.push({ level: "warn", code: "color-photos", text: "У разных цветов одинаковое фото — проверьте, что фото соответствуют цвету" });

  let kind;
  const lm = leadMax(n.offer.supplierLeadDays);
  if (src.kind === "eyewear-supplier" && lm !== null && lm > LEAD_LIMIT) kind = "excluded";
  else if (issues.some(i => i.level === "error")) kind = issues.some(i => ["no-price", "no-photo"].includes(i.code)) && !n.model.sourceTitle ? "error" : "incomplete";
  else if (match.status === "possible-duplicate") kind = "duplicate";
  else kind = match.status === "update" ? "update" : "new";
  if (src.kind === "eyewear-supplier" && lm === null) issues.push({ level: "warn", code: "lead-unknown", text: "Срок поставки неизвестен — предложение не выбирается автоматически" });
  if (kind === "excluded") issues.push({ level: "info", code: "lead", text: `Срок поставщика до ${lm} дн. — больше ${LEAD_LIMIT}` });
  if (!n.model.category) n.model.category = null;

  return {
    _id: `item.${ctx.jobId}.${hash(n.offer.url || n.model._id)}`,
    _type: "importItem", jobId: ctx.jobId, sourceId: src.id, url: n.offer.url,
    kind, match, issues, model: n.model, variants: n.variants, offer: n.offer,
    pricing, priceBefore: existing?.pricing?.ua ?? null,
    categoryLabel: CATEGORIES[n.model.category] || "—",
    selected: kind === "new" || kind === "update", createdAt: ctx.now
  };
}
