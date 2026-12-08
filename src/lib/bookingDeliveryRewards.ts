import { Booking } from "@/models/Booking";
import { deliveryClientId, punchOnce } from "@/lib/promotion/loyalty";
import { creditReferrerOnce } from "@/lib/referral";
import {
  deleteBookingSignature,
} from "@/lib/s3BookingSignatures";
import { isBookingSignatureKey } from "@/lib/bookingSignatures";

export class DeliveryRewardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeliveryRewardError";
  }
}

type DeliveredBooking = {
  id: string;
  userId?: unknown;
  customer?: { email?: unknown } | null;
  status: string;
  /** Private signature object to remove if punch rolls the delivery back. */
  signatureKey?: string | null;
};

async function rollbackDelivery(booking: DeliveredBooking) {
  await Booking.updateOne(
    { id: booking.id, status: "DELIVERED" },
    {
      $set: { status: booking.status },
      $unset: { deliveryConfirmation: "" },
    }
  );
  const key =
    typeof booking.signatureKey === "string" ? booking.signatureKey.trim() : "";
  if (!key || !isBookingSignatureKey(key)) return;
  try {
    await deleteBookingSignature(key);
  } catch (err) {
    console.error(
      "[booking-delivery] could not remove signature after punch rollback",
      err instanceof Error ? err.message : err
    );
  }
}

/** Apply the existing one-time loyalty/referral effects after a delivery. */
export async function awardDeliveredBooking(
  booking: DeliveredBooking
): Promise<{ clientUserId: string | null; loyaltyUserId: string | null }> {
  const ownerId = await deliveryClientId({
    id: booking.id,
    userId: booking.userId,
    email: booking.customer?.email,
  });
  const delivered = {
    id: booking.id,
    userId: ownerId ?? booking.userId,
  };
  let punched = false;
  try {
    punched = await punchOnce(delivered);
  } catch (err) {
    console.error(
      "[booking-delivery] loyalty punch",
      err instanceof Error ? err.message : err
    );
    await rollbackDelivery(booking);
    throw new DeliveryRewardError(
      "Delivery could not be finished because loyalty punches failed. The stop was reopened — ask the client to sign again."
    );
  }
  try {
    await creditReferrerOnce(delivered);
  } catch (err) {
    console.error("[booking-delivery] referral credit", err);
  }

  return {
    clientUserId: ownerId,
    loyaltyUserId: punched ? ownerId : null,
  };
}
