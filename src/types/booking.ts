export type BookingStatus =
  | "BOOKED"
  | "SCHEDULED"
  | "COLLECTED"
  | "CLEANING"
  | "DRYING"
  | "READY"
  | "DELIVERED"
  | "CANCELLED";

export type PaymentStatus = "UNPAID" | "DEPOSIT" | "PAID";

/** Snapshot of cents due/paid — paymentStatus is derived from these. */
export interface BookingBilling {
  currency: string;
  amountDueCents: number;
  amountPaidCents: number;
}

/**
 * Price after a driver measurement or an admin size correction.
 * `estimatedPriceMin` / `estimatedPriceMax` on the booking stay the original quote.
 */
export interface MeasuredQuote {
  estimatedPriceMin: number;
  estimatedPriceMax: number;
  amountDueCents: number;
  discountCents: number;
  /** ISO time of the latest measurement or correction. */
  measuredAt: string;
}

/**
 * E8 promotion snapshot (optional). When amountDueCents is set, the ledger
 * uses it instead of the estimate midpoint. Confirm fills this from a server
 * coupon re-check, not from the client's posted total.
 */
export interface BookingPromotion {
  couponId?: string;
  code?: string;
  discountCents?: number;
  amountDueCents?: number;
  /** ISO time of the one loyalty punch for this booking. */
  loyaltyPunchedAt?: string;
}

export interface CollectionConfirmation {
  driverName: string;
  signedAt: string;
  signatureUrl: string;
}

export interface DeliveryConfirmation {
  confirmed: boolean;
  clientName: string;
  confirmedAt: string;
  comments: string;
  signatureUrl: string;
}

/** Ops-only — never sent on customer/public booking payloads */
export interface InternalNote {
  id: string;
  body: string;
  author: string;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
}

export interface RugDetails {
  type: string; // Persian, Kilim, etc.
  color?: string;
  specialNotes?: string;
  widthM: number | null;
  lengthM: number | null;
  areaSqM: number;
  photos?: string[]; // private S3 keys, or a short-lived view URL in API responses
  labelPhotos?: string[]; // back-of-label / tag photos
  /** Driver photos taken at collection. Separate from client booking photos. */
  collectionPhotos?: string[];
  collectionDamaged?: boolean;
  tagCode?: string;
  assetId?: string;
}

/** Add-ons priced on one rug. The booking coupon is not stored here. */
export interface RugAddOns {
  odourRemoval: boolean;
  stainProtection: boolean;
}

/**
 * One physical rug on a booking.
 * `estimatedPrice*` is this rug's quote before the booking coupon.
 * Payments still use the booking total.
 */
export interface BookingRug {
  /** Stable line id. Legacy rows that only stored `rug` use `rug-1`. */
  id: string;
  type: string;
  color?: string;
  specialNotes?: string;
  widthM: number | null;
  lengthM: number | null;
  areaSqM: number;
  photos?: string[];
  labelPhotos?: string[];
  collectionPhotos?: string[];
  collectionDamaged?: boolean;
  addOns: RugAddOns;
  estimatedPriceMin: number;
  estimatedPriceMax: number;
  /** Set when this rug is measured. Absent until then. */
  measuredQuote?: MeasuredQuote;
  tagCode?: string;
  assetId?: string;
}

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface Booking {
  id: string;
  /** Registered client User id (ObjectId string). Guests omit this. */
  userId?: string;
  customer: Customer;
  suburb: string;
  addressLine1: string;
  city: string;
  /** South African postal code, when the geocoder or the customer supplied one. */
  postalCode?: string;
  coordinates?: Coordinates;
  /** Calendar day `yyyy-MM-dd` (legacy rows may still store ISO timestamps). */
  collectionDate: string;
  /**
   * Driver collection window. Omitted for an office drop-off.
   * Older rows always have this.
   */
  collectionSlot?: "MORNING" | "AFTERNOON";
  /**
   * How the rug reaches the branch. Omitted on older rows, which means collection.
   */
  handoverIn?: "collection" | "dropoff";
  /**
   * How the rug goes home. Omitted on older rows, which means delivery.
   */
  handoverOut?: "delivery" | "collect";
  /** Gauteng (Kya Sand) or Cape Town (Maitland) when either leg is at the branch. */
  branchKey?: "gauteng" | "cape-town";
  /**
   * One-way kilometres used for the collection fee. Absent on older bookings.
   * Zero when both legs are at the branch.
   */
  collectionDistanceKm?: number;
  /** Driver trips charged for the collection fee. 0, 1, or 2. Absent on older bookings. */
  collectionTrips?: number;
  /** Collection fee in whole rands. Absent on older bookings, which stay at the saved price. */
  collectionFeeRand?: number;
  /**
   * Return window once the rug is READY. Optional until ops schedules delivery.
   * Calendar day `yyyy-MM-dd`.
   */
  deliveryDate?: string;
  deliverySlot?: "MORNING" | "AFTERNOON";
  /**
   * Driver who returns the rug. When omitted, the collecting assignedDriverId
   * is used.
   */
  deliveryDriverId?: string;
  /**
   * First rug. Kept in sync with `rugs[0]` so existing screens, tags, and
   * measurement writes keep working. Read the list via `bookingRugs()`.
   */
  rug: RugDetails;
  /**
   * Every rug on this job. API responses always include it.
   * Older documents only have `rug`; those load as a one-item list.
   */
  rugs?: BookingRug[];
  addOns: {
    odourRemoval: boolean;
    stainProtection: boolean;
  };
  estimatedPriceMin: number;
  estimatedPriceMax: number;
  /**
   * Set when a size is saved at collection or corrected by a full admin.
   * The original quote stays on estimatedPriceMin / estimatedPriceMax.
   */
  measuredQuote?: MeasuredQuote;
  /** Admin-only evidence view. Private S3 keys are never sent to API clients. */
  collectionConfirmation?: CollectionConfirmation;
  deliveryConfirmation?: DeliveryConfirmation;
  /**
   * Cash still held is higher than the amount due after a measurement.
   * Ops still need to refund the difference. A refund of the invoice itself
   * does not set this.
   */
  refundRequired?: boolean;
  /** Cents still held above the amount due. */
  refundDueCents?: number;
  /** Kept for older screens. The charged discount is booking.promotion. */
  couponCode?: string;
  /** Ledger snapshot — optional until first succeeded transfer is recorded */
  billing?: BookingBilling;
  /** E8 — when present, amountDueCents overrides estimate midpoint */
  promotion?: BookingPromotion;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  assignedDriverId?: string;
  /**
   * Soft-removed from the active admin list. Distinct from status CANCELLED —
   * original status/price/location stay for analytics.
   */
  deactivatedAt?: string | null;
  technician?: {
    name: string;
    phone?: string;
  };
  /**
   * Computed for ops/tech display only — not stored on the booking.
   * Day-log vehicles for the active stop's driver and date (collection or delivery).
   */
  dayVehicles?: { label: string; plate: string }[];
  /** Standing register bakkie for the active stop's driver (ops/tech display). */
  standingVehicle?: { label: string; plate: string } | null;
  updatedAt?: string;
  createdAt: string;
}

export interface Driver {
  id: string;
  name: string;
  phone: string;
  email?: string;
  /** Current bakkie display from Vehicle.assignedDriverId — not stored on the job. */
  vehicle?: string;
  isActive: boolean;
  city?: string;
}
