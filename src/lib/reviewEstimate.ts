import { estimateQuoteMidpointCents } from "@/lib/promotion/applyCoupon";

export type ReviewEstimateLine = {
  totalMin: number;
  totalMax: number;
  dimensionsSkipped: boolean;
};

export type ReviewEstimateInput = {
  lines: ReviewEstimateLine[];
  /** Discounted cleaning bounds stored after a coupon. Ignored when there is no discount. */
  discountedMin: number | null;
  discountedMax: number | null;
  discountCents: number;
  couponCode: string | null;
  feeRand: number;
};

export type ReviewEstimate = {
  pending: boolean;
  cleaningMin: number;
  cleaningMax: number;
  /** Rands taken off the middle of the cleaning price. */
  discountRand: number;
  couponCode: string | null;
  /** Cleaning bounds after the offer. Same as cleaning when there is no offer. */
  afterMin: number;
  afterMax: number;
  feeRand: number;
  /** Cleaning after the offer, plus the driver fee. */
  totalMin: number;
  totalMax: number;
  /** Middle of the estimate. This is the figure the rows add up to. */
  amountDueRand: number;
};

function wholeRand(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value);
}

function midpointRand(min: number, max: number): number {
  return Math.round(estimateQuoteMidpointCents(min, max) / 100);
}

/**
 * Review ledger for one booking.
 *
 * The coupon is taken off the middle of the cleaning range, then the driver
 * fee is added. Amount due is that middle, so the rows add:
 * middle(cleaning) − discount + fee = amount due.
 */
export function buildReviewEstimate(input: ReviewEstimateInput): ReviewEstimate {
  const feeRand = wholeRand(input.feeRand);
  const code = input.couponCode?.trim() || null;
  const pending =
    input.lines.length === 0 ||
    input.lines.some((line) => line.dimensionsSkipped || line.totalMin <= 0);

  if (pending) {
    return {
      pending: true,
      cleaningMin: 0,
      cleaningMax: 0,
      discountRand: 0,
      couponCode: null,
      afterMin: 0,
      afterMax: 0,
      feeRand,
      totalMin: feeRand,
      totalMax: feeRand,
      amountDueRand: feeRand,
    };
  }

  const cleaningMin = input.lines.reduce((sum, line) => sum + wholeRand(line.totalMin), 0);
  const cleaningMax = input.lines.reduce((sum, line) => sum + wholeRand(line.totalMax), 0);
  const storedAfter =
    code &&
    input.discountCents > 0 &&
    typeof input.discountedMin === "number" &&
    typeof input.discountedMax === "number" &&
    input.discountedMin >= 0 &&
    input.discountedMax >= input.discountedMin;

  const afterMin = storedAfter ? wholeRand(input.discountedMin!) : cleaningMin;
  const afterMax = storedAfter ? wholeRand(input.discountedMax!) : cleaningMax;
  const discountRand = Math.max(0, midpointRand(cleaningMin, cleaningMax) - midpointRand(afterMin, afterMax));
  const totalMin = afterMin + feeRand;
  const totalMax = afterMax + feeRand;

  return {
    pending: false,
    cleaningMin,
    cleaningMax,
    discountRand,
    couponCode: discountRand > 0 ? code : null,
    afterMin,
    afterMax,
    feeRand,
    totalMin,
    totalMax,
    amountDueRand: midpointRand(totalMin, totalMax),
  };
}
