import { describe, expect, it } from "vitest";
import type { Booking } from "@/types/booking";
import {
  MEASURE_ON_PICKUP,
  OPS_ADD_ON_COPY,
  bookingAddOnLabels,
  isDisplayablePhotoUrl,
  paymentBadgeClass,
  rugDimensionLabel,
  rugSummary,
  techTagLabel,
} from "@/lib/techUi";

describe("rugDimensionLabel", () => {
  it("never prints null dimensions", () => {
    const label = rugDimensionLabel({
      widthM: null,
      lengthM: null,
      areaSqM: 0,
    });
    expect(label).toBe(MEASURE_ON_PICKUP);
    expect(label.toLowerCase()).not.toContain("null");
  });

  it("includes width, length, and area when both dimensions exist", () => {
    expect(
      rugDimensionLabel({ widthM: 2, lengthM: 3, areaSqM: 6 })
    ).toBe("2m × 3m (6 m²)");
  });

  it("falls back to width times length when area is missing", () => {
    expect(
      rugDimensionLabel({ widthM: 1.5, lengthM: 2, areaSqM: 0 })
    ).toBe("1.5m × 2m (3 m²)");
  });
});

describe("bookingAddOnLabels", () => {
  it("uses the booking names, including legacy keys", () => {
    expect(
      bookingAddOnLabels({ odourRemoval: true, stainProtection: false })
    ).toEqual(["Odour removal"]);
    expect(
      bookingAddOnLabels({ stainTreatment: true, fabricProtection: true })
    ).toEqual(["Odour removal", "Stain protection"]);
  });

  it("returns nothing when no add-on was selected", () => {
    expect(
      bookingAddOnLabels({ odourRemoval: false, stainProtection: false })
    ).toEqual([]);
  });

  it("uses the longer ops names from the same selection", () => {
    expect(
      bookingAddOnLabels(
        { odourRemoval: true, stainProtection: true },
        OPS_ADD_ON_COPY
      )
    ).toEqual([
      "Odour Removal & Hygiene Treatment",
      "Stain Protection Treatment",
    ]);
  });
});

describe("isDisplayablePhotoUrl", () => {
  it("keeps http(s) and app paths", () => {
    expect(isDisplayablePhotoUrl("https://cdn.example/rug.jpg")).toBe(true);
    expect(isDisplayablePhotoUrl("/uploads/rug.jpg")).toBe(true);
  });

  it("drops blob urls and blank values", () => {
    expect(isDisplayablePhotoUrl("blob:http://localhost:3000/abc")).toBe(false);
    expect(isDisplayablePhotoUrl("  ")).toBe(false);
    expect(isDisplayablePhotoUrl("not a url")).toBe(false);
  });
});

describe("rugSummary", () => {
  it("uses measure-on-pickup copy when size was skipped", () => {
    const booking = {
      suburb: "Sea Point",
      rug: { type: "Persian", widthM: null, lengthM: null, areaSqM: 0 },
    } as Booking;
    expect(rugSummary(booking)).toBe(
      `Sea Point · Persian · ${MEASURE_ON_PICKUP}`
    );
  });

  it("lists every rug type and size for multi-rug jobs", () => {
    const booking = {
      suburb: "Sea Point",
      rug: { type: "Persian", widthM: 2, lengthM: 3, areaSqM: 6 },
      rugs: [
        {
          id: "rug-1",
          type: "Persian",
          widthM: 2,
          lengthM: 3,
          areaSqM: 6,
          addOns: { odourRemoval: false, stainProtection: false },
          estimatedPriceMin: 100,
          estimatedPriceMax: 120,
        },
        {
          id: "rug-2",
          type: "Kilim",
          widthM: null,
          lengthM: null,
          areaSqM: 0,
          addOns: { odourRemoval: true, stainProtection: false },
          estimatedPriceMin: 80,
          estimatedPriceMax: 96,
        },
      ],
    } as Booking;
    expect(rugSummary(booking)).toBe(
      `Sea Point · Persian · 2m × 3m (6 m²), Kilim · ${MEASURE_ON_PICKUP}`
    );
  });
});

describe("techTagLabel", () => {
  it("shows a collected stop as collected", () => {
    expect(techTagLabel("COLLECTED")).toBe("COLLECTED");
    expect(techTagLabel("CLEANING")).toBe("DEPOT");
    expect(techTagLabel("DELIVERED")).toBe("DONE");
  });
});

describe("paymentBadgeClass", () => {
  it("styles each read-only payment state", () => {
    expect(paymentBadgeClass("UNPAID")).toContain("bg-");
    expect(paymentBadgeClass("DEPOSIT")).not.toBe(paymentBadgeClass("PAID"));
    expect(paymentBadgeClass("PAID")).toContain("text-");
  });
});
