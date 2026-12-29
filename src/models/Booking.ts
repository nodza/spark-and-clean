import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import {
  BOOKING_STATUSES,
  PAYMENT_STATUSES,
} from "@/lib/bookingPatchFields";
import { MAX_NOTE_LEN } from "@/lib/internalNotes";
import { MAX_FIELD_MESSAGE_LEN } from "@/lib/fieldMessages";
import {
  MAX_RUG_COLOR_LEN,
  MAX_RUG_SPECIAL_NOTES_LEN,
} from "@/lib/bookingFieldLimits";

const CustomerSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
  },
  { _id: false }
);

const RugSchema = new Schema(
  {
    type: { type: String, required: true, trim: true },
    color: { type: String, trim: true, maxlength: MAX_RUG_COLOR_LEN },
    specialNotes: {
      type: String,
      trim: true,
      maxlength: MAX_RUG_SPECIAL_NOTES_LEN,
    },
    widthM: { type: Number, default: null },
    lengthM: { type: Number, default: null },
    areaSqM: { type: Number, required: true },
    photos: { type: [String], default: [] },
    labelPhotos: { type: [String], default: [] },
    collectionPhotos: { type: [String], default: [] },
    collectionDamaged: { type: Boolean, default: false },
    tagCode: { type: String, trim: true },
    assetId: { type: Schema.Types.ObjectId, ref: "RugAsset" },
  },
  { _id: false }
);

const CoordinatesSchema = new Schema(
  {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
  },
  { _id: false }
);

const InternalNoteSchema = new Schema(
  {
    id: { type: String, required: true },
    body: { type: String, required: true, trim: true, maxlength: MAX_NOTE_LEN },
    author: { type: String, required: true, trim: true },
    createdAt: { type: String, required: true },
  },
  { _id: false }
);

/**
 * Field channel (tech ↔ ops). Separate from ops-only `notes` so Internal notes
 * stay hidden from the van without a visibleToDriver flag on every note.
 */
const FieldMessageSchema = new Schema(
  {
    id: { type: String, required: true },
    authorRole: {
      type: String,
      enum: ["admin", "technician"],
      required: true,
    },
    authorName: { type: String, required: true, trim: true },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: MAX_FIELD_MESSAGE_LEN,
    },
    createdAt: { type: String, required: true },
  },
  { _id: false }
);

const CollectionConfirmationSchema = new Schema(
  {
    signatureKey: { type: String, required: true },
    driverName: { type: String, required: true, trim: true },
    confirmedAt: { type: String, required: true },
  },
  { _id: false }
);

const DeliveryConfirmationSchema = new Schema(
  {
    confirmed: { type: Boolean, required: true },
    clientName: { type: String, required: true, trim: true },
    signatureKey: { type: String, required: true },
    confirmedAt: { type: String, required: true },
    comments: { type: String, trim: true, maxlength: 1000, default: "" },
  },
  { _id: false }
);

const AddOnsSchema = new Schema(
  {
    odourRemoval: { type: Boolean, default: false },
    stainProtection: { type: Boolean, default: false },
    /** Older bookings stored these names for the same two add-ons. */
    stainTreatment: { type: Boolean, default: false },
    fabricProtection: { type: Boolean, default: false },
  },
  { _id: false }
);

/**
 * Final quote after the rug is measured. The booking's estimatedPriceMin/Max
 * stay the original wizard quote.
 */
const MeasuredQuoteSchema = new Schema(
  {
    estimatedPriceMin: { type: Number, required: true, min: 0 },
    estimatedPriceMax: { type: Number, required: true, min: 0 },
    amountDueCents: { type: Number, required: true, min: 0 },
    discountCents: { type: Number, required: true, min: 0, default: 0 },
    measuredAt: { type: String, required: true },
  },
  { _id: false }
);

/**
 * One rug line. `id` is the stable line id (not a Mongo _id).
 * Booking-level `rug` stays the first line until every reader uses `rugs`.
 */
const BookingRugSchema = new Schema(
  {
    id: { type: String, required: true, trim: true },
    type: { type: String, required: true, trim: true },
    color: { type: String, trim: true, maxlength: MAX_RUG_COLOR_LEN },
    specialNotes: {
      type: String,
      trim: true,
      maxlength: MAX_RUG_SPECIAL_NOTES_LEN,
    },
    widthM: { type: Number, default: null },
    lengthM: { type: Number, default: null },
    areaSqM: { type: Number, required: true, min: 0 },
    photos: { type: [String], default: [] },
    labelPhotos: { type: [String], default: [] },
    collectionPhotos: { type: [String], default: [] },
    collectionDamaged: { type: Boolean, default: false },
    addOns: { type: AddOnsSchema, default: () => ({}) },
    estimatedPriceMin: { type: Number, required: true, min: 0 },
    estimatedPriceMax: { type: Number, required: true, min: 0 },
    measuredQuote: { type: MeasuredQuoteSchema },
    tagCode: { type: String, trim: true },
    assetId: { type: Schema.Types.ObjectId, ref: "RugAsset" },
  },
  { _id: false }
);

/** Cents snapshot for the payment ledger (E7). No checkout UI in this story. */
const BillingSchema = new Schema(
  {
    currency: { type: String, required: true, trim: true, default: "ZAR" },
    amountDueCents: { type: Number, required: true, min: 0 },
    amountPaidCents: { type: Number, required: true, min: 0, default: 0 },
  },
  { _id: false }
);

/**
 * E8 promotion snapshot (optional). Ledger reads amountDueCents when present.
 * Written on confirm from a server coupon re-check, and again when a measured
 * size is priced. Do not rename couponCode.
 */
const PromotionSchema = new Schema(
  {
    couponId: { type: String, trim: true },
    code: { type: String, trim: true },
    discountCents: { type: Number, min: 0 },
    amountDueCents: { type: Number, min: 0 },
    /** Set the first time a delivered booking awards a loyalty punch. */
    loyaltyPunchedAt: { type: Date },
  },
  { _id: false }
);

const BookingSchema = new Schema(
  {
    /** Business booking reference, e.g. SC-2025-0001 */
    id: { type: String, required: true, unique: true, index: true },
    /**
     * Registered client User._id. Guests keep denormalised customer.email only.
     */
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      index: true,
      sparse: true,
    },
    customer: { type: CustomerSchema, required: true },
    suburb: { type: String, required: true, trim: true },
    addressLine1: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true, index: true },
    postalCode: { type: String, trim: true, maxlength: 12 },
    coordinates: { type: CoordinatesSchema },
    collectionDate: { type: String, required: true },
    /**
     * Driver collection window. Absent when the client drops the rug at a branch.
     * Older bookings always have a slot.
     */
    collectionSlot: {
      type: String,
      enum: ["MORNING", "AFTERNOON"],
    },
    /** Absent means a driver collects. `dropoff` is office drop-off. */
    handoverIn: {
      type: String,
      enum: ["collection", "dropoff"],
      default: "collection",
    },
    /** Absent means a driver delivers. `collect` is office collect. */
    handoverOut: {
      type: String,
      enum: ["delivery", "collect"],
      default: "delivery",
    },
    /** `gauteng` (Kya Sand) or `cape-town` (Maitland) when a leg is at the branch. */
    branchKey: {
      type: String,
      enum: ["gauteng", "cape-town"],
    },
    /** One-way kilometres from older per-kilometre fees. Absent on new bookings. */
    collectionDistanceKm: { type: Number, min: 0 },
    /** Driver trips on the booking. Absent on older bookings. */
    collectionTrips: { type: Number, min: 0, max: 2 },
    /** Collection fee in whole rands. Absent on older bookings. */
    collectionFeeRand: { type: Number, min: 0 },
    /** Return day once READY — optional until ops schedules delivery. */
    deliveryDate: { type: String, trim: true },
    deliverySlot: {
      type: String,
      enum: ["MORNING", "AFTERNOON"],
    },
    /** Return driver; when omitted, assignedDriverId is used. */
    deliveryDriverId: { type: String, trim: true, index: true, sparse: true },
    /** First rug. Writers still update this until they take a rug id. */
    rug: { type: RugSchema, required: true },
    /** All rugs. Absent on rows saved before the list existed. */
    rugs: { type: [BookingRugSchema], default: undefined },
    addOns: { type: AddOnsSchema, default: () => ({}) },
    estimatedPriceMin: { type: Number, required: true },
    estimatedPriceMax: { type: Number, required: true },
    measuredQuote: { type: MeasuredQuoteSchema },
    /** Cash still held is above the amount due — ops refund the difference. */
    refundRequired: { type: Boolean, default: false },
    /** Cents still held above the amount due. Zero when nothing is owed back. */
    refundDueCents: { type: Number, min: 0, default: 0 },
    couponCode: { type: String, trim: true },
    billing: { type: BillingSchema },
    promotion: { type: PromotionSchema },
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      default: "BOOKED",
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: "UNPAID",
      index: true,
    },
    assignedDriverId: { type: String, trim: true, index: true, sparse: true },
    /**
     * Soft-removed from the active admin list. Distinct from status CANCELLED —
     * keeps contact, price, location, and original status for analytics.
     */
    deactivatedAt: { type: Date, default: null, index: true },
    /** Ops-only internal notes — never exposed on public booking APIs */
    notes: { type: [InternalNoteSchema], default: [] },
    /** Tech ↔ ops field thread — never on customer/public booking payloads */
    fieldMessages: { type: [FieldMessageSchema], default: [] },
    /** When the assigned driver last opened the field thread (inbox unread). */
    fieldThreadReadAt: { type: String, default: null },
    /** Private S3 signature evidence; response URLs are signed for full admins only. */
    collectionConfirmation: { type: CollectionConfirmationSchema },
    deliveryConfirmation: { type: DeliveryConfirmationSchema },
    createdAt: { type: String, required: true },
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
    collection: "bookings",
  }
);

BookingSchema.index({ "customer.email": 1, status: 1 });
BookingSchema.index({ "rug.tagCode": 1 }, { sparse: true });
BookingSchema.index({ "rugs.tagCode": 1 }, { sparse: true });
BookingSchema.index({ status: 1, deliveryDate: 1 });

export type BookingDocument = InferSchemaType<typeof BookingSchema> & {
  _id: Schema.Types.ObjectId;
};

// Hot reload can keep a stale schema without fieldMessages — strip + re-register.
if (models.Booking) {
  delete models.Booking;
}

export const Booking: Model<BookingDocument> = model<BookingDocument>(
  "Booking",
  BookingSchema
);
