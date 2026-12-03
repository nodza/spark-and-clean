import { Booking } from "@/models/Booking";
import { deliveryClientId, punchOnce } from "@/lib/promotion/loyalty";
import { creditReferrerOnce } from "@/lib/referral";

type DeliveredBooking = {
  id: string;
  userId?: unknown;
  customer?: { email?: unknown } | null;
  status: string;
};

/** Apply the existing one-time loyalty/referral effects after a delivery. */
export async function awardDeliveredBooking(
  booking: DeliveredBooking
): Promise<void> {
  const ownerId = await deliveryClientId({
    id: booking.id,
    userId: booking.userId,
    email: booking.customer?.email,
  });
  const delivered = {
    id: booking.id,
    userId: ownerId ?? booking.userId,
  };
  try {
    await punchOnce(delivered);
  } catch (err) {
    await Booking.updateOne(
      { id: booking.id, status: "DELIVERED" },
      { $set: { status: booking.status } }
    );
    throw err;
  }
  try {
    await creditReferrerOnce(delivered);
  } catch (err) {
    console.error("[booking-delivery] referral credit", err);
  }
}
