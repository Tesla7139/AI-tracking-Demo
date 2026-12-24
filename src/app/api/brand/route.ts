import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import { MAX_SHARE as ADDON_PRICE_SHARE } from "@/lib/upsell";

const execFileP = promisify(execFile);

export const runtime = "nodejs";
export const maxDuration = 60; // sequential Jina fallbacks (Cloudflare bypass) can take a while

type DemoProductOut = {
  id: string;
  title: string;
  variant: string;
  price: number;
  qty: number;
  image: string | null;
  variants: { title: string; price: number }[];
};

type Branding = {
  brandName: string | null;
  brandColor: string | null;
  logo: string | null;
  ogImage: string | null; // wide brand photo (for hero/promo)
  bannerImage: string | null; // best-guess wide lifestyle/banner image for the hero
  promoImage?: string | null; // curated photo for the promo card
  url: string | null; // the store's homepage (for CTA links)
  currency: string | null;
  country: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
  timezone: string | null;
  products: DemoProductOut[];
  addOns?: DemoProductOut[]; // cheap accessories, used only as upsell add-ons
  orderCount?: number; // how many products the demo order has (default 2)
  pairs?: UpsellPairs; // hand-picked upsell per ordered item
};

// Hand-picked upsell per ordered title: a product and the reason, or null for none.
type UpsellPairs = Record<string, { name: string; blurb: string } | null>;

// Curated accent colors for brands whose sites don't expose a usable theme-color.
const CURATED_COLORS: [RegExp, string][] = [
  [/newtonbaby/i, "#1fb189"],
  [/thirdlove/i, "#2c272d"],
  [/armani/i, "#111111"],
  [/pehr/i, "#597c7c"],
  [/adidas/i, "#000000"],
  [/bombas/i, "#111111"],
  // one8.com's markup yields #00ffff, unreadable as a button/text color; the brand is black.
  [/one8/i, "#111111"],
  // prioritybicycles.com declares an empty theme-color; the markup picker lands on
  // the yellow of a small repeated icon. The site itself is charcoal.
  [/prioritybicycles/i, "#1c1c1c"],
  // jaipur.watch: black theme on request (the scraped accent is a bright gold).
  [/(^|\.)jaipur\.watch$/i, "#111111"],
  // lids.com: black, as on its site (nothing scrapes past the bot wall).
  [/(^|\.)lids\./i, "#111111"],
  // Rylee + Cru's #baa899, darkened so white button text stays readable.
  [/ryleeandcru/i, "#8c7867"],
];

// Curated demo orders: the ordered products (by title, in order) and extra store
// products to mix in. Extras cover products past the first page of /products.json,
// and are listed among the new arrivals between the scraped products.
type CuratedOrder = {
  // A product title, or a product id with the title to show (for same-named variants).
  order: (string | { id: string; title: string })[];
  extras?: (CuratedProduct & { id: string })[];
  pairs?: UpsellPairs;
  // Extra store searches for add-ons the generic accessory queries miss.
  addOnSearch?: string[];
};
const JWC_CDN = "https://cdn.shopify.com/s/files/1/0565/0150/2134/files";
const CURATED_ORDERS: [RegExp, CuratedOrder][] = [
  [
    /(^|[.])lids[.]/i,
    {
      // Products come from the curated Lids catalog (already in this order); each
      // ordered item gets one of the two caps as its "Perfect Pair".
      order: [
        "Manchester City x C.P. Company Puma Fourth 2026/27 Authentic Jersey - Orange",
        "Virginia Cavaliers Nike Cavman Basketball Fleece Hoodie - Navy",
      ],
      pairs: {
        "Manchester City x C.P. Company Puma Fourth 2026/27 Authentic Jersey - Orange": {
          name: "New York Yankees New Era White Logo 59FIFTY Fitted Hat - Red",
          blurb: "A bold red 59FIFTY to round out your game-day fit, a classic cap to wear with your new kit.",
        },
        "Virginia Cavaliers Nike Cavman Basketball Fleece Hoodie - Navy": {
          name: "2027 Daytona 500 American Flag Eagle Adjustable Hat - White/Navy",
          blurb: "A white and navy cap that matches your navy hoodie for an easy, coordinated look.",
        },
      },
    },
  ],
  [
    /(^|[.])jaipur[.]watch$/i,
    {
      // The store titles both Ekam variants "Ekam"; each gets a bracelet in its case colour.
      order: [
        { id: "15470282440886", title: "Ekam – Gold" },
        { id: "15470307770550", title: "Ekam – Steel" },
      ],
      pairs: {
        "Ekam – Gold": {
          name: "20 MM ADJUSTABLE MESH BRACELET",
          blurb: "A gold mesh bracelet to match the Ekam's gold case, for a dressier swap from leather.",
        },
        "Ekam – Steel": {
          name: "20 MM ADJUSTABLE METALLIC STEEL BRACELET",
          blurb: "A steel mesh bracelet to match the Ekam's steel case, for an all-metal look.",
        },
      },
      addOnSearch: ["mesh bracelet"],
      extras: [
        { id: "15451036909750", title: "Konark Clock", price: 40000, image: `${JWC_CDN}/Konarkfront.png?v=1793702940` },
        { id: "8785054105782", title: "Dual Dial Table Clock", price: 12000, image: `${JWC_CDN}/1_75719f32-c886-4486-95b1-66f76808dad2.jpg?v=1776854645` },
        { id: "8742958923958", title: "Single Watch Roll", price: 5000, image: `${JWC_CDN}/f1.png?v=1770807704` },
        { id: "15451060437174", title: "Wardrobe Clock", price: 30000, image: `${JWC_CDN}/StorageClockFront.png?v=1793703760` },
        { id: "8742960758966", title: "Triple Watch Roll", price: 12000, image: `${JWC_CDN}/DSC_0076w.png?v=1770808311` },
        { id: "15451049853110", title: "Lord Shiva Clock", price: 45000, image: `${JWC_CDN}/ShivjiFrontnewedit.png?v=1793703348` },
      ],
    },
  ],
];

/** Apply a curated order: ordered products first, then scraped products and extras alternating. */
function applyCuratedOrder(products: DemoProductOut[], curated: CuratedOrder): DemoProductOut[] {
  const extras: DemoProductOut[] = (curated.extras ?? []).map((p) => ({
    id: p.id,
    title: p.title,
    variant: "",
    price: p.price,
    qty: 1,
    image: p.image ?? null,
    variants: [{ title: "Default", price: p.price }],
  }));
  const pool = [...products, ...extras];
  const found = curated.order.flatMap((key) => {
    const p = typeof key === "string" ? pool.find((c) => c.title === key) : pool.find((c) => c.id === key.id);
    if (!p) return [];
    return [{ original: p.title, product: typeof key === "string" ? p : { ...p, title: key.title } }];
  });
  const ordered = found.map((f) => f.product);
  // Skip the ordered products and repeat titles (stores list each variant separately).
  const seen = new Set(found.flatMap((f) => [f.original, f.product.title]));
  const rest = (list: DemoProductOut[]) =>
    list.filter((p) => !seen.has(p.title) && Boolean(seen.add(p.title)));
  const [scraped, extra] = [rest(products), rest(extras)];
  const mixed: DemoProductOut[] = [];
  for (let i = 0; i < Math.max(scraped.length, extra.length); i++) {
    if (scraped[i]) mixed.push(scraped[i]);
    if (extra[i]) mixed.push(extra[i]);
  }
  return [...ordered, ...mixed];
}

// Curated promo-card photos, for stores whose first product shot is a cut-out on white.
const CURATED_PROMOS: [RegExp, string][] = [
  [/prioritybicycles/i, "https://www.prioritybicycles.com/cdn/shop/files/commuter-bikes.jpg?width=900"],
  // Right side of Lids' "It's the gift that counts" '47 banner (the full banner's own lettering clashed with the card copy).
  [/(^|[.])lids[.]/i, "/brands/lids/promo.jpg"],
];

// Curated banners for stores whose scraped hero image is unusable.
const CURATED_BANNERS: [RegExp, string][] = [
  // The scraped hero is a transparent overlay holding only a "Shop Now" button.
  [
    /prioritybicycles/i,
    "https://www.prioritybicycles.com/cdn/shop/files/600_parkavetunnel_18_1of1.jpg?width=1500",
  ],
];

// Curated catalogs for stores we cannot scrape at all (enterprise bot walls like
// adidas). Used ONLY when live scraping returns zero products. Prices are demo
// placeholders per market — replace with real values; add `image` URLs to show
// real photos (otherwise a branded tile renders).
type CuratedProduct = { title: string; price: number; image?: string };
const CURATED_CATALOGS: {
  match: RegExp;
  name?: string;
  logo?: string;
  currency?: string;
  banner?: string;
  /** Use this catalog even when scraping returns products (for stores whose
   *  scrape only yields junk, e.g. promo strips read as products). */
  force?: boolean;
  products: CuratedProduct[];
}[] = [
  {
    // ryleeandcru.com sits behind Cloudflare's bot check. Products, prices and banner
    // come from its hand-built tracking page in public/brands/ryleeandcru.
    match: /(^|\.)ryleeandcru\./i,
    name: "Rylee + Cru",
    logo: "/brands/ryleeandcru/assets/imgRcHeaderLogoBarV21.png",
    currency: "USD",
    banner: "/brands/ryleeandcru/assets/banners/everyday-adventures.webp",
    products: [
      { title: "Bella Dress – Apples", price: 48.3, image: "/brands/ryleeandcru/assets/products/bella-dress-apples.jpg" },
      { title: "Relaxed Knit Sweater – Midnight Stripe", price: 54.6, image: "/brands/ryleeandcru/assets/products/relaxed-knit-sweater-midnight-stripe.jpg" },
      { title: "Paige Jacket – Posy", price: 67.2, image: "/brands/ryleeandcru/assets/products/paige-jacket-posy.jpg" },
      { title: "Zion Shirt – Apples", price: 33.6, image: "/brands/ryleeandcru/assets/products/zion-shirt-apples.jpg" },
      { title: "Darla Dress – Black Cherry Stripe", price: 57.75, image: "/brands/ryleeandcru/assets/products/darla-dress-black-cherry-stripe.jpg" },
    ],
  },
  {
    // bombas.com sits behind Vercel's Security Checkpoint, so nothing scrapes.
    // Real products and images from bombas.com (Oct 2026); USD prices converted
    // from the INR listing at ~₹88/$, not the US site's own prices.
    match: /(^|\.)bombas\./i,
    currency: "USD",
    // "Stay Cozy Out There" homepage hero, with its Shop Women/Men buttons painted out.
    banner: "/brands/bombas-banner.jpg",
    products: [
      {
        title: "Men's Suede Moccasin Slipper",
        price: 143,
        image:
          "https://assets.bombas.com/image/fetch/c_crop,h_3520,w_2640/b_rgb:F3F3F2,c_scale,w_525/f_auto,q_auto/https://images.ctfassets.net/09hbx69ra4p2/7sZu2n0UbMLTIxPTByaITw/e77fff3ac0687043a67cd0cdaebb22f0/10925-golden_camel-adult-male-closed_back_slip_on---transparent.png",
      },
      {
        title: "Merino Wool Blend Calf Sock 4-Pack",
        price: 101,
        image:
          "https://assets.bombas.com/image/fetch/c_crop,h_3520,w_2640/b_rgb:F3F3F2,c_scale,w_525/f_auto,q_auto/https://images.ctfassets.net/09hbx69ra4p2/4ATcZuTO6ynvph87GBrQPC/6052f3dc9d579f2a4765f5a34622e5ad/7800-alpine_green-adult-male-calf--HO26-transparent.png",
      },
      {
        title: "Medical Grade Compression Knee High Socks",
        price: 51,
        image:
          "https://assets.bombas.com/image/fetch/c_crop,h_3520,w_2640/b_rgb:F3F3F2,c_scale,w_525/f_auto,q_auto/https://images.ctfassets.net/09hbx69ra4p2/1sVbFFLNhPdrJuC01Q02Sr/703ef09d3e142e5a7353c2e6fbec52b3/11867-slatesea-adult-male-onmodel-2-transparent.png",
      },
      {
        title: "Run Ankle Sock 3-Pack",
        price: 69,
        image:
          "https://assets.bombas.com/image/fetch/c_crop,h_3520,w_2640/b_rgb:F3F3F2,c_scale,w_525/f_auto,q_auto/https://images.ctfassets.net/09hbx69ra4p2/66mWiBVVeBTI75bW3HRlEb/32eda84b23cfea68624fedc63a724a06/11133-alpine_green-adult-male-ankle-onmodel-1-HO26-transparent.png",
      },
      {
        title: "Women's Suede Fluff Scuff Slipper",
        price: 124,
        image:
          "https://assets.bombas.com/image/fetch/c_crop,h_3520,w_2640/b_rgb:F3F3F2,c_scale,w_525/f_auto,q_auto/https://images.ctfassets.net/09hbx69ra4p2/3yuUaulab6ia4YGdieH1fI/86d58547a8c2bce106d6e4f388b19b8e/11259-camel-adult-Female-layflat-1-transparent.png",
      },
      {
        title: "Disco Party Ankle Sock 4-Pack",
        price: 69,
        image:
          "https://assets.bombas.com/image/fetch/c_crop,h_3520,w_2640/b_rgb:F3F3F2,c_scale,w_525/f_auto,q_auto/https://images.ctfassets.net/09hbx69ra4p2/1RtHmhrf6bYPitiufLAlBv/7d71f39bce0efc4c7189306e227d3ff6/11656-winter_disco_mix-adult-female-ankle-layflat-HO26-transparent.png",
      },
    ],
  },
  {
    // Real products, TL prices, and images from adidas.com.tr (Aug 2025).
    match: /(^|\.)adidas\./i,
    currency: "TRY",
    banner:
      "https://z2photorankmedia-a.akamaihd.net/media/g/x/k/gxko3e5/original.jpeg",
    products: [
      {
        title: "FEN HOODIE FTB TR",
        price: 4699,
        image:
          "https://assets.adidas.com/images/w_766,h_766,f_auto,q_auto,fl_lossy,c_fill,g_auto/2146b17f7170472fb4812457e379024c_9366/FEN_HOODIE_FTB_TR_Blue_KM9972_23_hover_model.jpg",
      },
      {
        title: "Liverpool FC 26/27 Third Jersey",
        price: 6799,
        image:
          "https://assets.adidas.com/images/w_766,h_766,f_auto,q_auto,fl_lossy,c_fill,g_auto/37726715357643cfa7c9e7d76e3f8093_9366/Liverpool_FC_26-27_Third_Jersey_Black_KA6855_23_model.jpg",
      },
      {
        title: "SAMBA OG Shoes",
        price: 9299,
        image:
          "https://assets.adidas.com/images/w_766,h_766,f_auto,q_auto,fl_lossy,c_fill,g_auto/bc06d38b38ed48038ea248452f454ec4_faec/SAMBA_OG_SHOES_Brown_KJ7447_HM3_hover.tiff.jpg",
      },
      {
        title: "HYPERBOOST EDGE Running Shoes",
        price: 13599,
        image:
          "https://assets.adidas.com/images/w_766,h_766,f_auto,q_auto,fl_lossy,c_fill,g_auto/7393fdee7f434bb3971f6e3b9da1803d_9366/HYPERBOOST_EDGE_Running_Shoes_White_KI1913_HM3.jpg",
      },
      {
        title: "ADIZERO EVO SL ATR Shoes",
        price: 10899,
        image:
          "https://assets.adidas.com/images/w_766,h_766,f_auto,q_auto,fl_lossy,c_fill,g_auto/545c54d48f534116a2ca1947acbc7d69_faec/ADIZERO_EVO_SL_ATR_Shoes_Beige_KI7833_HM3_hover.tiff.jpg",
      },
      {
        title: "Handball Spezial Shoes",
        price: 7499,
        image:
          "https://assets.adidas.com/images/w_766,h_766,f_auto,q_auto,fl_lossy,c_fill,g_auto/1fc4b3d7c1e04cad8780bf99a6b4097b_faec/Handball_Spezial_Shoes_Grey_KZ6705_HM3_hover.tiff.jpg",
      },
      {
        title: "PREMIUM ESSENTIALS TWILL JACKET",
        price: 8149,
        image:
          "https://assets.adidas.com/images/w_766,h_766,f_auto,q_auto,fl_lossy,c_fill,g_auto/755c1c18ba754c01b3c8349172064ddc_9366/PREMIUM_ESSENTIALS_TWILL_JACKET_Beige_KS1694_23_hover_model.jpg",
      },
    ],
  },
  {
    // lids.com sits behind Akamai (403 "Access Denied" to every request) and isn't on
    // Shopify, so nothing real scrapes; the only fallback "product" is a promo strip.
    // Real products, prices and images from lids.com (Dec 2026, supplied by hand).
    match: /(^|\.)lids\./i,
    name: "Lids",
    currency: "USD",
    force: true,
    // Lids homepage hero (team caps on kraft paper; left side is empty for the copy),
    // saved locally from lids.com since its CDN sits behind the same bot wall.
    banner: "/brands/lids/banner-a.jpg",
    products: [
      { title: "Manchester City x C.P. Company Puma Fourth 2026/27 Authentic Jersey - Orange", price: 180, image: "https://images.footballfanatics.com/manchester-city/mens-puma-orange-manchester-city-x-cp-company-fourth-2026/27-authentic-jersey_ss5_p-204143562+u-iplvzvdknfe9a3yqyn6e+v-8h38pcvkvvddexpfkizp.jpg?_hv=2&w=600" },
      { title: "Virginia Cavaliers Nike Cavman Basketball Fleece Hoodie - Navy", price: 90, image: "https://images.footballfanatics.com/virginia-cavaliers/mens-nike-navy-virginia-cavaliers-cavman-basketball-fleece-hoodie_ss5_p-205195802+u-jgq611kfukxpq9bzrsu2+v-x0dmvdvpji2gh2qhum1w.jpg?_hv=2&w=600" },
      { title: "Manchester City x C.P. Company Puma Fourth 2026/27 Replica Jersey - Orange", price: 120, image: "https://images.footballfanatics.com/manchester-city/mens-puma-orange-manchester-city-x-cp-company-fourth-2026/27-replica-jersey_ss5_p-204143561+u-v7kpcxheaidjnen3hyh3+v-xycmae6tnuucyh1du4fh.jpg?_hv=2&w=600" },
      { title: "Kentucky Wildcats Nike Untouchable Hoops Denim Collection Hoodie - White", price: 89.99, image: "https://images.footballfanatics.com/kentucky-wildcats/mens-nike-white-kentucky-wildcats-untouchable-hoops-denim-collection-hoodie_ss5_p-205249261+u-cb4hwyaeejqxxnktfwre+v-wmwv5ke9wte8zc6neyhn.png?_hv=2&w=600" },
      { title: "England National Team 1863FC Athletic Wordmark Fleece Hoodie - Navy", price: 44.8, image: "https://images.footballfanatics.com/england-national-team/mens-1863fc-navy-england-national-team-athletic-wordmark-fleece-hoodie_ss5_p-204580368+u-myc69h1qgbqtu3cdtdt6+v-ygcvcoe23pxtxomegu5f.jpg?_hv=2&w=600" },
      { title: "England National Team 1863FC Mono Badge Long Sleeve T-Shirt - Navy", price: 28.8, image: "https://images.footballfanatics.com/england-national-team/mens-1863fc-navy-england-national-team-mono-badge-long-sleeve-t-shirt_ss5_p-204580359+u-txyg3sripvkbuknur0n9+v-dlb0gexwg48oczuqs680.jpg?_hv=2&w=600" },
      { title: "England National Team Nike 2026 Core T-Shirt - Navy", price: 23.74, image: "https://images.footballfanatics.com/england-national-team/mens-nike-navy-england-national-team-2026-core-t-shirt_ss5_p-203587817+u-mcb74c4rrtmaflsh3mzs+v-njhghqxzgfikxe7bd7sw.png?_hv=2&w=600" },
      // Price not supplied; placeholder (typical Lids 59FIFTY price).
      { title: "New York Yankees New Era White Logo 59FIFTY Fitted Hat - Red", price: 47.99, image: "https://images.footballfanatics.com/new-york-yankees/mens-new-era-red-new-york-yankees-white-logo-59fifty-fitted-hat_pi4208000_ff_4208683-ee96f7eb07137c7bbddc_full.jpg?_hv=2&w=600" },
      // Price not supplied; placeholder.
      { title: "2027 Daytona 500 American Flag Eagle Adjustable Hat - White/Navy", price: 32, image: "https://images.footballfanatics.com/daytona-international-speedway/mens-the-game-white/navy-2027-daytona-500-american-flag-eagle-adjustable-hat_ss5_p-204506236+u-jzdfiyztjuntfby2nmms+v-lvij0vfmj8hhwrzirelz.jpg?_hv=2&w=600" },
    ],
  },
];

// Store currency -> the country + a famous city there (with coords + timezone).
type Locale = { country: string; city: string; lat: number; lon: number; tz: string };
const LOCALE_BY_CURRENCY: Record<string, Locale> = {
  INR: { country: "India", city: "Mumbai", lat: 19.076, lon: 72.8777, tz: "Asia/Kolkata" },
  USD: { country: "United States", city: "New York", lat: 40.7128, lon: -74.006, tz: "America/New_York" },
  GBP: { country: "United Kingdom", city: "London", lat: 51.5074, lon: -0.1278, tz: "Europe/London" },
  EUR: { country: "France", city: "Paris", lat: 48.8566, lon: 2.3522, tz: "Europe/Paris" },
  CAD: { country: "Canada", city: "Toronto", lat: 43.6532, lon: -79.3832, tz: "America/Toronto" },
  AUD: { country: "Australia", city: "Sydney", lat: -33.8688, lon: 151.2093, tz: "Australia/Sydney" },
  AED: { country: "United Arab Emirates", city: "Dubai", lat: 25.2048, lon: 55.2708, tz: "Asia/Dubai" },
  SGD: { country: "Singapore", city: "Singapore", lat: 1.3521, lon: 103.8198, tz: "Asia/Singapore" },
  JPY: { country: "Japan", city: "Tokyo", lat: 35.6762, lon: 139.6503, tz: "Asia/Tokyo" },
  NZD: { country: "New Zealand", city: "Auckland", lat: -36.8485, lon: 174.7633, tz: "Pacific/Auckland" },
  ZAR: { country: "South Africa", city: "Cape Town", lat: -33.9249, lon: 18.4241, tz: "Africa/Johannesburg" },
  BRL: { country: "Brazil", city: "Sao Paulo", lat: -23.5505, lon: -46.6333, tz: "America/Sao_Paulo" },
  SAR: { country: "Saudi Arabia", city: "Riyadh", lat: 24.7136, lon: 46.6753, tz: "Asia/Riyadh" },
  TRY: { country: "Türkiye", city: "Istanbul", lat: 41.0082, lon: 28.9784, tz: "Europe/Istanbul" },
};
const DEFAULT_LOCALE: Locale = LOCALE_BY_CURRENCY.USD;

/** Best-effort currency from the domain TLD, when the store doesn't expose one. */
function currencyFromTld(host: string): string | null {
  const h = host.toLowerCase();
  const map: [RegExp, string][] = [
    [/\.in$/, "INR"],
    [/\.(co\.uk|uk)$/, "GBP"],
    [/\.(com\.au|au)$/, "AUD"],
    [/\.ca$/, "CAD"],
    [/\.(de|fr|it|es|nl|ie|eu|pt|at|be|fi)$/, "EUR"],
    [/\.sg$/, "SGD"],
    [/\.ae$/, "AED"],
    [/\.jp$/, "JPY"],
    [/\.nz$/, "NZD"],
    [/\.za$/, "ZAR"],
    [/\.br$/, "BRL"],
    [/\.sa$/, "SAR"],
    [/\.tr$/, "TRY"],
  ];
  for (const [re, cur] of map) if (re.test(h)) return cur;
  return null;
}

/** Reject near-white theme colors (invisible on white cards). */
function isTooLight(hex: string): boolean {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return false;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.82;
}

// --- simple in-memory cache (per server instance) ---
const cache = new Map<string, { data: Branding; at: number }>();
const TTL = 1000 * 60 * 30; // 30 min

const FETCH_TIMEOUT = 4500;
const MAX_BYTES = 600_000; // cap HTML we read

// Many stores (Cloudflare/WAF) block generic bot User-Agents — even for the
// public /products.json — so present as a real browser to read public data.
const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
};

/** Reject obviously-internal / non-public hosts (basic SSRF guard). */
function isBlockedHost(host: string) {
  const h = host.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (!h.includes(".")) return true; // must look like a real domain
  // raw IP literals -> block private / reserved ranges
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    const p = h.split(".").map(Number);
    if (p[0] === 10) return true;
    if (p[0] === 127) return true;
    if (p[0] === 0) return true;
    if (p[0] === 169 && p[1] === 254) return true; // link-local / cloud metadata
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    return false;
  }
  if (h.includes(":")) return true; // IPv6 literal -> block to be safe
  return false;
}

function normalizeUrl(raw: string): URL | null {
  try {
    const trimmed = raw.trim().replace(/^https?:\/\//i, "");
    const url = new URL(`https://${trimmed}`);
    if (url.protocol !== "https:") return null;
    if (isBlockedHost(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

/** True when a response body is a Cloudflare/Vercel/WAF challenge instead of real content. */
function isChallenge(text: string): boolean {
  return /Just a moment|challenge-platform|cf-browser-verification|Attention Required|Security Checkpoint|\.well-known\/vercel\/security|Pardon Our Interruption/i.test(
    text.slice(0, 2500)
  );
}

/** Read a capped amount of the body (whole for JSON; up to </head> for HTML). */
async function readCapped(res: Response, htmlHead: boolean): Promise<string | null> {
  if (!res.ok || !res.body) return null;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let out = "";
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    out += decoder.decode(value, { stream: true });
    if (total > MAX_BYTES || (htmlHead && /<\/head>/i.test(out))) break;
  }
  reader.cancel().catch(() => {});
  return out;
}

async function tryFetch(url: string, accept: string, htmlHead: boolean): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { ...BROWSER_HEADERS, Accept: accept },
    });
    const text = await readCapped(res, htmlHead);
    if (text && isChallenge(text)) return null; // let curl handle it
    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fallback via the system `curl` — many Shopify stores sit behind Cloudflare,
 * which fingerprints and blocks Node/undici (returns a "Just a moment" 403) but
 * lets curl through, so we can still read the public /products.json + branding.
 */
async function curlFetch(url: string, accept: string): Promise<string | null> {
  try {
    const { stdout } = await execFileP(
      "curl",
      [
        "-sL",
        "--max-redirs", "5",
        "--max-time", String(Math.ceil(FETCH_TIMEOUT / 1000) + 4),
        "-A", BROWSER_HEADERS["User-Agent"],
        "-H", `Accept: ${accept}`,
        "-H", `Accept-Language: ${BROWSER_HEADERS["Accept-Language"]}`,
        url,
      ],
      { maxBuffer: MAX_BYTES + 200_000, timeout: FETCH_TIMEOUT + 6000 }
    );
    if (!stdout || isChallenge(stdout)) return null;
    return stdout;
  } catch {
    return null;
  }
}

/**
 * Fallback via Jina AI Reader (r.jina.ai) — a public reader that fetches with a
 * real headless browser, so it bypasses Cloudflare from ANY server (works on
 * Vercel where `curl` isn't available / the datacenter IP is blocked).
 * `format: "html"` returns raw HTML (for branding); default returns text/markdown
 * (the JSON body is embedded, so callers extract it).
 */
// Optional Jina API key — unauthenticated r.jina.ai is rate-limited per IP, which
// Vercel's shared datacenter IPs hit quickly (causing WAF-protected stores to fall
// back to the sample). A free key (jina.ai/reader) raises the limit dramatically.
const JINA_KEY = process.env.JINA_API_KEY;

async function jinaFetch(url: string, format?: "html"): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT + 12000);
  try {
    const headers: Record<string, string> = { "User-Agent": BROWSER_HEADERS["User-Agent"] };
    if (format) headers["X-Return-Format"] = format;
    if (JINA_KEY) headers["Authorization"] = `Bearer ${JINA_KEY}`;
    const res = await fetch(`https://r.jina.ai/${url}`, { signal: controller.signal, headers });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || isChallenge(text)) return null;
    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Pull the JSON object out of a raw/wrapped response (Jina embeds it in markdown). */
function extractJson(raw: string): string {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  return start >= 0 && end > start ? raw.slice(start, end + 1) : raw;
}

function safeJson(raw: string | null): unknown | null {
  if (!raw) return null;
  try {
    return JSON.parse(extractJson(raw));
  } catch {
    return null;
  }
}

/** Fast path only (Node + curl) — no Jina, so these can safely run concurrently. */
async function directText(url: string, htmlHead = true): Promise<string | null> {
  return (
    (await tryFetch(url, "text/html,application/xhtml+xml", htmlHead)) ??
    (await curlFetch(url, "text/html,application/xhtml+xml"))
  );
}

async function directJson(url: string): Promise<unknown | null> {
  return safeJson(
    (await tryFetch(url, "application/json", false)) ?? (await curlFetch(url, "application/json"))
  );
}

/** Jina-only (headless browser proxy) — used sequentially as a last resort. */
async function jinaJson(url: string): Promise<unknown | null> {
  return safeJson(await jinaFetch(url));
}

type ShopifyProduct = {
  id?: number | string;
  handle?: string;
  title?: string;
  vendor?: string;
  variants?: { title?: string; price?: string | number }[];
  images?: { src?: string }[];
};

// --- Add-on accessories ---------------------------------------------------
// products.json only gives us the first few products, which for most stores are
// main products. Shopify's predictive search finds the store's accessories, so
// upsells can offer a small add-on instead of another main product. Most stores OR
// the words of a query; stores that AND them get one-word queries instead.
const ADDON_QUERIES = [
  "accessories strap case cover pouch roll bag",
  "charger cable care kit lock light pump bracelet",
];
const ADDON_WORDS = ["accessories", "strap", "case", "bag", "lock", "light", "charger", "care"];
const MAX_ADDONS = 6;

type PredictiveProduct = {
  id?: number | string;
  handle?: string;
  title?: string;
  price?: string | number;
  // Predictive search's `price` is the cheapest variant; these give the full range.
  price_min?: string | number;
  price_max?: string | number;
  image?: string | null;
  featured_image?: { url?: string | null } | null;
};

async function predictiveProducts(origin: string, q: string): Promise<PredictiveProduct[]> {
  const json = await directJson(
    `${origin}/search/suggest.json?q=${encodeURIComponent(q)}&resources[type]=product&resources[limit]=10`
  );
  const list = (json as { resources?: { results?: { products?: unknown } } } | null)?.resources?.results
    ?.products;
  return Array.isArray(list) ? (list as PredictiveProduct[]) : [];
}

/** Cheap accessories for the first ordered products, or [] when the store has none. */
async function fetchAddOns(
  origin: string,
  products: DemoProductOut[],
  orderCount: number,
  extraQueries: string[] = []
): Promise<DemoProductOut[]> {
  const first = products[0];
  if (!first?.price) return [];
  // Predictive search can price in a different currency than products.json (Shopify
  // Markets), so look up the first product too and scale by the ratio between them.
  const [anchor, ...broad] = await Promise.all([
    predictiveProducts(origin, first.title),
    ...[...ADDON_QUERIES, ...extraQueries].map((q) => predictiveProducts(origin, q)),
  ]);
  const groups = broad.some((g) => g.length)
    ? broad
    : await Promise.all(ADDON_WORDS.map((w) => predictiveProducts(origin, w)));
  const match = anchor.find((p) => String(p.id) === first.id || p.title === first.title);
  const anchorPrice = Number(match?.price);
  const scale = anchorPrice > 0 ? first.price / anchorPrice : 1;

  // Cap at the loosest limit (90%) of the priciest product (the ordered items are the
  // highest-priced); each item then filters to its own price share.
  const cap =
    Math.max(...products.map((p) => p.price).filter((n) => n > 0)) * ADDON_PRICE_SHARE;
  const seen = new Set(products.map((p) => p.title));
  const out: DemoProductOut[] = [];
  for (const p of groups.flat()) {
    const title = String(p.title ?? "").trim();
    const price = Math.round(Number(p.price) * scale);
    // Judge by the most expensive variant, so a cheap first option can't hide a big-ticket product.
    const maxPrice = Math.max(price, Math.round(Number(p.price_max ?? 0) * scale) || 0);
    if (!title || !price || maxPrice > cap || seen.has(title)) continue;
    seen.add(title);
    out.push({
      id: String(p.id ?? p.handle ?? title),
      title,
      variant: "",
      price,
      qty: 1,
      image: p.image || p.featured_image?.url || null,
      variants: [{ title: "Default", price: maxPrice }],
    });
  }
  return out.slice(0, MAX_ADDONS);
}

/** Brand name from a products.json vendor field — fallback when the homepage is unreadable. */
function vendorFrom(json: unknown): string | null {
  const arr =
    json && typeof json === "object" && Array.isArray((json as { products?: unknown }).products)
      ? (json as { products: ShopifyProduct[] }).products
      : [];
  const v = arr.find((p) => p.vendor && p.vendor.trim())?.vendor?.trim();
  return v || null;
}

function parseProducts(json: unknown): DemoProductOut[] {
  const arr =
    json && typeof json === "object" && Array.isArray((json as { products?: unknown }).products)
      ? ((json as { products: ShopifyProduct[] }).products)
      : [];
  return arr
    .slice(0, 8)
    .map((p) => {
      const v = p.variants?.[0];
      const variant = v?.title && v.title !== "Default Title" ? v.title : "";
      const price = Math.round(Number(v?.price ?? 0)) || 0;
      const image = p.images?.[0]?.src ?? null;
      const variants = (p.variants ?? [])
        .map((vv) => ({
          title: vv?.title && vv.title !== "Default Title" ? vv.title : "Default",
          price: Math.round(Number(vv?.price ?? 0)) || price,
        }))
        .filter((vv) => vv.title !== "Default" || (p.variants ?? []).length === 1);
      return {
        id: String(p.id ?? p.handle ?? Math.random()),
        title: String(p.title ?? "Product"),
        variant,
        price,
        qty: 1,
        image,
        variants,
      };
    })
    .filter((p) => p.title && p.title !== "Product");
}

// --- JSON-LD / schema.org product parsing --------------------------------
// Non-Shopify stores (WooCommerce, BigCommerce, custom) don't expose
// /products.json, but many embed schema.org Product / ItemList markup in
// <script type="application/ld+json"> on the homepage. Parse that as a fallback
// so the demo shows real products for those stores too.

/** Collect every JSON-LD node in the HTML, flattening arrays and @graph containers. */
function collectJsonLdNodes(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const raw = m[1].trim();
    if (!raw) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue; // ignore malformed block
    }
    const nodes = Array.isArray(parsed) ? parsed : [parsed];
    for (const n of nodes) {
      if (!n || typeof n !== "object") continue;
      const node = n as Record<string, unknown>;
      const graph = node["@graph"];
      if (Array.isArray(graph)) {
        for (const g of graph) if (g && typeof g === "object") out.push(g as Record<string, unknown>);
      } else {
        out.push(node);
      }
    }
  }
  return out;
}

function typeMatches(t: unknown, name: string): boolean {
  const target = name.toLowerCase();
  if (typeof t === "string") return t.toLowerCase().endsWith(target);
  if (Array.isArray(t)) return t.some((x) => typeof x === "string" && x.toLowerCase().endsWith(target));
  return false;
}

function jsonLdImage(node: Record<string, unknown>, base: URL): string | null {
  const img = node.image;
  let raw: string | null = null;
  if (typeof img === "string") raw = img;
  else if (Array.isArray(img) && img.length) {
    raw = typeof img[0] === "string" ? img[0] : ((img[0] as Record<string, unknown>)?.url as string) ?? null;
  } else if (img && typeof img === "object") {
    raw = ((img as Record<string, unknown>).url as string) ?? null;
  }
  return absolutize(raw, base);
}

function jsonLdPrice(node: Record<string, unknown>): number {
  const offers = node.offers;
  const offer = Array.isArray(offers) ? offers[0] : offers;
  if (offer && typeof offer === "object") {
    const o = offer as Record<string, unknown>;
    const p = o.price ?? o.lowPrice ?? (o.priceSpecification as Record<string, unknown> | undefined)?.price;
    return Math.round(Number(p)) || 0;
  }
  return 0;
}

function jsonLdToProduct(node: Record<string, unknown>, base: URL): DemoProductOut | null {
  const name = typeof node.name === "string" ? decodeHtml(node.name.trim()) : "";
  if (!name) return null;
  const id =
    (typeof node.sku === "string" && node.sku) ||
    (typeof node.url === "string" && node.url) ||
    name;
  return {
    id: String(id),
    title: name,
    variant: "",
    price: jsonLdPrice(node),
    qty: 1,
    image: jsonLdImage(node, base),
    variants: [],
  };
}

function parseJsonLdProducts(html: string, base: URL): DemoProductOut[] {
  const nodes = collectJsonLdNodes(html);
  const products: DemoProductOut[] = [];
  for (const node of nodes) {
    const t = node["@type"];
    if (typeMatches(t, "Product")) {
      const p = jsonLdToProduct(node, base);
      if (p) products.push(p);
    } else if (typeMatches(t, "ItemList")) {
      const items = node.itemListElement;
      if (!Array.isArray(items)) continue;
      for (const it of items) {
        if (!it || typeof it !== "object") continue;
        const item = ((it as Record<string, unknown>).item ?? it) as Record<string, unknown>;
        if (typeMatches(item["@type"], "Product")) {
          const p = jsonLdToProduct(item, base);
          if (p) products.push(p);
        }
      }
    }
  }
  // dedupe by title, cap at 8
  const seen = new Set<string>();
  return products
    .filter((p) => {
      const k = p.title.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 8);
}

/**
 * Last-resort product scrape straight from the homepage markup for stores that are
 * neither Shopify nor JSON-LD-rich. Treats each anchor that contains BOTH an image
 * and a price as a product card and pulls out image + title + price.
 */
// Bare colour / size / material words are usually variant swatches, not products.
const GENERIC_TITLE =
  /^(gray|grey|green|blue|black|red|brown|tan|silver|gold|white|pink|purple|orange|yellow|navy|beige|ivory|charcoal|bronze|platinum|gunmetal|rose gold|matte|gloss|natural|small|medium|large|x-?large|xl|xs|default|finger grooved|nickel|brass|copper|wood|leather|standard)$/i;

function productsFromHtmlCards(html: string, base: URL): DemoProductOut[] {
  const out: DemoProductOut[] = [];
  const seen = new Set<string>();
  const priceRe = /(?:[$₹£€]|Rs\.?|USD|INR|AUD|CAD|GBP|EUR)\s?([0-9][0-9.,]*)/i;
  const anchorRe = /<a\b[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) && out.length < 8) {
    const block = m[0];
    const imgM = block.match(/<img[^>]+(?:data-src|srcset|src)=["']([^"']+)["']/i);
    const priceM = block.match(priceRe);
    if (!imgM || !priceM) continue;
    const rawImg = imgM[1].split(",")[0].trim().split(/\s+/)[0];
    const image = absolutize(rawImg.replace(/&amp;/gi, "&"), base);
    if (!image || /\.svg(\?|$)|sprite|icon|logo|placeholder/i.test(image)) continue;
    const alt = block.match(/<img[^>]+alt=["']([^"']+)["']/i)?.[1];
    const title = (alt || block.replace(/<[^>]+>/g, " "))
      .replace(priceRe, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    const price = Math.round(parseFloat(priceM[1].replace(/,/g, "")) || 0);
    if (!title || title.length < 4 || price <= 0 || GENERIC_TITLE.test(title.trim())) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: String(out.length + 1),
      title: decodeHtml(title),
      variant: "",
      price,
      qty: 1,
      image,
      variants: [{ title: "Default", price }],
    });
  }
  if (out.length > 0) return out;

  // Windowed pass: for markup where image + price aren't in one anchor, pair each
  // price with the nearest image (either side) that has alt text (its product name).
  const pRe = /(?:[$₹£€]|Rs\.?|USD|INR|GBP|EUR)\s?([0-9][0-9.,]*)/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRe.exec(html)) && out.length < 8) {
    const price = Math.round(parseFloat(pm[1].replace(/,/g, "")) || 0);
    if (price < 5) continue;
    const from = Math.max(0, pm.index - 2200);
    const win = html.slice(from, pm.index + 2200);
    let best: { alt: string; src: string; dist: number } | null = null;
    for (const im of win.matchAll(/<img\b[^>]*>/gi)) {
      const alt = im[0].match(/alt=["']([^"']+)["']/i)?.[1]?.trim();
      const src = im[0].match(/(?:data-src|srcset|src)=["']([^"',\s]+)/i)?.[1];
      if (!alt || alt.length < 3 || !src) continue;
      if (/sprite|icon|logo|placeholder|payment/i.test(src)) continue;
      const dist = Math.abs(from + (im.index ?? 0) - pm.index);
      if (!best || dist < best.dist) best = { alt, src, dist };
    }
    if (!best || GENERIC_TITLE.test(best.alt.trim())) continue;
    const image = absolutize(best.src.replace(/&amp;/gi, "&"), base);
    if (!image) continue;
    const key = best.alt.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: String(out.length + 1),
      title: decodeHtml(best.alt.slice(0, 60)),
      variant: "",
      price,
      qty: 1,
      image,
      variants: [{ title: "Default", price }],
    });
  }
  return out;
}

// Prices we assign to catalogs that embed products without listing prices (e.g.
// jewlr's personalized items price on configuration) — so the demo card is complete.
const DEMO_PRICES = [79, 129, 99, 189, 149, 249, 109, 169];

/** First usable product image out of an embedded-state value (handles srcSet). */
function embeddedImage(obj: Record<string, unknown>): string | null {
  // jewlr-style: looks[view].images[0] is a srcSet string.
  const looks = obj.looks as Record<string, { images?: unknown[] }> | undefined;
  if (looks && typeof looks === "object") {
    const dl = typeof obj.default_look === "string" ? obj.default_look : "";
    const pick = (dl && looks[dl]) || Object.values(looks)[0];
    const first = pick?.images?.[0];
    if (typeof first === "string") return first;
  }
  // Generic fallbacks.
  for (const k of ["image", "featured_image", "img", "thumbnail"]) {
    const v = obj[k];
    if (typeof v === "string") return v;
  }
  const arr = obj.images;
  if (Array.isArray(arr) && typeof arr[0] === "string") return arr[0];
  return null;
}

/** Take one URL out of a srcSet ("url 256w, url 600w") and request a large render. */
function cleanSrcset(s: string): string {
  const first = s.split(",")[0].trim().split(/\s+/)[0];
  return first.replace(/([?&])dim=\d+/, "$1dim=600").replace(/&amp;/gi, "&");
}

/** Read a numeric price out of an embedded-state product's price field, if any. */
function embeddedPrice(obj: Record<string, unknown>): number {
  const p = obj.price;
  if (typeof p === "number") return Math.round(p);
  if (p && typeof p === "object") {
    for (const k of ["price_to_display", "sale_price", "reg_price", "retail_price"]) {
      const v = (p as Record<string, unknown>)[k];
      if (typeof v === "number" && v > 0) return Math.round(v);
    }
  }
  return 0;
}

/**
 * Catalog embedded as JSON in the page (SPA stores): React Query / Next / Nuxt
 * dehydrated state. Walks the blob for product-shaped objects (a name + an image).
 */
function productsFromEmbeddedState(html: string, base: URL): DemoProductOut[] {
  const out: DemoProductOut[] = [];
  const seen = new Set<string>();
  const blobs: unknown[] = [];
  const patterns = [
    /window\.__REACT_QUERY_STATE__\s*=\s*(\{[\s\S]*?\})\s*<\/script>/,
    /window\.__PRELOADED_STATE__\s*=\s*(\{[\s\S]*?\})\s*<\/script>/,
    /window\.__NUXT__\s*=\s*(\{[\s\S]*?\})\s*<\/script>/,
    /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) {
      try {
        blobs.push(JSON.parse(m[1]));
      } catch {
        /* not valid JSON — skip */
      }
    }
  }

  const walk = (o: unknown) => {
    if (out.length >= 8 || !o || typeof o !== "object") return;
    if (Array.isArray(o)) {
      for (const v of o) walk(v);
      return;
    }
    const obj = o as Record<string, unknown>;
    // Only treat clearly product-shaped objects as products (avoids picking up
    // nav items / authors / categories that merely have a name + image).
    const productish =
      "looks" in obj ||
      "sku" in obj ||
      "permalink" in obj ||
      "handle" in obj ||
      "style_code" in obj ||
      "product_type" in obj ||
      "product_defaults" in obj ||
      "variants" in obj ||
      "price" in obj;
    const name = productish && typeof obj.name === "string" ? obj.name : null;
    const rawImg = name ? embeddedImage(obj) : null;
    if (name && name.length >= 3 && rawImg && !GENERIC_TITLE.test(name.trim())) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        const image = absolutize(cleanSrcset(rawImg), base);
        if (image && !/\.svg(\?|$)|sprite|icon|logo|placeholder/i.test(image)) {
          seen.add(key);
          const price = embeddedPrice(obj) || DEMO_PRICES[out.length % DEMO_PRICES.length];
          out.push({
            id: String(out.length + 1),
            title: decodeHtml(name.slice(0, 60)),
            variant: "",
            price,
            qty: 1,
            image,
            variants: [{ title: "Default", price }],
          });
        }
      }
    }
    for (const v of Object.values(obj)) walk(v);
  };
  for (const b of blobs) walk(b);
  return out;
}

/** Homepage logo image (header <img> whose src/alt/class mentions "logo"). */
function logoFromHtml(html: string, base: URL): string | null {
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of imgTags) {
    if (!/logo/i.test(tag)) continue;
    if (/sprite|payment|footer|badge|icon-/i.test(tag)) continue;
    const src =
      tag.match(/(?:data-src|src)=["']([^"']+)["']/i)?.[1] ||
      tag.match(/srcset=["']([^",\s]+)/i)?.[1];
    if (!src) continue;
    const abs = absolutize(src.replace(/&amp;/gi, "&"), base);
    if (abs && !/\.svg(\?|$)/i.test(abs)) return abs;
    if (abs) return abs; // allow SVG logos too
  }
  return null;
}

function metaContent(html: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeHtml(m[1].trim());
  }
  return null;
}

function decodeHtml(s: string) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function absolutize(href: string | null, base: URL): string | null {
  if (!href) return null;
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

/**
 * Upgrade a logo/image URL to a crisp, larger version. Shopify (and many other
 * CDNs) accept a `width`/`height` query param — favicons/apple-touch-icons come
 * back tiny (e.g. 180×180), which looks pixelated/blurry when shown large. Bump
 * the width and drop height/crop so it scales up sharp with the aspect preserved.
 */
function upscaleImage(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.searchParams.has("width") || u.searchParams.has("height")) {
      u.searchParams.set("width", "600");
      u.searchParams.delete("height");
      u.searchParams.delete("crop");
      return u.toString();
    }
    return url;
  } catch {
    return url;
  }
}

// Site metadata sometimes yields a useless "brand" (a page title like "Home",
// or literally "Me") — fall back to the domain name in those cases.
const GENERIC_NAMES = new Set(["me", "home", "shop", "store", "index", "welcome", "page", "cart"]);
// Error / placeholder / challenge page titles that must NEVER become the "brand" —
// stores occasionally serve these (or the fetch briefly caught an error/maintenance
// page), and we'd rather fall back to the domain name than show "Something went wrong".
const BAD_TITLE_RE =
  /^(something went wrong|error|oops|internal server error|page not found|not found|404|403|500|access denied|forbidden|unauthorized|just a moment|attention required|checking your browser|service unavailable|temporarily unavailable|site (temporarily )?unavailable|under (construction|maintenance)|maintenance|coming soon|website expired|domain (for sale|expired|parked)|bad gateway|gateway timeout)\b/i;
// Bot-check / anti-scraping interstitials (Google reCAPTCHA, Amazon "Robot Check",
// etc.) leak into the <title>/og:site_name as e.g. "Flipkart reCAPTCHA" — reject if
// these appear ANYWHERE in the name, then fall back to the clean domain name.
const CHALLENGE_RE =
  /recaptcha|captcha|are you (a )?(human|robot)|robot check|attention required|access denied|just a moment|verify you are (a )?human|unusual traffic|enable (javascript|cookies)|security checkpoint|pardon our interruption/i;
function isUsableName(s: string | null | undefined): s is string {
  if (!s) return false;
  const t = s.trim();
  if (t.length < 2) return false;
  if (GENERIC_NAMES.has(t.toLowerCase())) return false;
  if (BAD_TITLE_RE.test(t)) return false;
  if (CHALLENGE_RE.test(t)) return false;
  return true;
}

// Brand names are short. A long descriptive <title> (e.g. "Post-Surgery Bras for
// Your Unique Body Type at AnaOno") is not a brand — reject it so we fall back to
// the domain name instead of a stray title fragment.
function isBrandLike(s: string): boolean {
  const t = s.trim();
  return t.length <= 30 && t.split(/\s+/).length <= 4;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** HSL saturation + lightness (0..1) for filtering out grays and near white/black. */
function satLight({ r, g, b }: { r: number; g: number; b: number }): { s: number; l: number } {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  return { s, l };
}

/**
 * Fallback accent extractor: count every 6-digit hex in the markup, drop grays and
 * near white/black, and return the most frequent reasonably-saturated color (nudged
 * by saturation). This surfaces a store's real button/link/accent color when no
 * usable theme-color meta is declared.
 */
function pickAccentFromHtml(html: string): string | null {
  const counts = new Map<string, number>();
  const re = /#([0-9a-f]{6})\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const c = "#" + m[1].toLowerCase();
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  let best: string | null = null;
  let bestScore = 0;
  for (const [c, n] of counts) {
    const { s, l } = satLight(hexToRgb(c));
    if (l > 0.9 || l < 0.12) continue; // skip near-white / near-black
    if (s < 0.22) continue; // skip grays / very muted
    if (isTooLight(c)) continue;
    const score = n * (0.5 + s); // frequency, weighted up by saturation
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function parseBranding(
  html: string,
  base: URL
): Pick<Branding, "brandName" | "brandColor" | "logo" | "ogImage" | "bannerImage"> {
  // Prefer og:site_name (a clean brand). Otherwise take the first segment of the
  // <title>, but only split on separators surrounded by whitespace or a pipe/dash —
  // NOT a bare hyphen, so "Post-Surgery Bras … at AnaOno" doesn't become "Post".
  const ogName = metaContent(html, [
    /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i,
  ]);
  const titleName = metaContent(html, [/<title[^>]*>([^<]+)<\/title>/i])
    ?.split(/\s*[|–—]\s*|\s+-\s+/)[0]
    ?.trim();
  const domainName = base.hostname.replace(/^www\./, "").split(".")[0];
  const siteName = isUsableName(ogName)
    ? ogName
    : isUsableName(titleName) && isBrandLike(titleName)
      ? titleName
      : domainName;

  // Accent color: prefer declared meta colors (theme-color, then MS tile color); if
  // those are missing/white/too-light, fall back to the most frequent vivid color in
  // the page's markup (usually the brand's button/link/accent color).
  const themeColor = metaContent(html, [
    /<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']theme-color["']/i,
  ]);
  const tileColor = metaContent(html, [
    /<meta[^>]+name=["']msapplication-TileColor["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']msapplication-TileColor["']/i,
  ]);
  const normHex = (v: string | null | undefined): string | null => {
    if (!v) return null;
    const t = v.trim();
    return /^#?[0-9a-f]{3,8}$/i.test(t.replace("#", "")) ? (t.startsWith("#") ? t : `#${t}`) : null;
  };
  let brandColor: string | null = null;
  for (const cand of [normHex(themeColor), normHex(tileColor)]) {
    if (cand && !isTooLight(cand)) {
      brandColor = cand;
      break;
    }
  }
  if (!brandColor) brandColor = pickAccentFromHtml(html);

  // Wide brand photo (used for the hero/promo imagery), separate from the logo.
  const ogImage = absolutize(
    metaContent(html, [
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
    ]),
    base
  );

  // Prefer a real header logo <img>; then apple-touch-icon; then favicon.
  // NOTE: never use og:image as the logo — it's usually a hero/social photo (e.g. anaono's).
  const htmlLogo = logoFromHtml(html, base);
  const iconHref =
    metaContent(html, [
      /<link[^>]+rel=["']apple-touch-icon[^"']*["'][^>]+href=["']([^"']+)["']/i,
      /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']apple-touch-icon[^"']*["']/i,
    ]) ||
    metaContent(html, [
      /<link[^>]+rel=["'](?:shortcut )?icon["'][^>]+href=["']([^"']+)["']/i,
      /<link[^>]+href=["']([^"']+)["'][^>]+rel=["'](?:shortcut )?icon["']/i,
    ]);

  return {
    brandName: siteName ? capitalize(siteName) : null,
    brandColor,
    logo: htmlLogo || upscaleImage(absolutize(iconHref, base)),
    ogImage,
    bannerImage: pickBannerImage(html, base),
  };
}

/**
 * Best-guess wide banner / lifestyle image from the homepage for the hero — real
 * marketing imagery reads far better than a square product shot. Collects <img>
 * (incl. srcset) + CSS background images, scores by banner-ish signals, and returns
 * the top candidate (or null → the hero falls back to og:image / a product photo).
 */
function pickBannerImage(html: string, base: URL): string | null {
  const urls = new Set<string>();
  for (const m of html.matchAll(/<img[^>]+(?:data-src|src)=["']([^"']+)["']/gi)) urls.add(m[1]);
  for (const m of html.matchAll(/<(?:img|source)[^>]+srcset=["']([^"']+)["']/gi)) {
    const last = m[1]
      .split(",")
      .map((s) => s.trim().split(/\s+/)[0])
      .filter(Boolean)
      .pop();
    if (last) urls.add(last);
  }
  for (const m of html.matchAll(/background-image\s*:\s*url\((["']?)([^)"']+)\1\)/gi)) urls.add(m[2]);

  const score = (u: string): number => {
    const s = u.toLowerCase();
    let sc = 0;
    if (/hero|banner|lifestyle|slide|homepage|header|cover|campaign|billboard|hp[_-]/.test(s)) sc += 6;
    if (/\b(1600|1800|1920|2000|2400|2560|3000)\b/.test(s) || /width=1[5-9]\d\d|width=2\d{3}/.test(s)) sc += 3;
    if (/product|thumbnail|thumb|icon|logo|favicon|badge|sprite|swatch|\/products\//.test(s)) sc -= 6;
    if (/\.svg(\?|$)/.test(s) || /placeholder|blank|loading|pixel/.test(s)) sc -= 6;
    return sc;
  };

  let best: string | null = null;
  let bestScore = 0;
  for (const u of urls) {
    // Decode HTML entities (e.g. &amp; in srcset/attr URLs) so the image URL is valid.
    const abs = absolutize(u.replace(/&amp;/gi, "&").replace(/&#38;/g, "&"), base);
    if (!abs) continue;
    const sc = score(abs);
    if (sc > bestScore) {
      bestScore = sc;
      best = abs;
    }
  }
  return bestScore >= 4 ? best : null;
}

function capitalize(s: string) {
  return s.length ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function parseCurrency(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const c = (json as Record<string, unknown>).currency;
  if (typeof c === "string" && /^[A-Z]{3}$/.test(c)) return c;
  return null;
}

export async function POST(req: Request) {
  let body: { url?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const url = normalizeUrl(body.url || "");
  if (!url) {
    return NextResponse.json({ error: "Invalid or blocked URL" }, { status: 400 });
  }

  const key = url.hostname;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) {
    return NextResponse.json(hit.data);
  }

  const productsUrl = `${url.origin}/products.json?limit=8`;
  const collectionsUrl = `${url.origin}/collections/all/products.json?limit=8`;

  // Phase 1 — fast path (Node + curl), concurrent, NO Jina. Handles every store
  // that isn't behind a Node-blocking WAF, with zero rate-limited requests.
  const [directHtml, directPj, cartJson] = await Promise.all([
    directText(url.toString(), false),
    directJson(productsUrl),
    directJson(`${url.origin}/cart.js`),
  ]);
  let html = directHtml;
  let productsJson = directPj;

  let products = parseProducts(productsJson);
  // Secondary Shopify path (still fast/direct) — some stores 404 /products.json.
  if (products.length === 0) {
    const alt = await directJson(collectionsUrl);
    products = parseProducts(alt);
    if (products.length > 0) productsJson = alt;
  }

  // Phase 2 — Jina fallback (WAF-protected stores). Sequential + products FIRST so
  // the important call isn't starved by a concurrent branding call under rate limits.
  if (products.length === 0) {
    productsJson = await jinaJson(productsUrl);
    products = parseProducts(productsJson);
  }
  if (products.length === 0) {
    const alt = await jinaJson(collectionsUrl);
    products = parseProducts(alt);
    if (products.length > 0) productsJson = alt;
  }
  // Curated order: the chosen products become the ordered items.
  const curatedOrder = CURATED_ORDERS.find(([re]) => re.test(url.hostname))?.[1];
  const orderCount = curatedOrder?.order.length ?? 2;
  if (curatedOrder && products.length > 0) products = applyCuratedOrder(products, curatedOrder);

  // Shopify catalog found: look up its accessories in the background.
  const addOnsPromise =
    products.length > 0 ? fetchAddOns(url.origin, products, orderCount, curatedOrder?.addOnSearch) : Promise.resolve([]);
  if (!html) {
    html = await jinaFetch(url.toString(), "html");
  }
  // Non-Shopify stores — pull schema.org/JSON-LD products from the homepage.
  if (products.length === 0 && html) {
    products = parseJsonLdProducts(html, url);
  }
  // SPA stores that embed their catalog as JSON in the page (React Query / Next /
  // Nuxt state) — e.g. jewlr.com. Parse those product objects before card-scraping.
  if (products.length === 0 && html) {
    products = productsFromEmbeddedState(html, url);
  }
  // Last resort — scrape product cards directly from the homepage markup.
  if (products.length === 0 && html) {
    products = productsFromHtmlCards(html, url);
  }
  // Some stores render their catalog with JavaScript, so the static HTML has no
  // products. Jina returns the RENDERED page — try scraping that before giving up.
  if (products.length === 0) {
    const rendered = await jinaFetch(url.toString(), "html");
    if (rendered) products = productsFromHtmlCards(rendered, url);
  }

  let currency = parseCurrency(cartJson);

  // Curated fallback for stores we can't scrape at all (enterprise bot walls, e.g.
  // adidas): if nothing scraped, use a hand-curated catalog for known brands.
  // The curated banner/name/logo apply even when scraping works (see below): bot
  // walls are intermittent, and scraped image URLs from those stores won't hotlink.
  const curatedBrand = CURATED_CATALOGS.find((c) => c.match.test(url.hostname));
  const curatedCatalog = products.length === 0 || curatedBrand?.force ? curatedBrand : undefined;
  if (curatedCatalog) {
    products = curatedCatalog.products.map((p, i) => ({
      id: String(i + 1),
      title: p.title,
      variant: "",
      price: p.price,
      qty: 1,
      image: p.image ?? null,
      variants: [{ title: "Default", price: p.price }],
    }));
    if (curatedCatalog.currency) currency = curatedCatalog.currency;
  }

  // Never hard-fail: even when a store blocks us entirely (no readable homepage and
  // no products — e.g. Flipkart/Amazon-style bot walls), we still return the brand
  // name (from the domain) + a favicon fallback below, and the client fills in the
  // sample catalog. The demo should always render a branded preview, never an error.
  const branding = html
    ? parseBranding(html, url)
    : {
        // No homepage: use the products' vendor, else the domain name.
        brandName:
          vendorFrom(productsJson) || capitalize(url.hostname.replace(/^www\./, "").split(".")[0]),
        brandColor: null,
        logo: null,
        ogImage: null,
        bannerImage: null,
      };

  // Curated accent colors win over (or fill in) the scraped theme-color.
  const curated = CURATED_COLORS.find(([re]) => re.test(url.hostname));
  if (curated) branding.brandColor = curated[1];

  // Curated banner (for stores we can't scrape a hero image from).
  if (curatedBrand?.banner) branding.bannerImage = curatedBrand.banner;
  const curatedBanner = CURATED_BANNERS.find(([re]) => re.test(url.hostname));
  if (curatedBanner) branding.bannerImage = curatedBanner[1];
  if (curatedBrand?.name) branding.brandName = curatedBrand.name;
  if (curatedBrand?.logo) branding.logo = curatedBrand.logo;

  // Country + famous city from the store's currency (falls back to the TLD, then US).
  const cur = currency || currencyFromTld(url.hostname);
  const locale = (cur && LOCALE_BY_CURRENCY[cur]) || DEFAULT_LOCALE;

  // Always have a logo: when we couldn't extract the apple-touch-icon (e.g. a
  // Cloudflare/bot-protected store whose homepage HTML we couldn't read), fall back
  // to Google's favicon service — it resolves the real favicon for far more hosts
  // than DuckDuckGo (which 404s to a gray-chevron placeholder for big sites like
  // flipkart.com), so the browser bar shows the brand icon, never a broken glyph.
  if (!branding.logo) {
    branding.logo = `https://www.google.com/s2/favicons?domain=${url.hostname.replace(/^www\./, "")}&sz=256`;
  }

  const data: Branding = {
    ...branding,
    url: url.origin,
    currency,
    country: locale.country,
    city: locale.city,
    lat: locale.lat,
    lon: locale.lon,
    timezone: locale.tz,
    products,
    addOns: curatedCatalog ? [] : await addOnsPromise,
    // Only curated orders set it; the client then lists every item on mobile too.
    orderCount: curatedOrder ? orderCount : undefined,
    pairs: curatedOrder?.pairs,
  };
  const curatedPromo = CURATED_PROMOS.find(([re]) => re.test(url.hostname));
  if (curatedPromo) data.promoImage = curatedPromo[1];
  cache.set(key, { data, at: Date.now() });
  return NextResponse.json(data);
}
