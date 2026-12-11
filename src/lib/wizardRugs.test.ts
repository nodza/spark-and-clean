import { describe, expect, it } from "vitest";
import { estimateBookingPrice } from "@/lib/bookingEstimate";
import {
  emptyWizardRug,
  patchWizardRug,
  quoteWizardRugs,
  type WizardRug,
} from "@/lib/wizardRugs";

function rug(overrides: Partial<WizardRug>): WizardRug {
  return {
    id: "line",
    type: "Persian",
    color: "",
    specialNotes: "",
    widthM: 2,
    lengthM: 3,
    areaSqM: 6,
    photos: [],
    labelPhotos: [],
    addOns: { odourRemoval: false, stainProtection: false },
    ...overrides,
  };
}

describe("patchWizardRug", () => {
  it("keeps colour and notes when switching rugs", () => {
    const first = patchWizardRug(emptyWizardRug(), {
      rug: { type: "Persian", color: "Blue", specialNotes: "Fringe" },
    });
    expect(first).toMatchObject({
      type: "Persian",
      color: "Blue",
      specialNotes: "Fringe",
    });
    const second = patchWizardRug(emptyWizardRug(), {
      rug: { type: "Kilim", color: "Red", specialNotes: "Stain" },
    });
    expect(second).toMatchObject({
      type: "Kilim",
      color: "Red",
      specialNotes: "Stain",
    });
    expect(first.color).toBe("Blue");
    expect(first.specialNotes).toBe("Fringe");
  });

  it("keeps each rug's photos when another rug is patched", () => {
    const first = patchWizardRug(emptyWizardRug(), {
      rug: {
        type: "Persian",
        photos: ["bookings/tmp/a.jpg"],
        labelPhotos: ["bookings/tmp/a-label.jpg"],
      },
    });
    const second = patchWizardRug(emptyWizardRug(), {
      rug: {
        type: "Kilim",
        photos: ["bookings/tmp/b.jpg"],
        labelPhotos: [],
      },
    });
    const firstAgain = patchWizardRug(first, {
      rug: { color: "Navy" },
    });
    expect(firstAgain.photos).toEqual(["bookings/tmp/a.jpg"]);
    expect(firstAgain.labelPhotos).toEqual(["bookings/tmp/a-label.jpg"]);
    expect(second.photos).toEqual(["bookings/tmp/b.jpg"]);
    expect(second.labelPhotos).toEqual([]);
  });
});

describe("quoteWizardRugs", () => {
  it("prices each rug and sums the booking", () => {
    const persian = rug({ id: "a" });
    const kilim = rug({
      id: "b",
      type: "Kilim",
      widthM: 1,
      lengthM: 2,
      areaSqM: 2,
      addOns: { odourRemoval: true, stainProtection: false },
    });
    const quoted = quoteWizardRugs([persian, kilim]);
    const persianPrice = estimateBookingPrice({
      rug: persian,
      addOns: persian.addOns,
    });
    const kilimPrice = estimateBookingPrice({
      rug: kilim,
      addOns: kilim.addOns,
    });
    expect(quoted.lines.map((line) => line.totalMin)).toEqual([
      persianPrice.totalMin,
      kilimPrice.totalMin,
    ]);
    expect(quoted.totalMin).toBe(persianPrice.totalMin + kilimPrice.totalMin);
    expect(quoted.dimensionsSkipped).toBe(false);
  });

  it("marks the booking unpriced when any rug has no size", () => {
    const quoted = quoteWizardRugs([
      rug({ id: "a" }),
      rug({ id: "b", widthM: null, lengthM: null, areaSqM: 0 }),
    ]);
    expect(quoted.lines[1].dimensionsSkipped).toBe(true);
    expect(quoted.dimensionsSkipped).toBe(true);
  });
});
