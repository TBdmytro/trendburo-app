/**
 * Приведение данных источника к единой структуре: модель → варианты → предложения.
 * Ничего не выдумываем: чего нет в источнике, остаётся null и попадает в список неполноты.
 */
import { createHash } from "node:crypto";

export const CATEGORIES = {
  bags: "Сумки", shoes: "Обувь", clothing: "Одежда", eyewear: "Очки", accessories: "Аксессуары",
  jewelry: "Украшения", watches: "Часы", fragrance: "Ароматы", home: "Для дома", other: "Другое"
};

const CAT_RULES = [
  ["eyewear", /(sunglass|sonnenbrill|eyewear|brille|lunettes|occhiali|optical)/i],
  ["bags", /(\bbags?\b|tasche|handtasch|\btotes?\b|clutch|backpack|rucksack|shopper|pochette|\bsac\b|borse|luggage|gep[aä]ck|reisegep|crossbody|duffle|belt bag|fanny pack)/i],
  ["shoes", /(shoe|schuh|sneaker|loafer|slipper|\bpumps?\b|sandal|\bboots?\b|stiefel|\bmules?\b|ballerin|espadrill|chaussure|scarpe|runner|l[aä]ufer\b|trainer|\bslides?\b|\bclogs?\b|footwear)/i],
  ["jewelry", /(jewel|schmuck|\brings?\b|necklace|kette\b|ketten\b|bracelet|armband|earring|ohrring|bijou|gioiell)/i],
  ["watches", /(\bwatch(es)?\b|\buhr\b|uhren|montre|orolog)/i],
  ["fragrance", /(fragrance|parfum|perfume|\bduft\b|eau de)/i],
  ["clothing", /(ready-to-wear|pr[eê]t|kleidung|apparel|clothing|dress|kleid|jacket|jacke|coat|mantel|shirt|hemd|t-shirt|pullover|knit|strick|trouser|\bhose\b|jeans|skirt|\brock\b|blazer|hood(ie|y)?|sweat|legging|\bbras?\b|bralette|\btanks?\b|\btops?\b|\btees?\b|shorts?\b|jogger|\bpants?\b|onesie|bodysuit|jumpsuit|unitard|catsuit|romper|puffer|\bvests?\b|cardigan|\bcrew\b|sweater|\bpolo\b|track|jumper|biker|capri|flare|skort|corset|\bzip\b|quarter-zip|1\/4 zip|outerwear|swim|bikini|lingerie|underwear)/i],
  // книги, коврики, бутылки, свечи — не одежда и не аксессуары (у Alo они в типе «Accessories:…»)
  ["other", /(\bbooks?\b|candles?|yoga mats?|\bmats?\b|water bottles?|\bbottles?\b|diffuser|incense|blankets?|gift ?cards?|\bblocks?\b|\bstraps?\b|bolster)/i],
  ["accessories", /(accessor|accessoir|(?<!c)h[uü]te\b|kappe|baseballcap|wallet|geldb[oö]rse|\bbelts?\b|g[uü]rtel|scarf|schal|\btuch\b|cardholder|kartenetui|keychain|schl[uü]ssel|small leather|kleinlederwaren|\bhats?\b|m[uü]tze|\bcaps?\b|beanie|glove|handschuh|\btie\b|krawatte|socks?\b|headband|scrunchie|hair|bottle|\bmat\b)/i]
];

// обувные слова, похожие на одежду: «Low-Top/High-Top» — не топ, «Slip-on» — не комбинация (бельё)
const shoeWords = t => String(t || "").replace(/\b(low|high|mid)[- ]?tops?\b/gi, "sneaker").replace(/\bslip[- ]?ons?\b/gi, "sneaker");
export function detectCategory(...hints) {
  hints = hints.map(h => h && typeof h === "string" ? shoeWords(h) : h);
  // подсказки по порядку важности: сначала тип товара, потом адрес и название
  for (const h of hints.filter(Boolean)) { if (/\bwatch(es)?\b|\b(arm|damen|herren)?uhr(en)?\b|\bmontres?\b|orolog/i.test(String(h)) && !/apple watch|watch ?(strap|band)|uhrenarmband/i.test(String(h))) return "watches"; /* «Tank Américaine watch» — часы Cartier, не майка (tank top) */ if (headCategory(h) === "clothing") return "clothing"; for (const [cat, re] of CAT_RULES) if (re.test(String(h))) return cat; }
  return null;
}
export function detectGender(...hints) {
  const t = hints.filter(Boolean).join(" ").toLowerCase();
  const w = /(women|damen|femme|donna|\/w\/|woman)/.test(t), m = /(\bmen\b|herren|homme|uomo|\/m\/|\bman\b|\/men)/.test(t);
  if (w && !m) return "w"; if (m && !w) return "m"; if (w && m) return "u"; return null;
}

/** Короткое название 2–5 слов на основе реального названия: убираем бренд и хвост с цветом/материалом. */
export function shortTitle(title, brand) {
  if (!title) return null;
  let t = String(title);
  if (brand) t = t.replace(new RegExp(brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), "");
  t = t.split(/\s[-–|]\s|,/)[0].replace(/\s+/g, " ").trim();
  const words = t.split(" ").filter(Boolean);
  if (!words.length) return String(title).trim();
  return words.slice(0, 5).join(" ");
}

export const hash = s => createHash("sha1").update(String(s)).digest("hex").slice(0, 16);
const slug = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * @param raw   результат parseProductPage / строки CSV
 * @param src   описание источника {id, kind, brand, region, currency, imageRights}
 */
// Один бренд — одно название: магазины пишут «Sporty-&-Rich», «BOTTEGA VENETA», «Yves Saint Laurent» — приводим к одному виду,
// иначе на сайте и в админке появляются две плитки одного бренда.
// Подразделы внутри категории — как на сайтах брендов (кроссовки, ботинки…; тоуты, клатчи…). Порядок важен: сверху — более точные.
export const SUBVER = 6; // поменяли правила подразделов — у уже загруженных товаров подразделы пересчитаются (кроме выставленных вручную)
// ключи — латиницей (под будущие языки сайта), названия — по-русски
export const SUBCATS = {
  shoes: [["sneakers", "Кроссовки", /\b(sneakers?|trainers?|runners?|baskets)\b/i], ["boots", "Ботинки и сапоги", /\b(boots?|booties|ankle ?boots?|chelsea|combat)\b/i],
    ["pumps", "Туфли и слингбэки", /\b(pumps?|slingbacks?|stilettos?|escarpins?|court shoes?)\b/i], ["slides", "Мюли и шлёпанцы", /\b(slides?|mules?|slippers?|clogs?|flip[- ]?flops?)\b/i],
    ["sandals", "Сандалии", /\b(sandals?|thongs?)\b/i], ["loafers", "Лоферы и дерби", /\b(loafers?|moccasins?|derb(y|ies)|oxfords?|brogues?|lace[- ]?ups?)\b/i],
    ["flats", "Балетки", /\b(ballerinas?|ballet flats?|flats|mary ?janes?)\b/i], ["espadrilles", "Эспадрильи", /\bespadrilles?\b/i]],
  bags: [["backpacks", "Рюкзаки", /\bbackpacks?\b/i], ["belt-bags", "Поясные", /\b(belt ?bags?|bum ?bags?|fanny|waist ?bags?)\b/i], ["clutches", "Клатчи и вечерние", /\b(pouch(es)?|clutch(es)?|minaudi[eè]res?|evening bags?)\b/i],
    ["mini", "Мини-сумки", /\b(mini|nano|micro)\b/i], ["crossbody", "Кросс-боди", /\b(cross[- ]?body|camera bags?|messenger)\b/i], ["totes", "Тоуты и шопперы", /\b(totes?|shoppers?|shopping|cabas)\b/i],
    ["top-handle", "С ручками", /\b(top[- ]?handle|bowling|doctor|handbags?)\b/i], ["hobo", "Хобо и мешки", /\b(hobos?|buckets?)\b/i], ["shoulder", "Через плечо", /\b(shoulder|baguette)\b/i],
    ["travel", "Дорожные", /\b(duffle|duffel|weekender|travel|suitcases?|luggage|keepall|horizon|p[eé]gase|sirius|trolley|trunk|golf ?bag)\b/i]],
  clothing: [["swim", "Купальники", /\b(swim(wear|suits?)?|bikinis?|bathing suits?)\b/i], ["sport", "Спорт и йога", /\b(leggings?|sports? bras?|bike shorts|yoga|activewear|joggers?|track ?pants|sweatpants)\b/i],
    ["dresses", "Платья", /\b(dress(es)?|gowns?)\b/i], ["lingerie", "Боди и бельё", /\b(bodysuits?|lingerie|bras?|bralettes?|briefs|knickers|corsets?|bustiers?|slips?)\b/i],
    ["coats", "Пальто и тренчи", /\b(coats?|trench(es)?|parkas?|puffers?|down jackets?|capes?|overcoats?|peacoats?)\b/i],
    ["blazers", "Пиджаки", /\b(blazers?|tuxedo|smoking|single[- ]breasted|double[- ]breasted|saharienne|tailored jackets?)\b/i],
    ["jackets", "Куртки", /\b(jackets?|bombers?|blousons?|bikers?|gilets?|vests?|windbreakers?)\b/i], ["hoodies", "Толстовки и худи", /\b(hoodies?|sweatshirts?|zip[- ]?ups?)\b/i],
    ["tops", "Футболки и топы", /\b(t-?shirts?|tees?|tops?|tanks?|camis?|camisoles?|polos?)\b/i], ["shirts", "Рубашки и блузки", /\b(shirts?|blouses?|overshirts?)\b/i],
    ["knit", "Трикотаж", /\b(knit(wear)?|sweaters?|jumpers?|cardigans?|pullovers?|turtlenecks?)\b/i], ["jeans", "Джинсы", /\b(jeans|denim pants|denim trousers)\b/i],
    ["pants", "Брюки", /\b(pants|trousers|chinos|cargos?|culottes)\b/i], ["skirts", "Юбки", /\bskirts?\b/i], ["shorts", "Шорты", /\bshorts\b/i], ["suits", "Костюмы", /\b(suits?|tracksuits?|sets?|co-?ords?)\b/i]],
  accessories: [["belts", "Ремни", /\bbelts?\b/i], ["scarves", "Платки и шарфы", /\b(scarf|scarves|shawls?|stoles?|bandanas?)\b/i], ["cases", "Чехлы", /\b(phone ?cases?|iphone|airpods|headphone ?cases?|tech ?cases?)\b/i], ["wallets", "Кошельки и картхолдеры", /\b(wallets?|card ?holders?|card ?cases?|purses?|pouch(es)?|key ?(rings?|holders?))\b/i],
    ["hats", "Головные уборы", /\b(hats?|caps?|beanies?|bucket hats?|berets?)\b/i], ["gloves", "Перчатки", /\bgloves?\b/i], ["sunglasses", "Очки", /\b(sunglasses|eyewear|glasses)\b/i], ["socks", "Носки", /\bsocks?\b/i]],
  jewelry: [["rings", "Кольца", /\b(rings?|ringe?|bagues?|anell[oi])\b/i], ["earrings", "Серьги", /(earrings?|ear ?studs?|ohrring|ohrstecker|ohrclips?|boucles d|puces d|orecchin)/i],
    ["bracelets", "Браслеты", /(bracelets?|armband|armreif|bangles?)/i], ["necklaces", "Колье и подвески", /(necklaces?|halskette|collier|anhänger|pendants?|sautoir|kette\b)/i],
    ["brooches", "Броши и клипсы", /(brooch|brosche|clip\b|clips\b)/i]],
  // посуда и дом (Hermès Art de la table, 05.12.2026)
  home: [["cups", "Чашки и кружки", /\b(cups?|mugs?|tumblers?|beakers?)\b/i], ["teapots", "Чайники и кофейники", /\b(teapots?|coffee ?pots?|sugar (bowls?|pots?)|creamers?|milk jugs?|pitchers?|jugs?)\b/i],
    ["plates", "Тарелки", /\b(plates?|dishes|saucers?)\b/i], ["bowls", "Пиалы и салатники", /\b(bowls?|ramekins?|cups? for soy)\b/i],
    ["trays", "Блюда и подносы", /\b(trays?|platters?|cake stands?|tart dish|serving)\b/i], ["glass", "Бокалы и стаканы", /\b(glass(es)?|flutes?|carafes?|decanters?|tumbler)\b/i],
    ["cutlery", "Столовые приборы", /\b(spoons?|forks?|knives?|cutlery|chopsticks?|ladles?)\b/i], ["decor", "Вазы, шкатулки, текстиль", /\b(vases?|boxes?|placemats?|napkins?|table ?mats?|candles?)\b/i]]
};
// Те же подразделы по-немецки, по-французски и по-итальянски (Dior, LV и др. отдают названия на языке сайта).
// Немецкие слова часто составные — «Minirock», «Schlaghose», «Midikleid», «Kapuzencape», поэтому ищем окончание слова.
const W = "(?![a-zäöüß])"; // конец слова с учётом умлаутов
export const SUBCATS_INTL = {
  clothing: {
    swim: new RegExp(`(bikini\\S*|badeanzug|badehose|badeshorts|maillot de bain|costume da bagno)`, "i"),
    dresses: new RegExp(`(kleid(er)?${W}|\\brobes?${W}|\\babit[oi]${W})`, "i"),
    lingerie: new RegExp(`(\\bbody${W}|unterw[aä]sche|\\bbh${W}|korsett|bustier)`, "i"),
    coats: new RegExp(`(coat${W}|trench\\w*|mantel${W}|m[aä]ntel${W}|cape${W}|poncho${W}|parka${W}|anorak${W}|\\bmanteau${W}|\\bcappott[oi]${W})`, "i"),
    blazers: new RegExp(`(sakko${W}|blazer${W}|frack${W}|\\bsmoking${W})`, "i"),
    jackets: new RegExp(`((?<!strick)jacke${W}|blouson${W}|weste${W}|\\bveste${W}|\\bgiacc[ah]${W}|\\bgilet${W})`, "i"),
    hoodies: new RegExp(`(kapuzenpullover|sweatshirt|kapuzenjacke)`, "i"),
    tops: new RegExp(`(oberteil${W}|poloshirt|t-?shirt|tanktop|top${W}|\\bpolo${W}|tr[aä]gertop)`, "i"),
    shirts: new RegExp(`(bluse${W}|hemd${W}|\\bchemise${W}|\\bcamici[ae]${W}|\\bblouse${W})`, "i"),
    knit: new RegExp(`(twin-?set${W}|pullover${W}|pullunder${W}|strick\\S*|cardigan${W}|\\bpull${W}|\\bmagli[ae]${W}|rollkragen)`, "i"),
    jeans: new RegExp(`(jeans${W})`, "i"),
    pants: new RegExp(`(hose${W}|\\bpantalons?${W}|\\bpantaloni${W}|chino${W})`, "i"),
    skirts: new RegExp(`(rock${W}|skort${W}|\\bjupe${W}|\\bgonna${W})`, "i"),
    shorts: new RegExp(`(shorts${W}|bermuda${W})`, "i"),
    suits: new RegExp(`(anzug${W}|kost[uü]m${W}|\\btailleur${W}|\\bensemble${W})`, "i")
  },
  accessories: {
    belts: /(g[uü]rtel|\bceinture|\bcintur)/i, scarves: /(schal|\btuch\b|t[uü]cher|stola|\bfoulard|\b[eé]charpe|\bsciarp)/i,
    wallets: /(portemonnaie|geldb[oö]rse|kartenetui|brieftasche|dokumentenmappe|mappe\b|schl[uü]sselanh[aä]nger|\bportefeuille|\bportafogli)/i, cases: /(h[uü]lle|smartphone|iphone|kopfh[oö]rer|airpods|\bcoque|\bcover\b)/i,
    hats: /(\bhut\b|(?<!c)h[uü]te\b|m[uü]tze|kappe|\bchapeau|\bcappell|\bbonnet)/i, gloves: /(handschuh|\bgants?\b|\bguanti)/i
  },
  shoes: {
    sneakers: /(sneaker|turnschuh|\bbaskets?\b)/i, boots: /(stiefel|\bbottes?\b|bottine|\bstival)/i, pumps: /(pumps|slingback|\bescarpin|\bdécolleté)/i,
    slides: /(pantolette|\bmules?\b|slipper|pantofol)/i, sandals: /(sandal|\bsandales?\b)/i, loafers: /(mokassin|loafer|derby|schn[uü]rschuh|\bmocassin)/i, flats: /(ballerina)/i
  },
  bags: {
    backpacks: /(rucksack|\bsac [àa] dos|\bzaino)/i, clutches: /(clutch|abendtasche|\bpochette)/i, crossbody: /(umh[aä]ngetasche|crossbody)/i,
    totes: /(shopper|\btote\b|einkaufstasche|\bcabas)/i, shoulder: /(schultertasche|\bsac port[ée] [ée]paule)/i, travel: /(reisetasche|weekender|koffer\b|golftasche)/i
  }
};
/** Подраздел по тексту: тексты проверяются по очереди (обычно: название, потом раздел сайта, потом описание). */
export function detectSubcategory(cat, ...texts) {
  texts = texts.flat().map(t => typeof t === "string" ? shoeWords(t) : t);
  const list = SUBCATS[cat]; if (!list) return null;
  const intl = SUBCATS_INTL[cat] || {};
  for (const t of texts.flat().map(x => String(x || "")).filter(Boolean)) for (const [k, , re] of list) if (re.test(t) || (intl[k] && intl[k].test(t))) return k;
  return null;
}

/**
 * Категория по главному слову названия — надёжнее раздела сайта и описания: «Ausgestellter Rock» — одежда,
 * даже если в описании есть «Anhänger» или «Kette» (из-за этого юбки попадали в «Украшения»).
 * Главное слово — до «mit / with / im / avec / con…». Возвращает "clothing" или null (решают остальные правила).
 */
// «and/und/et» не режем: «DIOR AND ED RUSCHA Hemd» — главное слово в конце
const HEAD_SPLIT = /\s+(?:in|with|featuring|from|for|mit|im|aus|f[uü]r|zum|zur|von|avec|en|con)\s+/;
const HEAD_CLOTH = new RegExp(`(\\b(dress(es)?|gowns?|coats?|trench(es)?|parkas?|capes?|jackets?|blazers?|bombers?|blousons?|vests?|gilets?|pants|trousers|jeans|shorts|bermudas?|skirts?|knit(wear)?|sweaters?|jumpers?|cardigans?|pullovers?|hoodies?|sweatshirts?|shirts?|t-shirts?|tees?|tops?|tanks?|camis?|camisoles?|polos?|blouses?|bodysuits?|leggings?|joggers?|tracksuits?|suits?|jumpsuits?|overalls?|swimsuits?|bikinis?|kimonos?|ponchos?)\\b|kleid(er)?${W}|rock${W}|hose${W}|bluse${W}|hemd${W}|jacke${W}|m[aä]ntel${W}|cape${W}|poncho${W}|weste${W}|pullover${W}|strick\\S*|oberteil${W}|shirt${W}|sakko${W}|anzug${W}|bikini\\S*|badeanzug|coat${W}|trench\\w*|twin-?set${W}|skort${W}|pullunder${W}|tanktop${W}|top${W}|shorts${W}|\\bbh${W}|chino${W}|smoking${W}|frack${W}|\\bjupe${W}|\\bpantalons?${W}|\\bchemise${W}|\\bveste${W}|\\bmanteau${W}|\\bgonna${W}|\\bpantaloni${W}|\\bcamicia${W}|\\bgiacca${W}|\\babito${W})`, "i");
const HEAD_OTHER = /\b(rings?|earrings?|necklaces?|bracelets?|brooch(es)?|cuffs?|belts?|scarf|scarves|hats?|caps?|gloves?|wallets?|card ?(holder|case)s?|bags?|books?|candles?|sunglasses|keychains?|key ?rings?|socks?|ringe?|ketten?|halsketten?|ohrringe?|ohrstecker|armb[aä]nder|armband|brosche|anh[aä]nger|g[uü]rtel|tasche|taschen|schal|m[uü]tze|hut|handschuhe?|portemonnaie|kartenetui|brille|sonnenbrille|schuhe?|sneakers?|runners?|trainers?|pumps?|ballerinas?|slingbacks?|mules?|slides?|boots?|sandal\w*|espadrilles?|l[aä]ufer|loafers?|mokassins?|slippers?|stiefel|stiefeletten?|sandalen|pumps|bague|collier|boucles?|sac|anello|collana|borsa)\b/i;
/**
 * Категория по «предмету» в названии — последнему существительному до «mit/with/aus…» (немецкие составные слова — по концу слова):
 * «LV Dimension Denim Wendegürtel» — ремень (а не одежда из-за «Denim»), «Fischerhut» — шляпа, «Strickmütze» — шапка,
 * «Horizon 55 Koffer» — дорожная сумка, «Kofferhülle», «Reisepasshülle», «Dopp Kit», «Uhrenetui» — аксессуары.
 * null — предмет не узнан (решают другие правила).
 */
const OBJ_RULES = [
  ["clothing", /(crewneck|turtleneck|rollkragenpullover|kleid|rock|hose|bluse|hemd|jacke|mantel|m[aä]ntel|weste|pullover|cardigan|sakko|anzug|oberteil|shirt|polo|hoodie|sweatshirt|sweater|jacket|coat|parka|blouson|bomber|vest|gilet|pants|trousers|jeans|shorts|skirt|dress|top|tee|overshirt|overall|jumpsuit|blazer|trench|blouse|blouses|tunic|tunika|anorak|windbreaker|windjacke|poncho|cape|puffer|daunenjacke)$/],
  ["shoes", /(schuh|schuhe|sneaker|sneakers|trainer|trainers|runner|runners|loafer|loafers|derby|derbys|boot|boots|stiefel|stiefelette|mokassin|mokassins|moccasin|pantolette|sandale|sandalen|sandal|sandals|slide|slides|mule|mules|pump|pumps|espadrille|espadrilles|ballerina|ballerinas|slipper|slippers)$/],
  ["bags", /(tasche|taschen|bag|bags|koffer|suitcase|trolley|trunk|keepall|duffle|duffel|weekender|backpack|rucksack|tote|shopper|cabas|clutch|messenger|briefcase|aktentasche|handle|pouch)$/],
  ["accessories", /(keychain|keyring|schl[uü]sselanh[aä]nger|g[uü]rtel|belt|belts|hut|(?<!c)h[uü]te|hat|hats|m[uü]tze|m[uü]tzen|kappe|cap|caps|beanie|bandana|stola|schal|scarf|tuch|t[uü]cher|socken|socks|handschuh|handschuhe|gloves|kosmetiktasche|kulturtasche|toilettentasche|h[uü]lle|cover|etui|case|kit|toilette|trousse|kleiderb[uü]gel|portemonnaie|wallet|kartenetui|brieftasche|dokumentenmappe|mappe|krawatte|tie|fliege|schl[uü]sselanh[aä]nger|taschenanh[aä]nger|keyring|keychain|necessaire|n[eé]cessaire|flasche|bottle|thermosflasche)$/]
];
const LUGGAGE_LINE = /\b(horizon|p[eé]gase|sirius|keepall)\b/i;
export function objCategory(title) {
  const head = String(title || "").toLowerCase().split(HEAD_SPLIT)[0].replace(/[-–—]\s.*$/, "");
  if (/wallet\s+on\s+(a\s+)?chain|\bwoc\b/i.test(head)) return "bags"; // Wallet on Chain — носят как сумку
  if (/\bcharms?\s*$/i.test(head) && !/summer\s+charms/i.test(head)) return "accessories"; // «Sneaker Charms», «Bag Charm» — брелок; а «Summer Charms Walk» (Loro Piana) — обувь
  const words = head.split(/[^a-zäöüßéèàç]+/i).filter(w => w.length >= 3).reverse();
  // в каждом слове — самое длинное совпадение конца слова («Handschuhe»: перчатки, а не «Schuhe»; «Briefcase»: портфель, а не «case»)
  for (const w of words) { let best = null, bl = 0; for (const [c, re] of OBJ_RULES) { const m = w.match(re); if (m && m[1].length > bl) { bl = m[1].length; best = c; } } if (best) return best; }
  return LUGGAGE_LINE.test(head) ? "bags" : null;
}
export function headCategory(title) {
  const head = shoeWords(title).toLowerCase().split(HEAD_SPLIT)[0];
  if (!head || HEAD_OTHER.test(head)) return null;
  return HEAD_CLOTH.test(head) ? "clothing" : null;
}
export const brandKey = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
const BRAND_ALIAS = { aloyogaset: "Alo Yoga", sportyrich: "Sporty & Rich", ysl: "Saint Laurent", yvessaintlaurent: "Saint Laurent", saintlaurentparis: "Saint Laurent", aminamuaddifrance: "Amina Muaddi", aminamuaddiofficial: "Amina Muaddi" };
export function canonBrand(name) {
  let s = String(name ?? "").replace(/\s+/g, " ").trim(); if (!s) return name ?? null;
  const a = BRAND_ALIAS[brandKey(s)]; if (a) return a;
  s = s.replace(/\s*-\s*&\s*-\s*/g, " & ").replace(/\s+&\s+/g, " & ");
  // ВСЁ ЗАГЛАВНЫМИ → Как Обычно (короткие и с цифрами/точками — как есть: JW, MM6, C.P.)
  if (/\p{Lu}{3}/u.test(s) && s === s.toUpperCase()) s = s.split(" ").map(w => w.length <= 2 || /[\d.]/.test(w) ? w : w.toLowerCase().replace(/(^|[-])(\p{L})/gu, (m, p1, c) => p1 + c.toUpperCase())).join(" ");
  return s;
}
export function normalize(raw, src, { now = new Date().toISOString(), urlHints = "" } = {}) {
  const brand = canonBrand(src.brand || raw.brand || null);
  const issues = [];
  const cat = raw.categoryOverride || detectCategory(raw.category, urlHints, raw.title, ...(raw.categoryHints || [])) || null;
  if (!cat) issues.push({ level: "warn", code: "no-category", text: "Категорию не удалось определить" });
  // пол: из файла/источника («women», «женское», «m» …) или по подсказкам в категории, адресе и названии
  const gRaw = String(raw.gender || "").toLowerCase().trim();
  const gender = ({ w: "w", m: "m", u: "u", f: "w", k: "k" })[gRaw] || (/(^|\b)(kids?|children|child|boys?|girls?|kinder|baby|детск|дет)/.test(gRaw) ? "k" : null) || (/(^|\b)(women|woman|female|damen|femme|жен)/.test(gRaw) ? "w" : /(^|\b)(men|man|male|herren|homme|муж)/.test(gRaw) ? "m" : /(unisex|унисекс)/.test(gRaw) ? "u" : null)
    || detectGender(raw.category, urlHints, raw.title);

  const variants = (raw.variants && raw.variants.length ? raw.variants : [{}]).map((v, i) => ({
    _key: hash((v.sku || "") + "|" + (v.color || "") + "|" + (v.size || "") + "|" + i),
    sku: v.sku || null, gtin: v.gtin || null, color: v.color || null, size: v.size || null, material: v.material || null,
    images: (v.images || []).slice(0, 12).map(url => ({ url, rights: src.imageRights || "source-link" }))
  }));

  // Предложение источника: цены по вариантам в валюте и регионе источника, без конвертации
  const perVariant = {};
  let boutique = null, currency = null, taxIncluded = null;
  (raw.variants || []).forEach((v, i) => {
    const o = (v.offers || [])[0];
    const key = variants[i]._key;
    perVariant[key] = { status: o ? o.availability : "unknown", price: o ? o.price : null };
    if (o && o.price && (boutique === null || o.price < boutique)) boutique = o.price;
    if (o && o.currency) currency = o.currency;
    if (o && o.taxIncluded !== undefined && o.taxIncluded !== null) taxIncluded = o.taxIncluded;
  });
  if (raw.price && !boutique) boutique = raw.price;
  if (raw.currency) currency = raw.currency;

  if (!boutique) issues.push({ level: "error", code: "no-price", text: "Нет цены в источнике" });
  if (!(raw.region || src.region)) issues.push({ level: "warn", code: "no-region", text: "Регион цены не указан" });
  if (currency && src.currency && currency !== src.currency) issues.push({ level: "error", code: "currency", text: `Валюта источника ${currency}, ожидалась ${src.currency} — конвертация не выполняется` });
  const onlineOrder = Object.values(perVariant).some(x => x.status === "online");

  const imgCount = new Set(variants.flatMap(v => v.images.map(i => i.url))).size || (raw.images || []).length;
  if (!imgCount) issues.push({ level: "error", code: "no-photo", text: "Нет фотографий" });
  else if (imgCount < 3) issues.push({ level: "warn", code: "few-photos", text: `Фото: ${imgCount} из рекомендуемых 3` });
  if (!raw.modelSku && !variants.some(v => v.sku || v.gtin)) issues.push({ level: "warn", code: "no-ids", text: "Нет артикула и GTIN — дубли определить нельзя" });
  if (raw.structured === false) issues.push({ level: "warn", code: "meta-only", text: "Только мета-теги, без структурированных данных" });

  const key = raw.modelSku ? slug(brand) + "." + slug(raw.modelSku) : "u." + hash(raw.url || raw.title);
  const model = {
    _id: "product." + key,
    brand, sourceTitle: raw.title || null, title: shortTitle(raw.title, brand),
    category: cat, subcategory: raw.subcategory || detectSubcategory(cat, raw.category, raw.title, ...(raw.categoryHints || []), urlHints) || null, gender,
    modelSku: raw.modelSku || null, gtin: raw.gtin || null,
    colors: raw.colors || [], materials: raw.materials || [], sizes: raw.sizes || [], sizeSystem: raw.sizeSystem || null,
    images: (raw.images || []).slice(0, 16).map(url => ({ url, rights: src.imageRights || "source-link" })),
    sourceUrl: raw.url || null, description: raw.description || null
  };
  const offer = {
    _key: hash(src.id + "|" + (raw.url || key)),
    sourceId: src.id, sourceKind: src.kind, region: raw.region || src.region || null, currency: currency || null,
    boutique, priceSource: src.kind === "official" ? "официальный сайт" : src.kind === "eyewear-supplier" ? "поставщик" : (raw.priceSource || "файл"),
    taxIncluded, purchase: raw.purchase ?? null, availability: perVariant, onlineOrder,
    supplierLeadDays: raw.leadDays ?? null, checkedAt: now, errors: [], url: raw.url || null,
    completeness: Math.max(0, 1 - issues.filter(i => i.level === "error").length * 0.34 - issues.filter(i => i.level === "warn").length * 0.1)
  };
  return { model, variants, offer, issues, warnings: raw.warnings || [] };
}

/** Раздел сумок на сайте бренда (LV «Alle Handtaschen»): в нём лежат и ремни для сумок, и косметички.
 *  Ремень — «аксессуары · ремни для сумок», косметичка — «аксессуары · косметички», всё остальное — сумки
 *  (описание вида «на цепочке» / «Kette» не делает сумку украшением). null — раздел не сумочный. */
export function bagSectionCategory(title, section) {
  const sec = String(section || "").toLowerCase();
  if (!/handtaschen|\/taschen|\/bags|handbags|\/sacs|\/borse/.test(sec)) return null;
  const t = String(title || "").toLowerCase();
  if (/(schulterriemen|taschenriemen|riemen\b|\bstraps?\b|bandouli[eè]re)/.test(t) && !/(\bmit\b|\bwith\b|\bspeedy\b|\bno[eé]\b|\balma\b|\bbags?\b|tasche|\btote\b|pouch|clutch|wallet|pochette|\bbook\b|\bsac\b|borsa)/.test(t)) return { category: "accessories", subcategory: "straps" };
  if (/(kosmetik|cosmetic|toilet|trousse|\bnice\b|beauty case)/.test(t) && !/chain|kette|trunk/.test(t)) return { category: "accessories", subcategory: "cosmetic" };
  // в названии явно другой предмет (кроссовки, шапка из подборки-подарков в том же разделе) — не трогаем
  const own = objCategory(title) || headCategory(title) || detectCategory(title);
  if (own && own !== "bags" && !["jewelry", "clothing", "fragrance", "other"].includes(own)) return null;
  return { category: "bags", subcategory: null };
}

/** Louis Vuitton: модели сумок, которые сайт бренда кладёт в «Kleinlederwaren»/«Accessoires», и косметички в «Beauty».
 *  Возвращает {category, subcategory} или null (не уверены — не трогаем). */
const LV_BAG = /\b(speedy|no[eé]|neverfull|alma|bo[iî]te chapeau|cannes|keepall|keepit|onthego|petit sac plat|multi pochette|pochette m[eé]tis|mylockme|loop|diane|carryall|nano|wallet on chain|on chain|bumbag|sling|sac|tasche|bag|hobo|tote|crossbody|umh[aä]nge)\b/i;
const LV_COSM = /\b(nice\b(?! vanity)|kosmetik|cosmetic|toilet|toiletry|poche toilette|beauty)/i;
const LV_NOT_BAG = /(kartenetui|card ?holder|\b(card|karten|wallet(?! on chain)|geldb[oö]rse|portemonnaie|portefeuille|key|schl[uü]ssel|etui|organi[sz]er|passport|reisepass|cover|h[uü]lle|strap|riemen|charm|anh[aä]nger|belt|g[uü]rtel|bracelet|armband|ring|necklace|kette|earring|ohrring|scarf|schal|tuch|bandeau|hat|m[uü]tze|cap|glove|handschuh|sunglass|brille|perfume|parfum|case)\b)/i;
export function lvCategory(title, current) {
  const t = String(title || "");
  if (LV_COSM.test(t)) return { category: "accessories", subcategory: "cosmetic" };
  if (/\b(belt|g[uü]rtel)\b/i.test(t) && !/\b(bag|tasche)\b/i.test(t)) return { category: "accessories", subcategory: "belts" };
  if (/\betui bijoux|jewel(le)?ry case|schmuck(etui|box)/i.test(t)) return { category: "accessories", subcategory: null };
  if (LV_BAG.test(t) && !LV_NOT_BAG.test(t)) return { category: "bags", subcategory: null };
  if (current === "jewelry" || current === "fragrance" || current === "clothing") { const o = objCategory(t); if (o && o !== current) return { category: o, subcategory: null }; }
  return null;
}
