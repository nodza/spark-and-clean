import { bookingRugs } from "@/lib/bookingRugs";
import type { Booking } from "@/types/booking";
import { normalizeUserRole, type AdminTier } from "@/types/user";

/** Strip Mongo internal fields for client responses.
 * Always omit `notes` and field thread — dedicated admin/tech message APIs only.
 */
export function toClientBooking(doc: Record<string, unknown>): Booking {
  const {
    _id,
    __v,
    updatedAt,
    userId,
    notes: _notes,
    fieldMessages: _fieldMessages,
    fieldThreadReadAt: _fieldThreadReadAt,
    collectionConfirmation: _collectionConfirmation,
    deliveryConfirmation: _deliveryConfirmation,
    ...rest
  } = doc;
  const booking = rest as unknown as Booking;
  if (userId != null) {
    booking.userId = String(userId);
  }
  const punchedAt = booking.promotion?.loyaltyPunchedAt as unknown;
  if (punchedAt instanceof Date) {
    booking.promotion = {
      ...booking.promotion,
      loyaltyPunchedAt: punchedAt.toISOString(),
    };
  }
  const measuredAt = booking.measuredQuote?.measuredAt as unknown;
  if (measuredAt instanceof Date && booking.measuredQuote) {
    booking.measuredQuote = {
      ...booking.measuredQuote,
      measuredAt: measuredAt.toISOString(),
    };
  }
  if (updatedAt instanceof Date) {
    booking.updatedAt = updatedAt.toISOString();
  } else if (typeof updatedAt === "string") {
    booking.updatedAt = updatedAt;
  }
  const deactivatedAt = (doc as { deactivatedAt?: unknown }).deactivatedAt;
  if (deactivatedAt instanceof Date) {
    booking.deactivatedAt = deactivatedAt.toISOString();
  } else if (typeof deactivatedAt === "string" && deactivatedAt) {
    booking.deactivatedAt = deactivatedAt;
  } else {
    delete booking.deactivatedAt;
  }
  if (!booking.assignedDriverId) {
    delete booking.assignedDriverId;
  }
  if (!booking.deliveryDriverId) {
    delete booking.deliveryDriverId;
  }
  if (!booking.deliveryDate) {
    delete booking.deliveryDate;
  }
  if (
    booking.deliverySlot !== "MORNING" &&
    booking.deliverySlot !== "AFTERNOON"
  ) {
    delete booking.deliverySlot;
  }
  booking.rugs = bookingRugs(booking);
  return booking;
}

export function toClientDriver(doc: Record<string, unknown>) {
  // Always omit notes — ops notes only via /api/drivers/[id]/notes
  const { _id, __v, createdAt, updatedAt, notes: _notes, ...rest } = doc;
  return rest;
}

/** Never includes passwordHash — strips even if select:+passwordHash was used */
export function toClientUser(doc: Record<string, unknown>) {
  const {
    _id,
    __v,
    passwordHash: _passwordHash,
    createdAt,
    updatedAt,
    emailVerifiedAt,
    disabledAt,
    lastLoginAt,
    role,
    adminTier,
    mustChangePassword,
    ...rest
  } = doc;

  const normalizedRole = normalizeUserRole(role);
  const tier: AdminTier | null =
    normalizedRole === "admin" &&
    (adminTier === "full" || adminTier === "marketing-only")
      ? adminTier
      : null;

  return {
    id: String(_id),
    ...rest,
    role: normalizedRole,
    adminTier: tier,
    emailVerifiedAt:
      emailVerifiedAt instanceof Date
        ? emailVerifiedAt.toISOString()
        : (emailVerifiedAt as string | null | undefined) ?? null,
    disabledAt:
      disabledAt instanceof Date
        ? disabledAt.toISOString()
        : (disabledAt as string | null | undefined) ?? null,
    lastLoginAt:
      lastLoginAt instanceof Date
        ? lastLoginAt.toISOString()
        : lastLoginAt,
    mustChangePassword: mustChangePassword === true,
    createdAt:
      createdAt instanceof Date ? createdAt.toISOString() : createdAt,
    updatedAt:
      updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt,
  };
}
