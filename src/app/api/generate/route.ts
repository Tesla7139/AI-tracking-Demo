import { NextResponse } from "next/server";
import {
  aiEnabled,
  generateCityFacts,
  generateBrandFacts,
  generateHeroCopy,
  generateItemTips,
  recommendUpsells,
  type UpsellCandidates,
} from "@/lib/ai";

export const runtime = "nodejs";
export const maxDuration = 30;

type GenResult = {
  enabled: boolean;
  cityFacts: string[] | null;
  brandFacts: string[] | null;
  upsells: Awaited<ReturnType<typeof recommendUpsells>>;
  itemTips: Awaited<ReturnType<typeof generateItemTips>>;
  heroCopy: Awaited<ReturnType<typeof generateHeroCopy>>;
};

// In-memory cache so demoing the same store repeatedly costs ONE set of calls, not
// one per page load. Keyed by the inputs that affect the output; 24h TTL.
const CACHE = new Map<string, { exp: number; data: GenResult }>();
const TTL_MS = 24 * 60 * 60 * 1000;

// AI-generated content for the tracking page: city fun facts, brand "did you know",
// and per-item upsell recommendations. Returns nulls (client uses static fallbacks)
// until OPENAI_API_KEY is set.
export async function POST(req: Request) {
  let body: {
    brandName?: string;
    description?: string | null;
    city?: string;
    country?: string;
    orderedTitles?: string[];
    catalogTitles?: string[];
    upsellCandidates?: UpsellCandidates;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  if (!aiEnabled()) {
    return NextResponse.json({
      enabled: false,
      cityFacts: null,
      brandFacts: null,
      upsells: null,
      itemTips: null,
      heroCopy: null,
    });
  }

  const { brandName, description, city, country, orderedTitles, catalogTitles, upsellCandidates } = body;

  // Serve from cache when the same brand/city/order was already generated.
  const cacheKey = JSON.stringify({ brandName, city, country, orderedTitles, upsellCandidates });
  const hit = CACHE.get(cacheKey);
  if (hit && hit.exp > Date.now()) {
    return NextResponse.json(hit.data);
  }

  const [cityFacts, brandFacts, upsells, itemTips, heroCopy] = await Promise.all([
    city ? generateCityFacts(city, country || "") : Promise.resolve(null),
    brandName ? generateBrandFacts(brandName, description) : Promise.resolve(null),
    upsellCandidates?.some((it) => it.candidates.length)
      ? recommendUpsells(upsellCandidates)
      : Promise.resolve(null),
    orderedTitles?.length
      ? generateItemTips(brandName || "", orderedTitles)
      : Promise.resolve(null),
    brandName ? generateHeroCopy(brandName, catalogTitles || []) : Promise.resolve(null),
  ]);

  const data: GenResult = { enabled: true, cityFacts, brandFacts, upsells, itemTips, heroCopy };

  // Only cache a result that actually produced something, so a transient failure
  // (breaker tripped → all nulls) isn't cached and can be retried later.
  if (cityFacts || brandFacts || upsells || itemTips || heroCopy) {
    CACHE.set(cacheKey, { exp: Date.now() + TTL_MS, data });
  }

  return NextResponse.json(data);
}
