"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useDevice } from "./device";

/**
 * Clickpost Profit mode, set by TrackingScreen when the Clickpost Profit feature is selected:
 * - "embedded": the partner-offer card (Claim Offer / Next Offer) sits inside the page;
 * - "overlay":  the offer pops up as a modal over the (blurred) page instead.
 * TrackingPage reads it to decide whether to embed the card.
 */
export type ProfitMode = "off" | "embedded" | "overlay";
export const ProfitContext = createContext<ProfitMode>("off");
export const useProfit = () => useContext(ProfitContext);

type Offer = { title: string; body: string[]; logo: string; logoW: number; logoH: number; name: string };

// Partner offers, grouped by category as in the Clickpost × Falcon mockup's offer picker.
// Logo sizes are the display size (the PNGs are 2x).
const CATEGORIES: { label: string; offers: Offer[] }[] = [
  {
    label: "Travel",
    offers: [
      { name: "Booking.com", title: "Get $25 Booking.com Travel Credit", body: ["Claim a $25 Booking.com Travel Credit after creating or signing into your Booking.com account."], logo: "/offers/booking.png", logoW: 166, logoH: 28 },
      { name: "Expedia", title: "Save up to 30% on your next trip", body: ["Quick escape, quality time. Save up to 30% on your next trip with a Getaway Deal."], logo: "/offers/expedia.png", logoW: 176, logoH: 36 },
    ],
  },
  {
    label: "Entertainment",
    offers: [
      { name: "Paramount+", title: "Enjoy a Free 30-Day Trial of Paramount+", body: ["Enjoy hit series, blockbuster movies, live sports, and must-watch originals all in one place."], logo: "/offers/paramount.png", logoW: 147, logoH: 34 },
      { name: "Disney+", title: "Get Disney+ at 50% Off for 12 Months", body: ["Enjoy 50% off Disney+ for 12 months and explore movies, series, and originals from Disney, Pixar, Marvel, Star Wars, and more."], logo: "/offers/disney.png", logoW: 107, logoH: 58 },
      { name: "Apple Music", title: "You've unlocked a 1-month free trial of Apple Music", body: ["Over 100 million songs and 30,000 playlists, always ad-free."], logo: "/offers/apple-music.png", logoW: 140, logoH: 34 },
      { name: "Amazon Music", title: "Enjoy 3 Months of Amazon Music Unlimited Free", body: ["Unlock a limited time Amazon Music Unlimited trial and enjoy premium listening at no cost for your first 3 months."], logo: "/offers/amazon-music.png", logoW: 172, logoH: 35 },
    ],
  },
  {
    label: "Fitness",
    offers: [
      { name: "Peloton", title: "Your Purchase Unlocked 30 Days Of The Peloton App Free!", body: ["Stream thousands of guided workouts including strength, yoga, cycling, and more."], logo: "/offers/peloton.png", logoW: 137, logoH: 42 },
      { name: "Strava", title: "Unlock 25% Off a Strava Annual Membership", body: ["Save 25% on an annual membership", "Advanced performance insights and training metrics", "Build custom routes and discover new adventures"], logo: "/offers/strava.png", logoW: 135, logoH: 32 },
      { name: "Garmin", title: "Get Up to 20% Off Garmin Accessories Today.", body: ["Add performance-enhancing accessories now and unlock special savings."], logo: "/offers/garmin.png", logoW: 175, logoH: 25 },
      { name: "Whoop", title: "Enjoy 1 month free + exclusive WHOOP membership savings", body: ["Start with a complimentary month, plus preferred pricing on your membership."], logo: "/offers/whoop.png", logoW: 137, logoH: 22 },
    ],
  },
  {
    label: "Wellness",
    offers: [
      { name: "Calm", title: "Your purchase Unlocked 30 days of Calm Premium Free!", body: ["Experience Calm Premium with full access to the entire library."], logo: "/offers/calm.png", logoW: 101, logoH: 38 },
      { name: "Headspace", title: "Get 40% off Headspace Annual Membership", body: ["Unlock guided meditations, sleep support, and focus tools with a discounted annual plan."], logo: "/offers/headspace.png", logoW: 176, logoH: 36 },
    ],
  },
  {
    label: "Beauty",
    offers: [
      { name: "LaserAway", title: "Claim our 70% off LaserAway hair removal", body: ["Fall is the smartest to start!", "Limited time offer!"], logo: "/offers/laseraway.png", logoW: 163, logoH: 31 },
      { name: "Sephora", title: "Enjoy 15% Off + FREE Sephora Beauty Gift", body: ["Unlock a limited time Sephora offer with savings plus a curated sample gift on your next order."], logo: "/offers/sephora.png", logoW: 167, logoH: 21 },
      { name: "Ulta", title: "Get $10 Off Your Next Ulta Purchase", body: ["Enjoy a limited saving on your next beauty restock across your favorite brands."], logo: "/offers/ulta.png", logoW: 119, logoH: 48 },
    ],
  },
  {
    label: "Fashion",
    offers: [
      { name: "Alo", title: "Save 20% off your next Alo order", body: ["Enjoy a refined saving on your next Alo selection, designed to complement your everyday essentials."], logo: "/offers/alo.png", logoW: 104, logoH: 72 },
    ],
  },
  {
    label: "Food & Delivery",
    offers: [
      { name: "HelloFresh", title: "Enjoy 10 Free Meals with HelloFresh", body: ["10 free meals applied across eligible boxes", "Fresh ingredients and easy to follow recipes", "Flexible plans with the ability to skip or cancel anytime"], logo: "/offers/hellofresh.png", logoW: 124, logoH: 41 },
      { name: "Uber Eats", title: "Get $15 Off Your First Uber Eats Order", body: ["Unlock a welcome offer on your first eligible Uber Eats order and have your favorites delivered for less."], logo: "/offers/uber-eats.png", logoW: 175, logoH: 29 },
    ],
  },
];

const OFFERS = CATEGORIES.flatMap((c) => c.offers);
const START = OFFERS.findIndex((o) => o.name === "Apple Music");
const SELECTED = "#f76e4a";

/** Categorised partner list opened by "Next Offer"; the current offer is highlighted. */
function OfferPicker({
  current,
  onPick,
  onClose,
  compact,
}: {
  current: number;
  onPick: (i: number) => void;
  onClose: () => void;
  compact: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);

  // Open scrolled to the current offer (scroll only the list, not the page).
  useEffect(() => {
    const list = listRef.current;
    const sel = list?.querySelector<HTMLElement>("[data-selected=true]");
    if (list && sel) list.scrollTop = sel.offsetTop - list.clientHeight / 2 + sel.offsetHeight / 2;
  }, []);

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      {/* Click-away layer */}
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: "-50%" }}
        animate={{ opacity: 1, scale: 1, y: "-50%" }}
        exit={{ opacity: 0, scale: 0.96, y: "-50%" }}
        transition={{ duration: 0.16, ease: "easeOut" }}
        className={`absolute z-50 overflow-hidden rounded-xl bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.28)] ring-1 ring-black/5 ${
          compact ? "inset-x-2 top-1/2 h-[420px]" : "top-1/2 h-[480px] w-[360px]"
        }`}
        style={compact ? undefined : { left: "calc(50% + 2px)" }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-2 z-10 flex size-7 items-center justify-center rounded-full bg-[#b5b5b5] text-white transition-colors hover:bg-[#9e9e9e]"
        >
          <X className="size-3.5" strokeWidth={2.5} />
        </button>
        <div ref={listRef} className="relative h-full overflow-y-auto py-8 pl-3 pr-8">
          {CATEGORIES.map((c, ci) => (
            <div key={c.label} className={ci ? "mt-5" : ""}>
              <p className="px-4 pb-3 text-[12px] font-bold uppercase tracking-[0.6px] text-[#1f1f1f]">{c.label}</p>
              <div className="flex flex-col gap-2">
                {c.offers.map((o) => {
                  const idx = OFFERS.indexOf(o);
                  const on = idx === current;
                  return (
                    <button
                      key={o.name}
                      type="button"
                      data-selected={on}
                      onClick={() => onPick(idx)}
                      className={`w-full px-4 py-[9.6px] text-left text-[14px] transition-colors ${
                        on ? "text-white" : "bg-[#f6f3ef] text-[#2b2b2b] hover:bg-[#ece7e0]"
                      }`}
                      style={on ? { background: SELECTED } : undefined}
                    >
                      {o.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </motion.div>
    </>
  );
}

/** Partner offer card: headline, copy, logo, Claim Offer + Next Offer, "Powered by ClickPost". */
export function OfferCard({ className = "" }: { className?: string }) {
  const [i, setI] = useState(START < 0 ? 0 : START);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [claimed, setClaimed] = useState<Set<number>>(() => new Set());
  const isClaimed = claimed.has(i);
  const mobile = useDevice() === "mobile";
  // Phone: smaller logo so the copy keeps its width.
  const k = mobile ? 0.6 : 1;
  // The app's Inter is loaded via next/font under a generated name, so use its CSS variable.
  const inter = { fontFamily: "var(--font-inter), Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif" };

  return (
    <div
      id="profit-offer"
      className={`relative scroll-mt-24 rounded-xl border border-border bg-white px-6 pb-4 pt-6 shadow-soft-md ${
        pickerOpen ? "z-30" : ""
      } ${className}`}
      style={inter}
    >
      {/* Every offer is stacked in the same grid cell and only the active one is shown, so the
          block always takes the height of the tallest offer and never jumps when switching. */}
      <div className="grid overflow-hidden">
        {OFFERS.map((o, n) => (
          <div
            key={o.name}
            aria-hidden={n !== i}
            className={`col-start-1 row-start-1 flex items-start transition-all duration-300 ease-out ${
              k < 1 ? "gap-3" : "gap-6"
            } ${n === i ? "translate-x-0 opacity-100" : "pointer-events-none invisible translate-x-3 opacity-0"}`}
          >
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-bold leading-snug tracking-[-0.01em] text-black">{o.title}</p>
              {o.body.length === 1 ? (
                <p className="mt-2 text-[14px] leading-relaxed text-black/70">{o.body[0]}</p>
              ) : (
                <ul className="mt-2 list-disc pl-5 text-[14px] leading-relaxed text-black/70">
                  {/* Phone: first two bullets only, so the 3-bullet offers don't set a tall
                      fixed height for every offer (the card is sized to the tallest one). */}
                  {(mobile ? o.body.slice(0, 2) : o.body).map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              )}
              <a href="#" onClick={(e) => e.preventDefault()} className="mt-1 inline-block text-[12px] text-black/60 underline underline-offset-2">
                Terms &amp; Conditions
              </a>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={o.logo}
              alt={o.name}
              width={o.logoW}
              height={o.logoH}
              className="mt-2 shrink-0 object-contain"
              style={{ width: o.logoW * k, height: o.logoH * k }}
            />
          </div>
        ))}
      </div>

      <div className="mt-5 flex items-center gap-6">
        <button
          type="button"
          onClick={() => setClaimed((s) => new Set(s).add(i))}
          className={`h-[43px] ${mobile ? "flex-1" : "w-[240px] max-w-[55%]"} rounded-md bg-[#1a1a1a] text-[14px] font-semibold text-white transition-colors hover:bg-black`}
        >
          {isClaimed ? "Offer Claimed ✓" : "Claim Offer"}
        </button>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="text-[14px] text-black/80 underline underline-offset-2 hover:text-black"
        >
          Next Offer
        </button>
      </div>

      <p className="mt-4 text-right text-[12px] text-black/60">
        Powered by <span className="font-bold text-black/80">ClickPost</span>
        <span className="mx-1.5 text-black/30">|</span>
        <a href="#" onClick={(e) => e.preventDefault()} className="underline underline-offset-2">
          Privacy Policy
        </a>
      </p>

      <AnimatePresence>
        {pickerOpen && (
          <OfferPicker
            current={i}
            compact={mobile}
            onPick={(n) => {
              setI(n);
              setPickerOpen(false);
            }}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// Overlay artwork from the mockup: `side` is the tall photo beside the desktop modal (with a
// wide `logo` above the copy); `banner` is the mobile header image (logo baked in).
// Files live in public/offers/overlay/<slug>-{logo,side,banner}.webp.
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const OVERLAY_ART_INDEX: Record<string, { desktop?: true; mobile?: true }> = {
  "alo": { desktop: true, mobile: true },
  "amazon-music": { desktop: true, mobile: true },
  "apple-music": { desktop: true, mobile: true },
  "booking-com": { desktop: true, mobile: true },
  "calm": { desktop: true, mobile: true },
  "disney": { desktop: true, mobile: true },
  "expedia": { desktop: true, mobile: true },
  "garmin": { desktop: true, mobile: true },
  "headspace": { desktop: true, mobile: true },
  "hellofresh": { desktop: true },
  "laseraway": { desktop: true, mobile: true },
  "paramount": { desktop: true, mobile: true },
  "peloton": { desktop: true, mobile: true },
  "sephora": { desktop: true, mobile: true },
  "strava": { desktop: true, mobile: true },
  "uber-eats": { desktop: true },
  "ulta": { desktop: true, mobile: true },
  "whoop": { desktop: true, mobile: true },
};
const OVERLAY_ART: Record<string, { desktop?: true; mobile?: true }> = OVERLAY_ART_INDEX;
const overlayOffers = (mobile: boolean) =>
  OFFERS.filter((o) => (mobile ? OVERLAY_ART[slug(o.name)]?.mobile : OVERLAY_ART[slug(o.name)]?.desktop));

/**
 * Overlay mode: the partner offer as a pop-up over the blurred tracking page (desktop: copy +
 * tall photo on the right; mobile: banner image on top). Fills its positioned parent.
 */
export function OfferOverlay({ onClose }: { onClose: () => void }) {
  const mobile = useDevice() === "mobile";
  const list = overlayOffers(mobile);
  // Start on Apple Music when it has art; "No, Thanks" moves on to the next partner.
  const [i, setI] = useState(() => Math.max(0, list.findIndex((o) => o.name === "Apple Music")));
  const [claimed, setClaimed] = useState(false);
  const o = list[i % Math.max(1, list.length)];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!o) return null;
  const s = slug(o.name);
  const font = { fontFamily: "var(--font-inter), Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif" };
  const next = () => {
    setClaimed(false);
    setI((n) => (n + 1) % list.length);
  };

  const close = (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className="absolute right-3 top-3 z-10 flex size-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-colors hover:bg-black/60"
    >
      <X className="size-4" strokeWidth={2.5} />
    </button>
  );

  const copy = (
    <>
      <p className={`font-bold leading-[1.2] tracking-[-0.02em] text-black ${mobile ? "text-[22px]" : "text-[24px]"}`}>
        {o.title}
      </p>
      {o.body.length === 1 ? (
        <p className="mt-2 text-[14px] leading-normal text-black/75">{o.body[0]}</p>
      ) : (
        <ul className="mt-2 list-disc pl-5 text-[14px] leading-normal text-black/75">
          {o.body.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      <a href="#" onClick={(e) => e.preventDefault()} className="mt-2 inline-block text-[12px] text-black/60 underline underline-offset-2">
        Terms &amp; Conditions
      </a>
      <div className="mt-8 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setClaimed(true)}
          className={`h-12 ${mobile ? "flex-1" : "flex-[2]"} rounded-full bg-[#006daa] text-[16px] font-semibold text-white shadow-[2px_2px_4px_rgba(0,0,0,0.15)] transition-colors hover:bg-[#005b8e]`}
        >
          {claimed ? "Offer Claimed ✓" : "Claim Offer"}
        </button>
        <button
          type="button"
          onClick={next}
          className="h-12 flex-1 rounded-full border border-black/10 bg-white text-[16px] text-[#5e5e5e] shadow-[2px_2px_4px_rgba(0,0,0,0.15)] transition-colors hover:bg-neutral-50"
        >
          No, Thanks
        </button>
      </div>
      <p className="mt-5 text-center text-[12px] text-black/60">
        Powered by <span className="font-bold">Falcon</span>
        <span className="mx-1.5">|</span>
        <a href="#" onClick={(e) => e.preventDefault()} className="underline underline-offset-2">
          Privacy Policy
        </a>
      </p>
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[4px]"
      style={font}
      onClick={onClose}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={o.name}
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -8 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          onClick={(e) => e.stopPropagation()}
          className={
            mobile
              ? "relative w-full max-w-[393px] overflow-hidden rounded-[24px] bg-white shadow-2xl"
              : "relative flex w-[600px] max-w-full overflow-hidden rounded-[24px] bg-white shadow-2xl"
          }
        >
          {mobile ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/offers/overlay/${s}-banner.webp`} alt={o.name} className="block h-[116px] w-full object-cover" />
              {close}
              <div className="relative -mt-6 rounded-t-[24px] bg-white px-6 pb-6 pt-7">{copy}</div>
            </>
          ) : (
            <>
              <div className="min-w-0 flex-1 px-6 pb-6 pt-6">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/offers/overlay/${s}-logo.webp`} alt={o.name} className="mx-auto mb-4 block h-10 w-[180px] object-contain" />
                {copy}
              </div>
              <div className="relative w-[174px] shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/offers/overlay/${s}-side.webp`} alt="" className="absolute inset-0 size-full object-cover" />
                {close}
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}
