import type { Product } from "./site";

/**
 * Upsell engine: picks the "Perfect Pair" add-on for each ordered item.
 *
 * One hard rule governs every source (the automatic ranking, the AI's pick and
 * hand-picked pairs): an add-on must cost less than the ordered item, judged by
 * the add-on's HIGHEST known price, so a product whose first variant is cheap (a
 * strap-only option, gift wrap) can't pass as cheap. The limit steps up through
 * SHARE_TIERS: 40% of the item's price first, then 60%, then 90%. When nothing
 * fits even 90% the item gets no upsell, never an expensive one.
 */

/** Price limits tried in order, as a share of the ordered item's price. */
export const SHARE_TIERS = [0.4, 0.6, 0.9] as const;
/** The loosest limit: no add-on may ever cost more than this share of the item. */
export const MAX_SHARE = SHARE_TIERS[SHARE_TIERS.length - 1];

const ACCESSORY_TITLE =
  /\b(strap|band|bracelet|case|cover|pouch|sleeve|charger|cable|adapter|stand|dock|protector|guard|cleaning|cleaner|care|kit|spray|brush|polish|wallet|card holder|keychain|lanyard|belt|socks?|laces?|insoles?|bag|tote|box|organi[sz]er|mount|holder|lock|light|bell|bottle|cage|pump|grips?|refill|filter|spare|replacement|batter(y|ies)|hat|cap)\b/i;

/** The most a product can cost: its listed price or any variant's, whichever is higher. */
export function ceilingPrice(p: Product): number {
  const prices = [p.price, ...(p.variants ?? []).map((v) => v.price)].filter((n) => Number.isFinite(n) && n > 0);
  return prices.length ? Math.max(...prices) : 0;
}

/** The hard rule: `addOn` is a small extra next to `item`, never a bigger purchase. */
export function isAffordableAddOn(item: Product, addOn: Product, share: number = MAX_SHARE): boolean {
  const cost = ceilingPrice(addOn);
  return item.price > 0 && cost > 0 && cost <= item.price * share;
}

const titleWords = (t: string) => t.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);

/** True when two products share a meaningful title word ("Konark Clock" / "Table Clock"). */
export function sameKind(a: Product, b: Product): boolean {
  const words = new Set(titleWords(a.title));
  return titleWords(b.title).some((w) => words.has(w));
}

/** Add-ons within `share` of `item`'s price, cheapest first (ties: accessories first). */
export function rankAddOns(item: Product, pool: Product[], share: number = MAX_SHARE): Product[] {
  const ok = pool.filter((c) => c.id !== item.id && c.title !== item.title && isAffordableAddOn(item, c, share));
  const isAcc = (c: Product) => (ACCESSORY_TITLE.test(c.title) ? 0 : 1);
  return ok.sort((a, b) => ceilingPrice(a) - ceilingPrice(b) || isAcc(a) - isAcc(b));
}

export type UpsellChoice = { product: Product; blurb: string | null; source: "pair" | "ai" | "rule" };

/**
 * Choose the add-on for one ordered item: the hand-picked pair when it fits the
 * loosest limit, else the cheapest add-on not already used by another item, trying
 * each limit in SHARE_TIERS in turn.
 * The AI's pick only lends its blurb when it names that same product.
 */
export function chooseUpsell(
  item: Product,
  pool: Product[],
  used: Set<string>,
  opts: {
    pair?: { name: string; blurb: string } | null;
    aiPick?: { name: string; blurb: string } | null;
  } = {}
): UpsellChoice | null {
  const byName = (name: string) => {
    const hits = pool.filter((c) => c.title === name);
    return hits.length === 1 ? hits[0] : undefined;
  };

  // Hand-picked pair. `null` means "deliberately no upsell for this item".
  if (opts.pair === null) return null;
  if (opts.pair) {
    const p = byName(opts.pair.name);
    if (p && isAffordableAddOn(item, p)) return { product: p, blurb: opts.pair.blurb, source: "pair" };
    if (process.env.NODE_ENV !== "production") {
      console.warn(`[upsell] pair "${opts.pair.name}" for "${item.title}" ${p ? "is too expensive" : "not found"}; using the engine instead.`);
    }
  }

  // Step up the limit (40% → 60% → 90%) until an add-on not used by another item fits.
  let best: Product | undefined;
  for (const share of SHARE_TIERS) {
    best = rankAddOns(item, pool, share).find((c) => !used.has(c.title));
    if (best) break;
  }
  // Every fitting add-on is already used: repeat the cheapest rather than show none.
  best ??= rankAddOns(item, pool)[0];
  if (!best) return null;
  const aiBlurb = opts.aiPick && opts.aiPick.name === best.title ? opts.aiPick.blurb || null : null;
  return { product: best, blurb: aiBlurb, source: aiBlurb ? "ai" : "rule" };
}
