import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Booking } from "@/models/Booking";
import { Driver } from "@/models/Driver";
import { getSession } from "@/lib/session";
import { toClientBooking } from "@/lib/serialize";
import { isHttpError } from "@/lib/adminAuth";
import { technicianOwnsJob, effectiveDeliveryDriverId } from "@/lib/deliverySchedule";
import { bookingRugs } from "@/lib/bookingRugs";
import { everyRugTagged } from "@/lib/fieldStatus";
import {
  parseBookingSignature,
  parseDeliveryConfirmation,
} from "@/lib/bookingSignatures";
import {
  deleteBookingSignature,
  saveBookingSignature,
} from "@/lib/s3BookingSignatures";
import {
  awardDeliveredBooking,
  DeliveryRewardError,
} from "@/lib/bookingDeliveryRewards";
import { notifyAfterBookingUpdate } from "@/lib/email/bookingNotifications";
import type { BookingStatus } from "@/types/booking";

type Params = { params: Promise<{ id: string }> };

function readBody(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function removeUnusedSignature(key: string) {
  try {
    await deleteBookingSignature(key);
  } catch (err) {
    console.error(
      "[api/bookings/confirmation] could not remove unused signature",
      err instanceof Error ? err.message : err
    );
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const session = await getSession();
    if (session?.role !== "technician" || !session.driverProfileId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const driverProfileId = session.driverProfileId.trim();
    if (!driverProfileId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    let body: Record<string, unknown> | null;
    try {
      body = readBody(await request.json());
    } catch {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    if (!body) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const status = body.status;
    if (status !== "COLLECTED" && status !== "DELIVERED") {
      return NextResponse.json({ error: "Invalid stop confirmation." }, { status: 400 });
    }

    const signature = parseBookingSignature(body.signature);
    if (!signature.ok) {
      return NextResponse.json({ error: signature.error }, { status: 400 });
    }

    let deliveryConfirmation:
      | { clientName: string; comments: string }
      | undefined;
    if (status === "DELIVERED") {
      const parsed = parseDeliveryConfirmation({
        confirmed: body.confirmed,
        clientName: body.clientName,
        comments: body.comments,
      });
      if (!parsed.ok) {
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      }
      deliveryConfirmation = parsed;
    }

    const { id } = await params;
    await connectDB();
    const existing = await Booking.findOne({ id }).lean();
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const existingClient = toClientBooking(
      existing as Record<string, unknown>
    );
    const activeDriverId =
      status === "DELIVERED"
        ? effectiveDeliveryDriverId(existingClient)
        : existingClient.assignedDriverId?.trim();
    if (
      !technicianOwnsJob(existingClient, driverProfileId) ||
      activeDriverId !== driverProfileId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (status === "COLLECTED" && !["BOOKED", "SCHEDULED"].includes(existing.status)) {
      return NextResponse.json(
        { error: "This job is not ready for collection." },
        { status: 409 }
      );
    }
    if (status === "DELIVERED" && existing.status !== "READY") {
      return NextResponse.json(
        { error: "This job is not ready for delivery." },
        { status: 409 }
      );
    }
    const rugLines = bookingRugs(existing as Parameters<typeof bookingRugs>[0]);
    if (status === "COLLECTED" && !everyRugTagged(rugLines)) {
      return NextResponse.json(
        {
          error:
            rugLines.length > 1
              ? "Tag every rug before completing collection."
              : "Attach a rug tag before completing collection.",
        },
        { status: 409 }
      );
    }

    const driver = await Driver.findOne({ id: driverProfileId })
      .select({ name: 1 })
      .lean();
    const driverName =
      typeof driver?.name === "string" ? driver.name.trim() : "";
    if (!driverName) {
      return NextResponse.json(
        { error: "Your driver profile must have a name before you can record a signature." },
        { status: 409 }
      );
    }

    const confirmedAt = new Date().toISOString();
    const signatureKey = await saveBookingSignature(signature.image);
    const filter: Record<string, unknown> =
      status === "COLLECTED"
        ? {
            id,
            status: { $in: ["BOOKED", "SCHEDULED"] },
            assignedDriverId: driverProfileId,
          }
        : {
            id,
            status: "READY",
            $or: [
              { deliveryDriverId: driverProfileId },
              {
                deliveryDriverId: { $in: [null, ""] },
                assignedDriverId: driverProfileId,
              },
            ],
          };

    let updated: unknown;
    try {
      let update: Record<string, unknown>;
      if (status === "COLLECTED") {
        update = {
          $set: {
            status: "COLLECTED" satisfies BookingStatus,
            collectionConfirmation: {
              signatureKey,
              driverName,
              confirmedAt,
            },
          },
        };
      } else {
        if (!deliveryConfirmation) {
          throw new Error("Missing validated delivery confirmation");
        }
        update = {
          $set: {
            status: "DELIVERED" satisfies BookingStatus,
            deliveryConfirmation: {
              confirmed: true,
              clientName: deliveryConfirmation.clientName,
              signatureKey,
              confirmedAt,
              comments: deliveryConfirmation.comments,
            },
          },
        };
      }
      updated = await Booking.findOneAndUpdate(filter, update, {
        new: true,
        runValidators: true,
      }).lean();
    } catch (err) {
      await removeUnusedSignature(signatureKey);
      throw err;
    }

    if (!updated) {
      await removeUnusedSignature(signatureKey);
      return NextResponse.json(
        { error: "This job changed while you were recording the signature. Refresh and try again." },
        { status: 409 }
      );
    }

    if (status === "DELIVERED") {
      try {
        const rewards = await awardDeliveredBooking({
          id: String(existing.id),
          userId: existing.userId,
          customer: existing.customer as { email?: unknown } | null | undefined,
          status: String(existing.status),
          signatureKey,
        });
        await notifyAfterBookingUpdate({
          previousStatus: String(existing.status ?? ""),
          booking: toClientBooking(updated as Record<string, unknown>),
          clientUserId: rewards.clientUserId,
          loyaltyUserId: rewards.loyaltyUserId,
        });
      } catch (err) {
        if (err instanceof DeliveryRewardError) {
          return NextResponse.json({ error: err.message }, { status: 409 });
        }
        throw err;
      }
    }

    return NextResponse.json({
      booking: toClientBooking(updated as Record<string, unknown>),
    });
  } catch (err) {
    if (isHttpError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof DeliveryRewardError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    const message =
      err instanceof Error ? err.message : "Failed to save stop confirmation";
    console.error("[api/bookings/confirmation POST]", message);
    return NextResponse.json(
      { error: "Could not save the signature. Try again." },
      { status: 500 }
    );
  }
}
