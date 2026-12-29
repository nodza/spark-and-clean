import { isBookingSignatureKey } from "@/lib/bookingSignatures";
import { presignBookingSignatureGet } from "@/lib/s3BookingSignatures";
import type { SessionUser } from "@/lib/sessionJwt";
import type { Booking } from "@/types/booking";

type StoredSignature = {
  signatureKey?: unknown;
  driverName?: unknown;
  clientName?: unknown;
  confirmedAt?: unknown;
  comments?: unknown;
  confirmed?: unknown;
};

function asStoredSignature(value: unknown): StoredSignature | null {
  return value && typeof value === "object"
    ? (value as StoredSignature)
    : null;
}

/** Only full admins receive expiring signature links; keys never enter API payloads. */
export async function bookingSignaturesForSession(
  booking: Booking,
  source: {
    collectionConfirmation?: unknown;
    deliveryConfirmation?: unknown;
  },
  session: SessionUser | null
): Promise<Booking> {
  if (session?.role !== "admin" || session.adminTier !== "full") {
    return booking;
  }

  const collection = asStoredSignature(source.collectionConfirmation);
  const delivery = asStoredSignature(source.deliveryConfirmation);

  const [collectionSignatureUrl, deliverySignatureUrl] = await Promise.all([
    signatureUrl(collection?.signatureKey),
    signatureUrl(delivery?.signatureKey),
  ]);

  const next = { ...booking };
  if (collection && collectionSignatureUrl) {
    next.collectionConfirmation = {
      driverName: stringValue(collection.driverName),
      signedAt: stringValue(collection.confirmedAt),
      signatureUrl: collectionSignatureUrl,
    };
  }
  if (delivery && deliverySignatureUrl) {
    next.deliveryConfirmation = {
      confirmed: delivery.confirmed === true,
      clientName: stringValue(delivery.clientName),
      confirmedAt: stringValue(delivery.confirmedAt),
      comments: stringValue(delivery.comments),
      signatureUrl: deliverySignatureUrl,
    };
  }
  return next;
}

async function signatureUrl(value: unknown): Promise<string | null> {
  if (value == null) return null;
  if (!isBookingSignatureKey(value)) {
    throw new Error("Invalid booking signature key stored on booking");
  }
  return presignBookingSignatureGet(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}
