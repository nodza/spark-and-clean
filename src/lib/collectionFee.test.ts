import { describe, expect, it } from "vitest";
import {
  COLLECTION_FEE_PER_KM_RAND,
  quoteCollectionFee,
  storedCollectionFeeRand,
} from "@/lib/collectionFee";

const seaPoint = { lat: -33.918, lng: 18.385 };

describe("quoteCollectionFee", () => {
  it("charges nothing when the client drops the rug off and collects it", () => {
    const fee = quoteCollectionFee({
      handoverIn: "dropoff",
      handoverOut: "collect",
      branchKey: "gauteng",
      city: "Gauteng",
      suburb: "Kya Sand",
      coordinates: { lat: -26.1, lng: 28.05 },
    });
    expect(fee.trips).toBe(0);
    expect(fee.distanceKm).toBe(0);
    expect(fee.feeRand).toBe(0);
  });

  it("charges one trip for a driver collection and an office collect", () => {
    const fee = quoteCollectionFee({
      handoverIn: "collection",
      handoverOut: "collect",
      branchKey: "cape-town",
      city: "Cape Town",
      suburb: "Sea Point",
      coordinates: seaPoint,
    });
    expect(fee.branchArea).toBe("Maitland");
    expect(fee.trips).toBe(1);
    expect(fee.distanceKm).toBeGreaterThan(0);
    expect(fee.feeRand).toBe(
      Math.round(fee.distanceKm * COLLECTION_FEE_PER_KM_RAND)
    );
  });

  it("charges two trips when we collect and deliver, including when handover is omitted", () => {
    const address = {
      city: "Cape Town",
      suburb: "Sea Point",
      coordinates: seaPoint,
    };
    const both = quoteCollectionFee({
      handoverIn: "collection",
      handoverOut: "delivery",
      ...address,
    });
    const omitted = quoteCollectionFee(address);
    expect(both.trips).toBe(2);
    expect(omitted.trips).toBe(2);
    expect(both.feeRand).toBe(omitted.feeRand);
    expect(both.feeRand).toBe(
      Math.round(both.distanceKm * 2 * COLLECTION_FEE_PER_KM_RAND)
    );
    expect(both.branchArea).toBe("Maitland");
  });

  it("uses Kya Sand when the address is in Gauteng and no branch was chosen", () => {
    const fee = quoteCollectionFee({
      city: "Sandton",
      suburb: "Sandton",
      coordinates: { lat: -26.1076, lng: 28.0567 },
    });
    expect(fee.branchArea).toBe("Kya Sand");
    expect(fee.trips).toBe(2);
    expect(fee.feeRand).toBeGreaterThan(0);
  });
});

describe("storedCollectionFeeRand", () => {
  it("keeps a saved fee and treats a missing fee as zero", () => {
    expect(storedCollectionFeeRand(248)).toBe(248);
    expect(storedCollectionFeeRand(undefined)).toBe(0);
    expect(storedCollectionFeeRand(0)).toBe(0);
  });
});
