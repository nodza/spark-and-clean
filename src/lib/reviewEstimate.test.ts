import { describe, expect, it } from "vitest";
import { applyCoupon, estimateQuoteMidpointCents } from "@/lib/promotion/applyCoupon";
import { buildReviewEstimate } from "@/lib/reviewEstimate";

function due(quote: ReturnType<typeof buildReviewEstimate>): number {
  const middle = Math.round(
    estimateQuoteMidpointCents(quote.cleaningMin, quote.cleaningMax) / 100
  );
  return middle - quote.discountRand + quote.feeRand;
}

describe("buildReviewEstimate", () => {
  it("adds the driver fee to both ends and charges the middle", () => {
    const quote = buildReviewEstimate({
      lines: [{ totalMin: 960, totalMax: 1152, dimensionsSkipped: false }],
      discountedMin: null,
      discountedMax: null,
      discountCents: 0,
      couponCode: null,
      feeRand: 228,
    });

    expect(quote.pending).toBe(false);
    expect(quote.totalMin).toBe(1188);
    expect(quote.totalMax).toBe(1380);
    expect(quote.amountDueRand).toBe(1284);
    expect(quote.amountDueRand).toBe(due(quote));
    expect(quote.amountDueRand).toBe(Math.round((quote.totalMin + quote.totalMax) / 2));
  });

  it("takes the coupon off the middle, then adds the driver fee", () => {
    const applied = applyCoupon({ type: "PERCENT", value: 10 }, 909, 1091);
    const quote = buildReviewEstimate({
      lines: [{ totalMin: 909, totalMax: 1091, dimensionsSkipped: false }],
      discountedMin: applied.estimateMin,
      discountedMax: applied.estimateMax,
      discountCents: applied.discountCents,
      couponCode: "SPARK10",
      feeRand: 228,
    });

    expect(quote.discountRand).toBe(100);
    expect(quote.couponCode).toBe("SPARK10");
    expect(quote.afterMin).toBe(818);
    expect(quote.afterMax).toBe(982);
    expect(quote.totalMin).toBe(1046);
    expect(quote.totalMax).toBe(1210);
    expect(quote.amountDueRand).toBe(1128);
    expect(quote.amountDueRand).toBe(due(quote));
  });

  it("sums every rug before the offer", () => {
    const lines = [
      { totalMin: 400, totalMax: 500, dimensionsSkipped: false },
      { totalMin: 560, totalMax: 652, dimensionsSkipped: false },
    ];
    const applied = applyCoupon({ type: "FIXED_CENTS", value: 5000 }, 960, 1152);
    const quote = buildReviewEstimate({
      lines,
      discountedMin: applied.estimateMin,
      discountedMax: applied.estimateMax,
      discountCents: applied.discountCents,
      couponCode: "SAVE50",
      feeRand: 0,
    });

    expect(quote.cleaningMin).toBe(960);
    expect(quote.cleaningMax).toBe(1152);
    expect(quote.discountRand).toBe(50);
    expect(quote.feeRand).toBe(0);
    expect(quote.amountDueRand).toBe(due(quote));
  });

  it("does not invent a cleaning total when a rug still needs measuring", () => {
    const quote = buildReviewEstimate({
      lines: [{ totalMin: 0, totalMax: 0, dimensionsSkipped: true }],
      discountedMin: 0,
      discountedMax: 0,
      discountCents: 0,
      couponCode: null,
      feeRand: 80,
    });

    expect(quote.pending).toBe(true);
    expect(quote.discountRand).toBe(0);
    expect(quote.feeRand).toBe(80);
    expect(quote.amountDueRand).toBe(80);
  });
});
