/**
 * Tracking demo data. Real products come from the store's catalog (via /api/brand);
 * the sample arrays below are the fallback when a store's catalog can't be read.
 */
import type { Product } from "./site";
import { chooseUpsell, rankAddOns } from "./upsell";

/** Estimated delivery = a couple of days out from now, formatted for the EDD card. */
export function estimatedDelivery(now: Date = new Date()) {
  const d = new Date(now);
  d.setDate(d.getDate() + 2);
  return {
    weekday: d.toLocaleDateString("en-US", { weekday: "short" }), // "Sat"
    month: d.toLocaleDateString("en-US", { month: "long" }), // "July"
    day: d.getDate(), // 25
  };
}

/** Current local time at the shipment's location, e.g. "Today at 9:00 pm". */
export function localTimeLabel(timezone: string | null, now: Date = new Date()) {
  try {
    const t = now.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: timezone || undefined,
    });
    return `Today at ${t.toLowerCase()}`;
  } catch {
    return "Today";
  }
}

export const orderMock = {
  status: "On The Way",
  statusBadge: "Running Timely",
  latestUpdateTimeLabel: "Today, 8 PM",
};

// ---- Shipment journey ----
export type JourneyState = "done" | "active" | "upcoming";
export type ScanDetail = { location: string; time: string; remarks: string };
export type JourneyStep = {
  label: string;
  place: string; // "City · Day Date, Time" — {city} is replaced with the live city
  state: JourneyState;
  details?: ScanDetail[]; // scan history shown under the active step
};

const fmtDate = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "long" });
const fmtTime = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });

/** Build the shipment timeline with dates relative to today (order is "in transit" now). */
export function buildJourneySteps(city: string, now: Date = new Date()): JourneyStep[] {
  const at = (offsetDays: number, h: number, m = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() + offsetDays);
    d.setHours(h, m, 0, 0);
    return d;
  };
  const placed = at(-2, 16);
  const dispatched = at(-1, 17);
  const transit = at(0, 20);
  const transit2 = at(0, 16);
  const ofd = at(1, 9);
  const delivered = at(2, 18);
  return [
    { label: "Order Placed", place: `Fulfillment Center · ${fmtDate(placed)}, ${fmtTime(placed)}`, state: "done" },
    { label: "Dispatched", place: `Fulfillment Center · ${fmtDate(dispatched)}, ${fmtTime(dispatched)}`, state: "done" },
    {
      label: "In Transit",
      place: `${city} · ${fmtDate(transit)}, ${fmtTime(transit)}`,
      state: "active",
      details: [
        { location: city, time: `${fmtDate(transit)}, ${fmtTime(transit)}`, remarks: `Received at ${city} Hub` },
        { location: city, time: `${fmtDate(transit2)}, ${fmtTime(transit2)}`, remarks: `Received at ${city} Airport` },
      ],
    },
    { label: "Out For Delivery", place: `Expected ${fmtDate(ofd)}`, state: "upcoming" },
    { label: "Delivered", place: `Estimated ${fmtDate(delivered)}`, state: "upcoming" },
  ];
}

// ---- Order items (with Style / Care / Usage tips) ----
/** Unsplash CDN helper (loads client-side in the browser). */
const UIMG = (id: string) => `https://images.unsplash.com/photo-${id}?w=800&q=80&auto=format&fit=crop`;

/** Full-bleed lifestyle hero photo — fallback when the store has no og:image/product image. */
export const heroImage = UIMG("1483985988355-763728e1935b");

/** Vertical promo image for the bottom of the right rail. */
export const promoImage = UIMG("1490481651871-ab68de25d43d");

export type ItemRec = { name: string; blurb: string; image: string };
export type OrderItem = {
  name: string;
  variant: string;
  qty: number;
  price: number;
  image: string;
  styleTip: string;
  careTip: string;
  usageTip: string;
  rec: ItemRec | null; // No upsell when there is no distinct paid product.
  guide?: ItemGuide; // Setup & maintenance steps, for brands that have them (lib/guides).
};
export type ItemGuide = { setup: string[]; maintain: string[] };

// ---- Sample catalog (stores whose products can't be read) ----
// Runs through the same engine as a real store: the two highest-priced products are
// the order, and each gets the cheapest add-on within the price rule (lib/upsell),
// so the sample can never show an upsell that costs more than the item.
const sample = (id: string, title: string, price: number, img: string, variant = ""): Product => ({
  id, title, variant, price, qty: 1, image: UIMG(img),
});
const SAMPLE_CATALOG: Product[] = [
  sample("s1", "Canvas High-Top Sneakers", 72, "1607522370275-f14206abe5d3", "Red · 9"),
  sample("s2", "Relaxed Fleece Hoodie", 68, "1556821840-3a63f95609a7", "Heather Grey · M"),
  sample("s3", "Straight-Leg Dark Jeans", 58, "1624378439575-d8705ad7ae80"),
  sample("s4", "Leather Bifold Wallet", 45, "1627123424574-724758594e93"),
  sample("s5", "Everyday Cotton Tee", 38, "1521572163474-6864f9cf17ab"),
  sample("s6", "Printed Mini Handbag", 34, "1591561954557-26941169b49e"),
  sample("s7", "Merino Wool Beanie", 26, "1576871337632-b9aef4c17ab9"),
  sample("s8", "Ribbed Crew Socks (3-pack)", 16, "1586350977771-b3b0abd50c82"),
];
// Fallback photo for products without one.
const SAMPLE_IMAGE = UIMG("1521572163474-6864f9cf17ab");
const SAMPLE_TIPS: TipsPick[] = [
  {
    forItem: "Canvas High-Top Sneakers",
    proTip: "Keep it clean and casual with cuffed denim and a crew tee.",
    careTip: "Spot-clean with a damp cloth and air-dry away from direct heat to protect the canvas.",
  },
  {
    forItem: "Relaxed Fleece Hoodie",
    proTip: "Layer it over a tee with joggers or chinos for an easy weekend look.",
    careTip: "Wash inside out on cold and lay flat to dry to keep the fleece soft.",
  },
];
// Blurbs for the add-ons the engine picks (matched by name, like an AI pick).
const SAMPLE_BLURBS: UpsellPick[] = [
  {
    forItem: "Canvas High-Top Sneakers",
    name: "Ribbed Crew Socks (3-pack)",
    blurb: "Cushioned, breathable crew socks that keep your new sneakers comfortable all day.",
  },
  {
    forItem: "Relaxed Fleece Hoodie",
    name: "Merino Wool Beanie",
    blurb: "A soft merino beanie to finish your hoodie look on colder days.",
  },
];

// ---- New arrivals ----
export type ArrivalProduct = { name: string; price: number; image: string };
/** New Arrivals shows at most this many products. */
const MAX_ARRIVALS = 8;

// Match fee/label entries, not merchandise such as "Shipping Box" or "Return Shipping Kit".
const SHIPPING_SERVICE_TITLE = /^(?:(?:return\s+)?shipping(?:\s+(?:fee|charge|cost|label))?|return\s+(?:postage|label))$/i;

// Gift cards and e-gift vouchers are not merchandise to order, pair or recommend.
const GIFT_CARD_TITLE = /\b(?:e-?)?gift\s*(?:card|certificate|voucher)s?\b/i;

/** Exclude free gifts, gift cards, invalid prices and shipping services from demo merchandise. */
export function getPaidProducts(products: Product[]): Product[] {
  return products.filter((p) =>
    Number.isFinite(p.price) && p.price > 0 &&
    !SHIPPING_SERVICE_TITLE.test(p.title.trim()) && !GIFT_CARD_TITLE.test(p.title)
  );
}

// name null = the AI found nothing in the store that goes with the item.
type UpsellPick = { forItem: string; name: string | null; blurb: string };
type TipsPick = { forItem: string; proTip: string; careTip: string };

/**
 * The products shown as the order. A hand-built order (brand.orderCount set) keeps
 * the catalog's order; otherwise the catalog is sorted by price, highest first, and
 * the top two are the ordered items (the add-ons then come from the cheap end).
 */
export function orderedProducts(products: Product[], count?: number): Product[] {
  const paid = getPaidProducts(products);
  if (count !== undefined) return paid.slice(0, count);
  return [...paid].sort((a, b) => b.price - a.price).slice(0, 2);
}

/** Products an upsell may come from: the catalog plus the store's accessories
 *  (brand.addOns), never a product that is already in the order. */
function upsellPool(products: Product[], addOns: Product[] = [], count?: number): Product[] {
  const orderedTitles = new Set(orderedProducts(products, count).map((p) => p.title));
  return [...getPaidProducts(products), ...getPaidProducts(addOns)].filter((c) => !orderedTitles.has(c.title));
}

/** For each ordered item, the add-ons that pass the price rule (cheapest first), for
 *  the AI to judge which one actually goes with the item. */
export function upsellCandidates(
  products: Product[],
  addOns: Product[] = [],
  count?: number
): { item: string; candidates: { title: string; price: number }[] }[] {
  const pool = upsellPool(products, addOns, count);
  return orderedProducts(products, count).map((p) => ({
    item: p.title,
    candidates: rankAddOns(p, pool)
      .sort((a, b) => a.price - b.price)
      .slice(0, 15)
      .map((c) => ({ title: c.title, price: c.price })),
  }));
}

/** Build demo orders and paid recommendations; only missing catalogs use samples. */
export function buildOrderItems(
  products: Product[],
  upsells?: UpsellPick[] | null,
  tips?: TipsPick[] | null,
  addOns: Product[] = [],
  count?: number,
  pairs?: Record<string, { name: string; blurb: string } | null>
): OrderItem[] {
  if (products.length === 0) {
    return buildOrderItems(SAMPLE_CATALOG, SAMPLE_BLURBS, SAMPLE_TIPS);
  }
  const ordered = orderedProducts(products, count);
  const pool = upsellPool(products, addOns, count);
  const used = new Set<string>();
  return ordered.map((p) => {
    // Upsell engine (lib/upsell): hand-picked pair, else the cheapest add-on that
    // passes the hard price rule.
    const choice = chooseUpsell(p, pool, used, {
      pair: pairs && p.title in pairs ? pairs[p.title] : undefined,
      // undefined until the AI answers; then its pick (or "none") for this item.
      aiPick: upsells ? upsells.find((u) => u.forItem === p.title) : undefined,
    });
    const rec = choice?.product;
    const blurb = choice?.blurb || "A perfect match to round out your order, hand-picked to pair with your pick.";
    if (rec) used.add(rec.title);

    // AI-written tips for this exact product; neutral fallbacks until they arrive.
    const tip = tips?.find((t) => t.forItem === p.title);

    return {
      name: p.title,
      variant: p.variant || "Standard",
      qty: p.qty || 1,
      price: p.price,
      image: p.image || SAMPLE_IMAGE,
      styleTip: tip?.proTip || "Make it part of your everyday routine to get the most out of it.",
      careTip: tip?.careTip || "Follow the care instructions that come with it to keep it in top shape.",
      usageTip: "",
      rec: rec ? {
        name: rec.title,
        blurb,
        image: rec.image || SAMPLE_IMAGE,
      } : null,
    };
  });
}

/** Build paid New Arrivals; don't substitute samples for an all-free catalog. */
export function buildNewArrivals(products: Product[], orderCount?: number): ArrivalProduct[] {
  if (products.length === 0) return buildNewArrivals(SAMPLE_CATALOG);
  const paid = getPaidProducts(products);
  // Never repeat products already in the order; show the cheapest, lowest price first.
  const orderedTitles = new Set(orderedProducts(products, orderCount).map((p) => p.title));
  const picks = paid.filter((p) => !orderedTitles.has(p.title));
  picks.sort((a, b) => a.price - b.price);
  return picks.slice(0, MAX_ARRIVALS).map((p) => ({ name: p.title, price: p.price, image: p.image || "" }));
}

// ---- Order details ----
export const orderDetails = {
  orderId: "8998372778923",
  trackingId: "7578302288971",
  carrier: "FedEx",
  orderType: "Prepaid",
  orderDate: "Tue, 1st July",
  orderValue: "$110",
};

// ---- Curated facts (static for now; a real AI source can drop in later) ----
const CITY_FACTS: Record<string, string> = {
  "New York":
    "New York City is home to over 800 languages spoken by its residents, making it one of the most linguistically diverse cities in the world.",
  "Austin": "Austin is the live-music capital of the world, with more venues per capita than any other US city.",
  "San Francisco": "San Francisco's cable cars are the only moving National Historic Landmark in the US.",
  "Chicago": "Chicago gave the world the first-ever skyscraper, built in 1885.",
  "Los Angeles": "Los Angeles is the only North American city to have hosted the Summer Olympics twice (soon to be three times).",
};

const CITY_FACTS_EXTRA: Record<string, string[]> = {
  "New York": [
    "Central Park is larger than the entire country of Monaco.",
    "The New York City subway has 472 stations, more than any other system in the world.",
  ],
};

export function cityFunFacts(city: string | null): string[] {
  const base = city && CITY_FACTS[city]
    ? CITY_FACTS[city]
    : `${city || "Your city"} has its own story, and your order is making its way right through it.`;
  const extra = (city && CITY_FACTS_EXTRA[city]) || [];
  return [base, ...extra];
}

export function brandDidYouKnows(brandName: string): string[] {
  return [
    `${brandName} has grown into a brand trusted by customers around the world, with thoughtfully designed products, shipped with care straight to your door.`,
    `Every ${brandName} order is packed and dispatched with sustainable materials wherever possible.`,
    `${brandName} stands behind every purchase with a hassle-free return & exchange promise.`,
  ];
}
