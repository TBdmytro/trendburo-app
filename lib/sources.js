/**
 * Реестр источников и адаптеры. Новый бренд или поставщик = новая запись здесь
 * (+ при необходимости свой адаптер), остальной конвейер не меняется.
 *
 * verified: что проверено о каждом источнике на момент написания (29.09.2026).
 * Значения, помеченные «не проверено», подтверждаются при первом живом запуске и видны в админке.
 */
import { safeFetch, parseRobots, robotsAllows, SourceBlocked, FetchError } from "./http.js";
import { parseProductPage, parseSitemap } from "./jsonld.js";
import { toEur } from "./fx.js";

export const SOURCES = {
  "louis-vuitton": {
    id: "louis-vuitton", name: "Louis Vuitton", brand: "Louis Vuitton", kind: "official", adapter: "brand-site",
    region: "DE", currency: "EUR", domains: ["louisvuitton.com"],
    home: "https://de.louisvuitton.com/deu-de/homepage",
    productPattern: "/deu-de/products/", regionPath: "/deu-de/",
    sitemaps: ["https://de.louisvuitton.com/sitemap.xml"],
    imageDomains: ["louisvuitton.com"],
    imageRights: "source-link", rateMs: 3000,
    checks: [
      "Официального API и партнёрского фида нет — бренд продаёт только сам",
      "robots.txt (eu.louisvuitton.com): страницы товаров не закрыты, закрыты поиск, сортировка, MyLV",
      "Фото: по умолчанию показ по ссылке; копирование включается в админке с указанием основания (разрешение бренда)",
      "Адрес sitemap немецкого каталога не проверен из этого окружения"
    ]
  },
  "dior": {
    id: "dior", name: "Dior", brand: "Dior", kind: "official", adapter: "brand-site",
    region: "DE", currency: "EUR", domains: ["dior.com"],
    home: "https://www.dior.com/de_de/fashion",
    productPattern: "/de_de/fashion/products/", regionPath: "/de_de/",
    sitemaps: ["https://www.dior.com/sitemap.xml"],
    imageDomains: ["dior.com", "christiandior.com"],
    imageRights: "source-link", rateMs: 2000,
    checks: [
      "Партнёрская программа есть только у Dior Beauty; для моды фида нет",
      "robots.txt: crawl-delay 1 с, закрыты couture-товары, JSON-файлы, поиск — правила соблюдаются",
      "sitemap объявлен в robots.txt: https://www.dior.com/sitemap.xml",
      "Фото: по умолчанию показ по ссылке; копирование включается в админке с указанием основания (разрешение бренда)"
    ]
  },
  "gucci": {
    id: "gucci", name: "Gucci", brand: "Gucci", kind: "official", adapter: "brand-site",
    region: "DE", currency: "EUR", domains: ["gucci.com"],
    home: "https://www.gucci.com/de/de/",
    productPattern: "/de/de/pr/", regionPath: "/de/de/",
    sitemaps: ["https://www.gucci.com/sitemap.xml"],
    imageDomains: ["gucci.com"],
    imageRights: "source-link", rateMs: 3000,
    checks: [
      "Партнёрская программа существует в сетях (Rakuten/VigLink) — нужна одобренная заявка; фид с разрешёнными фото подключается как источник «Фид»",
      "Сайт: адрес sitemap и доступность страниц не проверены из этого окружения"
    ]
  },
  "optica-bassol": {
    id: "optica-bassol", name: "Optica Bassol", brand: null, kind: "eyewear-supplier", adapter: "shopify",
    region: "ES", currency: "EUR", domains: ["opticabassol.com"],
    home: "https://www.opticabassol.com",
    collections: ["gafas-de-sol-gucci", "gafas-de-sol-dior", "gafas-de-sol-saint-laurent", "gafas-de-sol-prada", "gafas-de-sol-miu-miu", "gafas-de-sol-bottega-veneta", "gafas-de-sol-cartier", "gafas-de-sol-celine", "chanel-gafas-de-sol"],
    imageDomains: ["opticabassol.com", "cdn.shopify.com"],
    imageRights: "source-link", rateMs: 1500,
    checks: [
      "Shopify: products.json разделов не запрещён robots.txt (запрещены только /collections/*sort_by*)",
      "Цена бутика = compare_at_price, закупка = price; если compare_at_price нет — цена требует проверки",
      "Срок поставки в products.json отсутствует → по правилам не подходит автоматически, пока не указан"
    ]
  },
  "opticalh": {
    id: "opticalh", name: "OpticalH", brand: null, kind: "eyewear-supplier", adapter: "none",
    region: null, currency: "EUR", domains: [], imageRights: "source-link", rateMs: 2000,
    checks: ["Нужен адрес сайта или файл выгрузки поставщика — подключение не выполнено"]
  },
  "file": {
    id: "file", name: "Файл CSV/JSON", brand: null, kind: "file", adapter: "file",
    region: null, currency: "EUR", domains: [], imageRights: "copy-allowed", rateMs: 0,
    checks: ["Загрузка файла из админки; регион и тип цен указываются при загрузке"]
  },
  "feed": {
    id: "feed", name: "Партнёрский фид", brand: null, kind: "official", adapter: "file",
    region: null, currency: "EUR", domains: [], imageRights: "copy-allowed", rateMs: 1000,
    checks: ["Фид партнёрской сети (CSV/XML/JSON). Нужен адрес фида после одобрения заявки"]
  }
};

export function sourceWith(settings, id) {
  // встроенный источник или подключённый из админки по ссылке (settings.custom)
  const base = SOURCES[id] || (settings?.custom && settings.custom.id === id ? settings.custom : null);
  if (!base) throw new Error("Неизвестный источник: " + id);
  const s = { ...(settings || {}) }; delete s.custom;
  const src = { ...base, ...s, domains: s.domains || base.domains, imageDomains: s.imageDomains || base.imageDomains || base.domains };
  // Копирование фото — только если включено и указано основание (кто и когда разрешил)
  src.custom = !SOURCES[id];
  src.imageRights = s.photoCopy && s.photoCopy.allowed && String(s.photoCopy.basis || "").trim().length >= 5 ? "copy-allowed" : (base.kind === "file" ? "copy-allowed" : "source-link");
  return src;
}

/** Выбор страны «Германия» в магазинах Shopify (то же, что сохраняет переключатель страны на сайте). */
export const EU_COOKIE = "localization=DE; cart_currency=EUR";
/** Магазины: названия и описания товаров — на английском. */
export const EN_LANG = "en-GB,en;q=0.9";

/** Активная валюта витрины на странице магазина Shopify. */
export function pageCurrency(html) {
  return (String(html).match(/Shopify\.currency\s*=\s*\{"active":"([A-Z]{3})"/) || String(html).match(/"currencyCode"\s*:\s*"([A-Z]{3})"/) || String(html).match(/og:price:currency"\s+content="([A-Z]{3})"/) || [])[1] || null;
}

/** Перед загрузкой: магазин, где Европа выбирается по стране посетителя, должен отдать евро. Иначе — стоп, без пересчёта. */
export async function assertEuPrices(src, net) {
  if (!src.geoEu) return;
  // главная страница: валюта витрины есть на любой странице магазина, а товар-образец может исчезнуть
  const r = await net.get(src, src.home.replace(/\/$/, "") + "/", { types: ["text/html"], maxBytes: 4_000_000 });
  const cur = pageCurrency(r.text);
  if (cur !== "EUR") throw new Error(`Магазин отдал цены не в евро (${cur || "валюта не определена"}) — загрузка остановлена, чтобы не поставить на витрину неевропейские цены`);
}

/** Контекст сети: соблюдение robots.txt и паузы между запросами одного источника. */
export function makeNet({ fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now() } = {}) {
  const robots = new Map(); const last = new Map();
  async function get(src, url, opts = {}) {
    const u = new URL(url);
    if (!robots.has(u.origin)) {
      try { const r = await safeFetch(u.origin + "/robots.txt", { domains: src.domains, fetchImpl, types: ["text/plain", "text/html"] }); robots.set(u.origin, parseRobots(r.text)); }
      catch (e) { if (e instanceof SourceBlocked) throw e; robots.set(u.origin, { rules: [], delay: null }); }
    }
    const rb = robots.get(u.origin);
    if (!robotsAllows(rb, u.pathname + u.search)) throw new FetchError("Путь запрещён robots.txt — не загружаем", 0, false);
    const gap = Math.max(src.rateMs || 0, (rb.delay || 0) * 1000);
    const wait = (last.get(src.id) || 0) + gap - now();
    if (wait > 0) await sleep(wait);
    last.set(src.id, now());
    // магазин определяет страну по посетителю: выбираем Германию тем же способом, что и переключатель страны на сайте
    return safeFetch(url, { domains: src.domains, fetchImpl, ...(src.geoEu ? { cookie: EU_COOKIE } : {}), ...(src.adapter === "shopify" ? { lang: EN_LANG } : {}), ...opts });
  }
  return { get };
}

/* ---------------- Адаптер: сайт бренда (schema.org на страницах товара) ---------------- */
export const brandSite = {
  isProductUrl(src, url) { try { const u = new URL(url); return u.pathname.includes(src.productPattern); } catch { return false; } },
  inRegion(src, url) { try { return new URL(url).pathname.startsWith(src.regionPath); } catch { return false; } },
  async product(src, url, net) {
    const r = await net.get(src, url);
    const raw = parseProductPage(r.text, r.url);
    if (!raw) throw new FetchError("На странице нет данных товара", r.status, false);
    return [raw];
  },
  /** Страница категории: ссылки на товары + следующая страница. */
  async category(src, url, net) {
    const r = await net.get(src, url);
    const links = new Set(); let next = null;
    for (const m of r.text.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
      let h; try { h = new URL(m[1].replace(/&amp;/g, "&"), r.url).href; } catch { continue; }
      if (this.isProductUrl(src, h) && this.inRegion(src, h)) links.add(h.split("?")[0]);
    }
    const nm = r.text.match(/<link[^>]+rel\s*=\s*["']next["'][^>]*href\s*=\s*["']([^"']+)["']/i) || r.text.match(/<a[^>]+rel\s*=\s*["']next["'][^>]*href\s*=\s*["']([^"']+)["']/i);
    if (nm) try { next = new URL(nm[1].replace(/&amp;/g, "&"), r.url).href; } catch {}
    return { products: [...links], next };
  },
  async sitemap(src, url, net) {
    const r = await net.get(src, url, { types: ["application/xml", "text/xml", "text/plain"] });
    const sm = parseSitemap(r.text);
    return { sitemaps: sm.sitemaps.filter(s => { try { return new URL(s).hostname.endsWith(src.domains[0]); } catch { return false; } }),
      products: sm.urls.filter(u => this.isProductUrl(src, u) && this.inRegion(src, u)) };
  }
};

/* ---------------- Адаптер: Shopify-магазин поставщика ---------------- */
export const shopify = {
  isProductUrl(src, url) { return /\/products\//.test(url); },
  async product(src, url, net) {
    const u = new URL(url); const handle = u.pathname.split("/products/")[1]?.split("/")[0];
    if (!handle) throw new FetchError("Не удалось определить товар по ссылке", 0, false);
    const r = await net.get(src, `${u.origin}${src.market || ""}/products/${handle}.json`, { types: ["application/json"] });
    return [shopifyToRaw(JSON.parse(r.text).product, u.origin, src)];
  },
  /** Раздел: products.json постранично, пока страницы не кончатся. */
  async collectionPage(src, handle, page, net, limit = 250) {
    // цены Германии берутся по каждому товару отдельно — страница поменьше, чтобы шаг загрузки укладывался во время
    const byJs = !!(src.euAjax || (src.geoEu && !src.market));
    if (byJs) limit = Math.min(limit, 30); // по запросу на каждый товар — страница поменьше, чтобы шаг укладывался в минуту сервера
    const origin = src.home.replace(/\/$/, "");
    // market — раздел региона магазина (например /en-de): цены и наличие для Европы, в евро
    const mk = src.market || "";
    // "__all__" — весь каталог магазина, иначе один раздел
    const path = handle === "__all__" ? `/products.json?limit=${limit}&page=${page}` : `/collections/${handle}/products.json?limit=${limit}&page=${page}`;
    const r = await net.get(src, origin + mk + path, { types: ["application/json"], maxBytes: 12_000_000 });
    const items = (JSON.parse(r.text).products || []);
    // раздел магазина «Женское»/«Мужское» — подсказка пола для товаров без пометки
    const g = handle === "__all__" ? null : /(^|-)(kids?|children|kinder|boys?|girls?|baby)(-|$)/i.test(handle) ? "k" : /(^|-)(women|womens|woman|female|damen|femme)(-|$)/i.test(handle) ? "w" : /(^|-)(men|mens|man|male|herren|homme)(-|$)/i.test(handle) ? "m" : null;
    // служебные позиции магазина (Internal, подарочные карты) на витрину не берём
    // по умолчанию берём только то, что сейчас можно купить: хотя бы один размер в наличии (старые распроданные позиции не тянем)
    const real = items.filter(p => !/^(internal|gift ?card)/i.test(String(p.product_type || "")) && !/gift ?card/i.test(p.title || "")
      && (src.onlyAvailable === false || (p.variants || []).some(v => v.available)));
    // цены Германии по каждому товару (products.json у магазина — в долларах): страница товара в формате магазина, как видит покупатель из Германии
    // магазин с Европой «по стране посетителя»: цену каждой вещи сверяем по странице товара для Германии — ровно то, что видит покупатель
    let list = real, jsFail = 0;
    if (byJs) {
      // магазин отвечает 429, если спрашивать слишком часто: пауза между товарами 0,7 с, на 429 — ждём и пробуем ещё раз
      const fast = { ...src, rateMs: Math.max(700, Math.min(src.rateMs || 700, 1000)) }, ok = [];
      const getJs = async h => { for (let t = 0; ; t++) { try { return await net.get(fast, `${origin}/products/${h}.js`, { types: ["application/json", "text/javascript"], maxBytes: 2_000_000 }); }
        catch (e) { if (t < 2 && /429|просит снизить/i.test(String(e && e.message))) { await new Promise(r => setTimeout(r, 8000 * (t + 1))); continue; } throw e; } } };
      for (const p of real) {
        try {
          const js = JSON.parse((await getJs(p.handle)).text);
          const byId = new Map((js.variants || []).map(v => [String(v.id), Number(v.price) / 100]));
          if (!(p.variants || []).every(v => byId.has(String(v.id)))) continue;  // нет цены Германии хотя бы для одного размера — товар не берём
          ok.push({ ...p, _eur: true, variants: p.variants.map(v => ({ ...v, price: byId.get(String(v.id)).toFixed(2) })) });
        } catch { jsFail++; /* без цены Германии товар не грузим — никаких пересчётов по курсу */ }
      }
      list = ok;
    }
    // seen — всё, что магазин сейчас продаёт (хотя бы один размер в наличии), даже если цену Германии сейчас не дочитали:
    // по этому списку в конце полного прохода убираем с витрины то, чего у магазина больше нет
    // more: Shopify отдаёт неполные страницы (скрытые товары вырезаются: у Alo 41 из 50) — идём дальше, пока страница заполнена хотя бы наполовину
    return { raws: list.map(p => { const r = shopifyToRaw(p, origin, src); if (g && !r.gender) r.gender = g; return r; }), more: items.length >= Math.ceil(limit / 2), seen: real.map(p => p.handle), jsFail };
  }
};

/**
 * Фото без повторов: у магазинов одно и то же фото часто стоит в списке несколько раз (обложка для каждого цвета/размера,
 * повторная загрузка того же файла с приставкой-«хвостом»). Сравниваем адрес без параметров и без служебных хвостов имени.
 */
export function uniqImages(list) {
  const key = u => { try { const x = new URL(u); let p = decodeURIComponent(x.pathname).toLowerCase();
    p = p.replace(/_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\.[a-z0-9]+$)/, "")   // хвост-UUID повторной загрузки
         .replace(/(_|-)?(copy|kopie)(_?\d+)?(?=\.[a-z0-9]+$)/, "").replace(/\s*\(\d+\)(?=\.[a-z0-9]+$)/, "")
         .replace(/_(\d+x\d*|\d*x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?=\.[a-z0-9]+$)/, "");
    return x.hostname + p; } catch { return String(u); } };
  const seen = new Set(), out = [];
  for (const u of list) { if (!u) continue; const k = key(u); if (seen.has(k)) continue; seen.add(k); out.push(u); }
  return out;
}

export function aloGender(sku, src = {}) { if (!/alo/i.test(String(src.brand || src.name || "") + " " + String(src.url || src.origin || ""))) return null; const m = String(sku || "").match(/^([MWU])\d/i); return m ? ({ m: "m", w: "w", u: "u" })[m[1].toLowerCase()] : null; }
export function shopifyToRaw(p, origin, src = null) {
  if (src && src.kind === "retailer") return shopifyRetailRaw(p, origin, src);
  const imgs = uniqImages((p.images || []).map(i => i.src));
  const byId = Object.fromEntries((p.images || []).map(i => [i.id, i.src]));
  const optName = i => (p.options || [])[i]?.name?.toLowerCase() || "";
  const variants = (p.variants || []).map(v => {
    const opt = [v.option1, v.option2, v.option3];
    const color = opt.find((_, i) => /(color|colour|farbe|color)/.test(optName(i))) || null;
    const size = opt.find((_, i) => /(size|talla|talla|calibre|größe)/.test(optName(i))) || null;
    const compare = v.compare_at_price ? Number(v.compare_at_price) : null;
    return {
      sku: v.sku || null, gtin: v.barcode || null, color, size,
      images: v.image_id && byId[v.image_id] ? [byId[v.image_id], ...imgs.filter(x => x !== byId[v.image_id])] : imgs,
      offers: [{ price: compare, currency: "EUR", availability: v.available ? "online" : "out", purchase: Number(v.price) || null }]
    };
  });
  const purchase = variants.map(v => v.offers[0].purchase).filter(Boolean).sort((a, b) => a - b)[0] || null;
  return {
    title: p.title, brand: p.vendor || null, category: [p.product_type, (p.tags || []).join(" ")].join(" "),
    modelSku: null, gtin: null, colors: [...new Set(variants.map(v => v.color).filter(Boolean))], materials: [],
    sizes: [...new Set(variants.map(v => v.size).filter(Boolean))], images: imgs, variants,
    url: `${origin}/products/${p.handle}`, description: null, structured: true, warnings: [], purchase, leadDays: null,
    categoryOverride: "eyewear"
  };
}

/**
 * Магазин (Kith, The Row, Alo …): цена на сайте = цена бутика. Пересчёт в € по курсу и коэффициенту поставщика.
 * compare_at_price — старая цена при распродаже, для витрины не используется.
 */
export function shopifyRetailRaw(p, origin, src) {
  const imgs = uniqImages((p.images || []).map(i => i.src));
  const byId = Object.fromEntries((p.images || []).map(i => [i.id, i.src]));
  const optName = i => (p.options || [])[i]?.name?.toLowerCase() || "";
  const cur = p._eur ? "EUR" : (src.shopCurrency || "EUR");
  const variants = (p.variants || []).map(v => {
    const opt = [v.option1, v.option2, v.option3];
    const color = opt.find((_, i) => /(color|colour|farbe|couleur|colore)/.test(optName(i))) || null;
    let size = opt.find((_, i) => /(size|talla|größe|groesse|taille|taglia)/.test(optName(i))) || null;
    if (!size && (p.options || []).length === 1 && !/title/.test(optName(0)) && v.option1 && v.option1 !== "Default Title") size = v.option1;
    const price = toEur(v.price, cur, src.fx, src.factor);
    return {
      sku: v.sku || null, gtin: v.barcode || null, color, size,
      // у варианта храним только его фото: общий список фото — у товара (иначе задача загрузки раздувается в разы)
      images: v.image_id && byId[v.image_id] ? [byId[v.image_id]] : [],
      offers: [{ price, currency: "EUR", availability: v.available ? "online" : "out", purchase: null }]
    };
  });
  const tags = Array.isArray(p.tags) ? p.tags : String(p.tags || "").split(",");
  return {
    title: p.title, brand: src.brand || p.vendor || src.name || null, category: p.product_type || null, categoryHints: [p.title, tags.join(" ")],
    // Alo Yoga: пол — в артикуле (M… мужское, W… женское, U… унисекс); у Alo мужские вещи лежат и в женских подборках («…-womens»), теги путают
    gender: aloGender(variants[0]?.sku, src || {}) ||
           /(^|[^a-z])(kids?|children|boys|girls|kinder)([^a-z]|$)/i.test(tags.join(" ") + " " + p.product_type) ? "k" : /(^|[^a-z])(womens?|women's|damen|female)([^a-z]|$)/i.test(tags.join(" ") + " " + p.product_type) ? "w" : /(^|[^a-z])(mens?|men's|herren|male)([^a-z]|$)/i.test(tags.join(" ") + " " + p.product_type) ? "m" : null,
    modelSku: null, gtin: null, colors: [...new Set(variants.map(v => v.color).filter(Boolean))], materials: [],
    sizes: [...new Set(variants.map(v => v.size).filter(Boolean))], images: imgs, variants,
    url: `${origin}/products/${p.handle}`, description: null, structured: true, warnings: [], purchase: null, leadDays: null,
    region: src.region || null, priceSource: cur === "EUR" ? "магазин" : `магазин (${cur} → € по курсу)`
  };
}

export const ADAPTERS = { "brand-site": brandSite, "shopify": shopify };
