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

/** True when every title word `c` shares with `item` is also shared by `pick`. */
function noCloserToItem(item: Product, c: Product, pick: Product): boolean {
  const itemWords = new Set(titleWords(item.title));
  const pickWords = new Set(titleWords(pick.title));
  return titleWords(c.title).every((w) => !itemWords.has(w) || pickWords.has(w));
}

/**
 * Quick relatedness guess used until the AI has judged the pairing: 0 when the add-on
 * shares a title word with the item ("Hair Topper" / "Hair Perfume"), 1 for a generic
 * accessory (strap, case, socks…), 2 for anything else.
 */
export function relatedness(item: Product, addOn: Product): number {
  if (sameKind(item, addOn)) return 0;
  return ACCESSORY_TITLE.test(addOn.title) ? 1 : 2;
}

/** Add-ons within `share` of `item`'s price: most related first, then cheapest. */
export function rankAddOns(item: Product, pool: Product[], share: number = MAX_SHARE): Product[] {
  const ok = pool.filter((c) => c.id !== item.id && c.title !== item.title && isAffordableAddOn(item, c, share));
  return ok.sort((a, b) => relatedness(item, a) - relatedness(item, b) || ceilingPrice(a) - ceilingPrice(b));
}

export type UpsellChoice = { product: Product; blurb: string | null; source: "pair" | "ai" | "rule" };

/**
 * Choose the add-on for one ordered item, in this order:
 * 1. the hand-picked pair, when it fits the loosest price limit;
 * 2. the AI's pick, which judges whether the product actually goes with the item.
 *    It must still pass the price rule. If another item already shows it, an
 *    unused sibling of the same kind is used, else it repeats (a related repeat
 *    beats an unrelated product). An AI
 *    answer of "nothing related" (name null) means no upsell;
 * 3. until the AI has answered: the most related add-on by title words, cheapest
 *    first, trying each limit in SHARE_TIERS in turn.
 * `aiPick` undefined means the AI hasn't answered (or is off); null name means "none".
 */
export function chooseUpsell(
  item: Product,
  pool: Product[],
  used: Set<string>,
  opts: {
    pair?: { name: string; blurb: string } | null;
    aiPick?: { name: string | null; blurb: string };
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

  if (opts.aiPick) {
    const name = opts.aiPick.name;
    if (name === null) return null; // the AI found nothing in the store that goes with it
    const p = byName(name);
    if (p && p.title !== item.title && isAffordableAddOn(item, p)) {
      // Already shown under another item: prefer an unused sibling of the same kind
      // (another colour of the same straps, the matching case for another model).
      // It may not be closer to the ordered item than the pick is (a necklace set
      // sharing "earring" with the picked earrings is still another necklace).
      const sibling = used.has(p.title)
        ? rankAddOns(item, pool).find((c) => !used.has(c.title) && sameKind(c, p) && noCloserToItem(item, c, p))
        : undefined;
      return { product: sibling ?? p, blurb: opts.aiPick.blurb || null, source: "ai" };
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
  return { product: best, blurb: null, source: "rule" };
}
