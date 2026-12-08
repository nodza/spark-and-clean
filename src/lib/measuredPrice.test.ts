import { describe, expect, it } from "vitest";
import { estimateBookingPrice } from "@/lib/bookingEstimate";
import {
  MEASUREMENT_RUG_REQUIRED,
  priceAfterMeasurement,
  priceMeasuredLines,
  withoutPostedPrice,
} from "@/lib/measuredPrice";
import { readMeasuredMeters } from "@/lib/measuredSize";
import { quotedValueRand } from "@/lib/priceFormat";
import {
  applyCoupon,
  estimateQuoteMidpointCents,
} from "@/lib/promotion/applyCoupon";

const measuredAt = "2026-10-28T08:00:00.000Z";

function wizardDue(
  rugType: string,
  addOns: { odourRemoval: boolean; stainProtection: boolean },
  coupon?: { type: "PERCENT" | "FIXED_CENTS"; value: number }
) {
  const estimate = estimateBookingPrice({
    rug: { type: rugType, widthM: 2, lengthM: 3, areaSqM: 6 },
    addOns,
  });
  if (!coupon) {
    return {
      estimate,
      amountDueCents: estimateQuoteMidpointCents(estimate.totalMin, estimate.totalMax),
      discountCents: 0,
      min: estimate.totalMin,
      max: estimate.totalMax,
    };
  }
  const applied = applyCoupon(coupon, estimate.totalMin, estimate.totalMax);
  return {
    estimate,
    amountDueCents: estimateQuoteMidpointCents(applied.estimateMin, applied.estimateMax),
    discountCents: applied.discountCents,
    min: applied.estimateMin,
    max: applied.estimateMax,
  };
}

describe("readMeasuredMeters", () => {
  it("accepts metres and rejects a missing side", () => {
    expect(readMeasuredMeters(2, 3)).toEqual({ ok: true, widthM: 2, lengthM: 3 });
    expect(readMeasuredMeters("2,5", "3")).toEqual({
      ok: true,
      widthM: 2.5,
      lengthM: 3,
    });
    expect(readMeasuredMeters(2, "")).toEqual({
      ok: false,
      error: "Enter both width and length in metres.",
    });
  });
});

describe("priceAfterMeasurement", () => {
  it("prices a skipped-size rug at the wizard total for 2 m × 3 m", () => {
    const addOns = { odourRemoval: false, stainProtection: true };
    const expected = wizardDue("Persian", addOns);
    const priced = priceAfterMeasurement({
      rugType: "Persian",
      addOns,
      widthM: 2,
      lengthM: 3,
      coupon: null,
      amountPaidCents: 0,
      measuredAt,
    });

    expect(priced.ok).toBe(true);
    if (!priced.ok) return;
    expect(priced.write.set.estimatedPriceMin).toBeUndefined();
    expect(priced.write.set.estimatedPriceMax).toBeUndefined();
    expect(priced.write.set["rug.areaSqM"]).toBe(6);
    expect(priced.write.set.paymentStatus).toBe("UNPAID");
    expect(priced.write.set.refundRequired).toBe(false);
    expect(priced.write.set.billing).toEqual({
      currency: "ZAR",
      amountDueCents: expected.amountDueCents,
      amountPaidCents: 0,
    });
    expect(priced.write.set.measuredQuote).toMatchObject({
      estimatedPriceMin: expected.min,
      estimatedPriceMax: expected.max,
      amountDueCents: expected.amountDueCents,
      discountCents: 0,
      measuredAt,
    });
    expect(expected.amountDueCents).toBeGreaterThan(0);
  });

  it("keeps a paid deposit and recalculates status when the size changes", () => {
    const paid = 39_600;
    const priced = priceAfterMeasurement({
      rugType: "Persian",
      addOns: { odourRemoval: false, stainProtection: false },
      widthM: 1,
      lengthM: 1,
      coupon: null,
      amountPaidCents: paid,
      measuredAt,
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) return;
    const billing = priced.write.set.billing as {
      amountDueCents: number;
      amountPaidCents: number;
    };
    expect(billing.amountPaidCents).toBe(paid);
    expect(billing.amountDueCents).toBeLessThan(paid);
    expect(priced.write.set.paymentStatus).toBe("PAID");
    expect(priced.write.set.refundRequired).toBe(true);
  });

  it("stays on deposit when the new price is still above what was paid", () => {
    const paid = 39_600;
    const priced = priceAfterMeasurement({
      rugType: "Persian",
      addOns: { odourRemoval: true, stainProtection: true },
      widthM: 3,
      lengthM: 3,
      coupon: null,
      amountPaidCents: paid,
      measuredAt,
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) return;
    const billing = priced.write.set.billing as { amountDueCents: number };
    expect(billing.amountDueCents).toBeGreaterThan(paid);
    expect(priced.write.set.paymentStatus).toBe("DEPOSIT");
    expect(priced.write.set.refundRequired).toBe(false);
  });

  it("reapplies the booking coupon the same way the wizard does", () => {
    const addOns = { odourRemoval: false, stainProtection: true };
    const coupon = { type: "PERCENT" as const, value: 10 };
    const expected = wizardDue("Persian", addOns, coupon);
    const priced = priceAfterMeasurement({
      rugType: "Persian",
      addOns,
      widthM: 2,
      lengthM: 3,
      coupon: { couponId: "coupon-1", code: "SPARK10", coupon },
      amountPaidCents: 0,
      measuredAt,
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) return;
    expect(priced.write.set["promotion.discountCents"]).toBe(expected.discountCents);
    expect(priced.write.set["promotion.amountDueCents"]).toBe(expected.amountDueCents);
    expect(priced.write.set.couponCode).toBe("SPARK10");
    expect(priced.write.set.billing).toMatchObject({
      amountDueCents: expected.amountDueCents,
    });
    expect(priced.write.unset).toBeUndefined();
    expect(expected.discountCents).toBeGreaterThan(0);
  });

  it("adds a saved collection fee and leaves an older booking without one", () => {
    const addOns = { odourRemoval: false, stainProtection: false };
    const plain = priceAfterMeasurement({
      rugType: "Persian",
      addOns,
      widthM: 2,
      lengthM: 3,
      coupon: null,
      amountPaidCents: 0,
      measuredAt,
    });
    const withFee = priceAfterMeasurement({
      rugType: "Persian",
      addOns,
      widthM: 2,
      lengthM: 3,
      coupon: null,
      amountPaidCents: 0,
      measuredAt,
      collectionFeeRand: 200,
    });
    expect(plain.ok && withFee.ok).toBe(true);
    if (!plain.ok || !withFee.ok) return;
    const plainDue = (plain.write.set.billing as { amountDueCents: number }).amountDueCents;
    expect(withFee.write.set.billing).toMatchObject({ amountDueCents: plainDue + 20_000 });
    expect(withFee.write.set.measuredQuote).toMatchObject({
      estimatedPriceMin:
        (plain.write.set.measuredQuote as { estimatedPriceMin: number }).estimatedPriceMin + 200,
      amountDueCents: plainDue + 20_000,
    });
  });

  it("counts older add-on field names", () => {
    const modern = priceAfterMeasurement({
      rugType: "Kilim",
      addOns: { odourRemoval: true, stainProtection: false },
      widthM: 2,
      lengthM: 3,
      coupon: null,
      amountPaidCents: 0,
      measuredAt,
    });
    const legacy = priceAfterMeasurement({
      rugType: "Kilim",
      addOns: { stainTreatment: true, fabricProtection: false },
      widthM: 2,
      lengthM: 3,
      coupon: null,
      amountPaidCents: 0,
      measuredAt,
    });
    expect(modern.ok && legacy.ok).toBe(true);
    if (!modern.ok || !legacy.ok) return;
    expect(legacy.write.set.billing).toEqual(modern.write.set.billing);
  });
});

describe("priceMeasuredLines", () => {
  const persian = {
    id: "line-a",
    type: "Persian",
    widthM: 2,
    lengthM: 3,
    areaSqM: 6,
    addOns: { odourRemoval: false, stainProtection: false },
    estimatedPriceMin: 720,
    estimatedPriceMax: 864,
  };
  const kilim = {
    id: "line-b",
    type: "Kilim",
    widthM: 1,
    lengthM: 2,
    areaSqM: 2,
    addOns: { odourRemoval: false, stainProtection: false },
    estimatedPriceMin: 160,
    estimatedPriceMax: 192,
  };

  it("reprices the chosen rug and keeps the other rug's quote in the total", () => {
    const priced = priceMeasuredLines({
      lines: [persian, kilim],
      rugId: "line-b",
      widthM: 1,
      lengthM: 1,
      coupon: null,
      amountPaidCents: 0,
      measuredAt,
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) return;

    const kept = estimateBookingPrice({
      rug: { type: "Persian", widthM: 2, lengthM: 3, areaSqM: 6 },
      addOns: persian.addOns,
    });
    const measured = estimateBookingPrice({
      rug: { type: "Kilim", widthM: 1, lengthM: 1, areaSqM: 1 },
      addOns: kilim.addOns,
    });
    expect(priced.write.line).toMatchObject({
      id: "line-b",
      set: {
        widthM: 1,
        lengthM: 1,
        measuredQuote: { estimatedPriceMin: measured.totalMin },
      },
    });
    expect(priced.write.seedRugs?.[0]).toMatchObject({
      id: "line-a",
      widthM: 2,
      estimatedPriceMin: 720,
    });
    expect(priced.write.seedRugs?.[0].measuredQuote).toBeUndefined();
    expect(priced.write.seedRugs?.[1]).toMatchObject({
      id: "line-b",
      widthM: 1,
      lengthM: 1,
      estimatedPriceMin: 160,
      measuredQuote: { estimatedPriceMin: measured.totalMin },
    });
    expect(priced.write.set.rugs).toBeUndefined();
    expect(priced.write.set["rug.widthM"]).toBeUndefined();
    expect(priced.write.set.measuredQuote).toMatchObject({
      estimatedPriceMin: kept.totalMin + measured.totalMin,
      estimatedPriceMax: kept.totalMax + measured.totalMax,
    });
    expect(priced.write.set.billing).toMatchObject({
      amountDueCents: estimateQuoteMidpointCents(
        kept.totalMin + measured.totalMin,
        kept.totalMax + measured.totalMax
      ),
    });
  });

  it("applies the booking coupon once to the summed rugs", () => {
    const coupon = { type: "FIXED_CENTS" as const, value: 5000 };
    const priced = priceMeasuredLines({
      lines: [persian, kilim],
      rugId: "line-a",
      widthM: 2,
      lengthM: 3,
      coupon: { couponId: "coupon-1", code: "TAKE50", coupon },
      amountPaidCents: 0,
      measuredAt,
    });
    expect(priced.ok).toBe(true);
    if (!priced.ok) return;
    const persianQuote = estimateBookingPrice({
      rug: { type: "Persian", widthM: 2, lengthM: 3, areaSqM: 6 },
      addOns: persian.addOns,
    });
    const kilimQuote = estimateBookingPrice({
      rug: { type: "Kilim", widthM: 1, lengthM: 2, areaSqM: 2 },
      addOns: kilim.addOns,
    });
    const once = applyCoupon(
      coupon,
      persianQuote.totalMin + kilimQuote.totalMin,
      persianQuote.totalMax + kilimQuote.totalMax
    );
    expect(priced.write.set["promotion.discountCents"]).toBe(once.discountCents);
    expect(priced.write.set["promotion.amountDueCents"]).toBe(
      estimateQuoteMidpointCents(once.estimateMin, once.estimateMax)
    );
    expect(priced.write.set["rug.widthM"]).toBe(2);
  });

  it("asks for a rug id when the booking has several rugs", () => {
    const priced = priceMeasuredLines({
      lines: [persian, kilim],
      widthM: 1,
      lengthM: 1,
      coupon: null,
      amountPaidCents: 0,
      measuredAt,
    });
    expect(priced).toEqual({ ok: false, error: MEASUREMENT_RUG_REQUIRED });
  });
});

describe("withoutPostedPrice", () => {
  it("keeps the job status and drops a posted price", () => {
    expect(
      withoutPostedPrice({
        status: "COLLECTED",
        "rug.widthM": 2,
        estimatedPriceMin: 1,
        billing: { amountDueCents: 1 },
        "promotion.amountDueCents": 1,
        amountDueCents: 1,
      })
    ).toEqual({
      status: "COLLECTED",
      "rug.widthM": 2,
    });
  });
});

describe("quotedValueRand", () => {
  it("uses the measured quote when the original estimate is still zero", () => {
    expect(
      quotedValueRand({
        estimatedPriceMin: 0,
        estimatedPriceMax: 0,
        measuredQuote: { estimatedPriceMin: 720, estimatedPriceMax: 864 },
      })
    ).toBe(792);
    expect(quotedValueRand({ estimatedPriceMin: 0, estimatedPriceMax: 0 })).toBe(0);
  });
});
