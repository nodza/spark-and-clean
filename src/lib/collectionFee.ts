import type { BranchContact } from "@/data/branchContacts";
import {
  branchByKey,
  isBranchKey,
  isDriverCollection,
  isDriverDelivery,
  type HandoverFields,
} from "@/lib/handover";
import { distanceKm as kilometresBetween, pickupPosition } from "@/lib/pickupZones";
import { collectionAreaOf } from "@/lib/serviceArea";
import type { Coordinates } from "@/types/booking";

/**
 * Rand per straight-line kilometre for one driver trip.
 * Tapiwa has not confirmed this number. Change only this constant.
 */
export const COLLECTION_FEE_PER_KM_RAND = 10;

export type CollectionFee = {
  branchKey: BranchContact["id"];
  branchArea: string;
  /** One-way kilometres, to one decimal. Zero when no driver trip. */
  distanceKm: number;
  trips: number;
  feeRand: number;
};

export type CollectionFeeInput = HandoverFields & {
  suburb?: string | null;
  city?: string | null;
  coordinates?: Coordinates | null;
};

function roundKm(km: number): number {
  return Math.round(km * 10) / 10;
}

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
 * Each driver trip is charged. Office drop-off and office collect together are free.
 * Kilometres are straight-line from the branch pin to the booking pin, or the suburb centre.
 */
export function quoteCollectionFee(input: CollectionFeeInput): CollectionFee {
  const trips = collectionTripCount(input);
  const branch = feeBranch(input);
  if (trips === 0) {
    return {
      branchKey: branch.id,
      branchArea: branch.area,
      distanceKm: 0,
      trips: 0,
      feeRand: 0,
    };
  }

  const target = pickupPosition({
    suburb: input.suburb?.trim() || branch.area,
    city: input.city?.trim() || branch.serviceCity,
    coordinates: input.coordinates ?? undefined,
  });
  const distanceKm = roundKm(
    kilometresBetween([branch.coordinates.lat, branch.coordinates.lng], target)
  );
  return {
    branchKey: branch.id,
    branchArea: branch.area,
    distanceKm,
    trips,
    feeRand: Math.round(distanceKm * trips * COLLECTION_FEE_PER_KM_RAND),
  };
}

export function collectionFeeSummary(fee: CollectionFee): string {
  if (fee.trips === 0) {
    return "No collection fee. You drop the rug off and collect it from the branch.";
  }
  const trips = fee.trips === 1 ? "1 trip" : `${fee.trips} trips`;
  return `Collection fee · ${fee.distanceKm.toFixed(1)} km from ${fee.branchArea} × ${trips} · R${fee.feeRand}`;
}

/** Absent or invalid means an older booking: do not invent a fee. */
export function storedCollectionFeeRand(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value);
}
