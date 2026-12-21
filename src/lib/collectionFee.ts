import type { BranchContact } from "@/data/branchContacts";
import {
  branchByKey,
  isBranchKey,
  isDriverCollection,
  isDriverDelivery,
  type HandoverFields,
} from "@/lib/handover";
import { collectionAreaOf } from "@/lib/serviceArea";
import type { Coordinates } from "@/types/booking";

/**
 * Fixed collection fee in rand.
 * Charged once when the company collects the rug, delivers it, or both.
 * Office drop-off and office collect together are free.
 */
export const COLLECTION_FEE_RAND = 250;

export type CollectionFee = {
  branchKey: BranchContact["id"];
  branchArea: string;
  trips: number;
  feeRand: number;
};

export type CollectionFeeInput = HandoverFields & {
  suburb?: string | null;
  city?: string | null;
  coordinates?: Coordinates | null;
};

/** A new quote with no handover is collection and delivery: two trips. */
export function collectionTripCount(booking: HandoverFields): number {
  let trips = 0;
  if (isDriverCollection(booking)) trips += 1;
  if (isDriverDelivery(booking)) trips += 1;
  return trips;
}

function feeBranch(input: CollectionFeeInput): BranchContact {
  if (isBranchKey(input.branchKey)) {
    const chosen = branchByKey(input.branchKey);
    if (chosen) return chosen;
  }
  const area = collectionAreaOf({
    city: input.city ?? "",
    suburb: input.suburb ?? "",
    latitude: input.coordinates?.lat,
    longitude: input.coordinates?.lng,
  });
  const branch = branchByKey(area === "cape-town" ? "cape-town" : "gauteng");
  if (!branch) {
    throw new Error("Branch contacts are missing a service pin.");
  }
  return branch;
}

/**
 * Collection fee for one booking.
 * Any driver trip is the fixed collection fee. Office drop-off and office collect together are free.
 */
export function quoteCollectionFee(input: CollectionFeeInput): CollectionFee {
  const trips = collectionTripCount(input);
  const branch = feeBranch(input);
  return {
    branchKey: branch.id,
    branchArea: branch.area,
    trips,
    feeRand: trips === 0 ? 0 : COLLECTION_FEE_RAND,
  };
}

export function collectionFeeSummary(fee: CollectionFee): string {
  if (fee.trips === 0) {
    return "No collection fee. You drop the rug off and collect it from the branch.";
  }
  return `Collection fee · R${fee.feeRand}`;
}

/** Absent or invalid means an older booking: do not invent a fee. */
export function storedCollectionFeeRand(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value);
}
