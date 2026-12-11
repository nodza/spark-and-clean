import type { Booking, BookingStatus, PaymentStatus } from "@/types/booking";
import { hasRugDimensions } from "@/lib/bookingEstimate";
import { bookingRugs } from "@/lib/bookingRugs";
import { APP_TIMEZONE, bookingCalendarDate } from "@/lib/localCalendarDate";

/** Same meaning as the booking wizard when the customer skips size. */
export const MEASURE_ON_PICKUP = "To be measured on pickup";

/** Design-aligned slot labels (Technician Portal.dc.html). */
export function slotTimeLabel(slot: Booking["collectionSlot"]): string {
  return slot === "MORNING" ? "08:00" : "12:00";
}

export function slotWindowLabel(slot: Booking["collectionSlot"]): string {
  return slot === "MORNING" ? "AM window" : "PM window";
}

export type TechStopKind = "collect" | "deliver" | "done" | "next";

export function techStopKind(status: BookingStatus): TechStopKind {
  if (status === "DELIVERED") return "done";
  if (status === "READY") return "deliver";
  if (status === "SCHEDULED" || status === "BOOKED") return "collect";
  return "collect";
}

/** Pill styles from the design TAG map. */
export function techTagClass(kind: TechStopKind): string {
  if (kind === "done") {
    return "border-[#bfe9dc] bg-[#eafaf5] text-[#0a7a63]";
  }
  if (kind === "deliver") {
    return "border-[#c3d3f5] bg-[#e8f0ff] text-[#2c4fa6]";
  }
  return "border-[#f0dc94] bg-[#fff6d6] text-[#8a6b00]";
}

export function techTagLabel(status: BookingStatus, isNext = false): string {
  if (isNext) return "NEXT";
  if (status === "DELIVERED") return "DONE";
  if (status === "READY") return "DELIVER";
  if (status === "COLLECTED") return "COLLECTED";
  if (status === "CLEANING" || status === "DRYING") return "DEPOT";
  return "COLLECT";
}

export function techAccentColor(kind: TechStopKind): string {
  if (kind === "done") return "#0a7a63";
  if (kind === "deliver") return "#2c4fa6";
  return "#ffdc39";
}

/** Long weekday label in en-ZA / Africa/Johannesburg. */
export function formatRouteDate(isoDate: string): string {
  try {
    const day = bookingCalendarDate(isoDate);
    if (!day) return isoDate;
    const [y, m, d] = day.split("-").map(Number);
    const ref = new Date(Date.UTC(y, m - 1, d, 10, 0, 0));
    return new Intl.DateTimeFormat("en-ZA", {
      timeZone: APP_TIMEZONE,
      weekday: "long",
      day: "numeric",
      month: "long",
    })
      .format(ref)
      .toUpperCase();
  } catch {
    return isoDate;
  }
}

/** Compact upcoming date e.g. "Wed, 18 Sep". */
export function formatUpcomingDate(isoDate: string): string {
  try {
    const day = bookingCalendarDate(isoDate);
    if (!day) return isoDate;
    const [y, m, d] = day.split("-").map(Number);
    const ref = new Date(Date.UTC(y, m - 1, d, 10, 0, 0));
    return new Intl.DateTimeFormat("en-ZA", {
      timeZone: APP_TIMEZONE,
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(ref);
  } catch {
    return isoDate;
  }
}

/** SA badge date e.g. "13/01/2026". */
export function formatBadgeDate(isoDate: string): string {
  const day = bookingCalendarDate(isoDate);
  if (!day) return isoDate;
  const [y, m, d] = day.split("-");
  if (!y || !m || !d) return isoDate;
  return `${d}/${m}/${y}`;
}

function formatMeasure(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

export function rugDimensionLabel(
  rug: Pick<Booking["rug"], "widthM" | "lengthM" | "areaSqM">
): string {
  if (!hasRugDimensions(rug.widthM, rug.lengthM)) {
    return MEASURE_ON_PICKUP;
  }

  const width = rug.widthM as number;
  const length = rug.lengthM as number;
  const stored = rug.areaSqM;
  const area =
    typeof stored === "number" && Number.isFinite(stored) && stored > 0
      ? stored
      : width * length;

  return `${formatMeasure(width)}m × ${formatMeasure(length)}m (${formatMeasure(area)} m²)`;
}

type BookingAddOns = Partial<{
  odourRemoval: boolean;
  stainProtection: boolean;
  stainTreatment: boolean;
  fabricProtection: boolean;
}>;

export type AddOnKind = "odour" | "stain";

/** Short names on the technician job page. */
export const TECH_ADD_ON_COPY: Record<AddOnKind, string> = {
  odour: "Odour removal",
  stain: "Stain protection",
};

/** Names used on the booking wizard and the admin booking page. */
export const OPS_ADD_ON_COPY: Record<AddOnKind, string> = {
  odour: "Odour Removal & Hygiene Treatment",
  stain: "Stain Protection Treatment",
};

/** Which add-ons are on, including older stainTreatment / fabricProtection keys. */
export function selectedAddOnKinds(
  addOns: BookingAddOns | null | undefined
): AddOnKind[] {
  if (!addOns) return [];
  const kinds: AddOnKind[] = [];
  if (addOns.odourRemoval || addOns.stainTreatment) kinds.push("odour");
  if (addOns.stainProtection || addOns.fabricProtection) kinds.push("stain");
  return kinds;
}

/** Wizard names, including older stainTreatment / fabricProtection keys. */
export function bookingAddOnLabels(
  addOns: BookingAddOns | null | undefined,
  copy: Record<AddOnKind, string> = TECH_ADD_ON_COPY
): string[] {
  return selectedAddOnKinds(addOns).map((kind) => copy[kind]);
}

/**
 * URLs the technician page can render. blob: links die with the tab that
 * created them, so they must not show up as broken images.
 */
export function isDisplayablePhotoUrl(url: string): boolean {
  const value = url.trim();
  if (!value || value.startsWith("blob:")) return false;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Read-only payment pill. Technicians cannot change this status. */
export function paymentBadgeClass(status: PaymentStatus | string): string {
  if (status === "PAID") {
    return "border-[#bfe9dc] bg-[#eafaf5] text-[#0a7a63]";
  }
  if (status === "DEPOSIT") {
    return "border-[#c3d3f5] bg-[#e8f0ff] text-[#2c4fa6]";
  }
  return "border-[#f6c9c9] bg-[#fdecec] text-[#b33232]";
}

export function rugSummary(booking: Booking): string {
  const lines = bookingRugs(booking);
  if (lines.length <= 1) {
    const rug = lines[0];
    return `${booking.suburb} · ${rug?.type?.trim() || booking.rug.type || "Rug"} · ${rugDimensionLabel(rug ?? booking.rug)}`;
  }
  const rugs = lines
    .map((line) => `${line.type?.trim() || "Rug"} · ${rugDimensionLabel(line)}`)
    .join(", ");
  return `${booking.suburb} · ${rugs}`;
}

const SLOT_ORDER = { MORNING: 0, AFTERNOON: 1 } as const;

export function sortJobsBySlotThenId<T extends Booking>(jobs: T[]): T[] {
  return [...jobs].sort((a, b) => {
    const slot =
      SLOT_ORDER[a.collectionSlot as keyof typeof SLOT_ORDER] -
      SLOT_ORDER[b.collectionSlot as keyof typeof SLOT_ORDER];
    if (slot !== 0) return slot;
    return a.id.localeCompare(b.id);
  });
}
