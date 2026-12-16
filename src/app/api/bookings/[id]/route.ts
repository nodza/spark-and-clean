import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Booking } from "@/models/Booking";
import { Driver } from "@/models/Driver";
import { User } from "@/models/User";
import { getSession } from "@/lib/session";
import { toClientBooking } from "@/lib/serialize";
import { bookingSignaturesForSession } from "@/lib/bookingSignatureAccess";
import { isBookingSignatureKey } from "@/lib/bookingSignatures";
import { statusAfterDriverAssign } from "@/lib/bookingAssignment";
import {
  isBookingStatus,
  isPaymentStatus,
} from "@/lib/bookingPatchFields";
import { isAssignableDriverPair } from "@/lib/assignableDriver";
import {
  isHttpError,
  requireFullAdminSession,
} from "@/lib/adminAuth";
import { isClientRole, isFullAccount } from "@/types/user";
import { PASSWORD_CHANGE_REQUIRED_MESSAGE } from "@/lib/accessControl";
import type { BookingStatus } from "@/types/booking";
import { bookingRugs } from "@/lib/bookingRugs";
import {
  everyRugTagged,
  isVanCollectStatus,
  technicianFieldUpdate,
} from "@/lib/fieldStatus";
import {
  MAX_RUG_COLOR_LEN,
  MAX_RUG_SPECIAL_NOTES_LEN,
} from "@/lib/bookingFieldLimits";
import { COLLECTION_PHOTO_MAX } from "@/lib/collectionPhotos";
import { parseRugPhotoKeys } from "@/lib/rugPhotos";
import { commitMeasuredSize } from "@/lib/measuredPrice";
import { clientOwnsBooking } from "@/lib/payments/checkoutAccess";
import { healInvoiceSettlement } from "@/lib/payments/ledger";
import { rugPhotosForSession } from "@/lib/rugPhotoAccess";
import {
  awardDeliveredBooking,
  DeliveryRewardError,
} from "@/lib/bookingDeliveryRewards";
import { notifyAfterBookingUpdate } from "@/lib/email/bookingNotifications";
import { isOfficeCollect } from "@/lib/handover";
import { notifyDriverAssigned } from "@/lib/email/staffNotifications";
import {
  effectiveDeliveryDriverId,
  hasDeliverySchedule,
  isDeliveryStop,
  sanitizeDeliverySchedulePatch,
  technicianOwnsJob,
} from "@/lib/deliverySchedule";
import { listDayVehiclesForDriver } from "@/lib/vehicleDay";
import { vehiclesByDriverId } from "@/lib/vehicleStore";
import type { Booking as ClientBooking } from "@/types/booking";

type Params = { params: Promise<{ id: string }> };

const TECHNICIAN_PHONE_STATUSES = new Set<BookingStatus>([
  "COLLECTED",
  "CLEANING",
  "DRYING",
  "READY",
  "DELIVERED",
]);

/**
 * Staff phone stays off a public tracking link until the rug is collected,
 * unless the signed-in client owns the booking.
 */
function canShareTechnicianPhone(
  session: Awaited<ReturnType<typeof getSession>>,
  booking: { status: BookingStatus; userId?: string; customer: { email: string } }
): boolean {
  if (session?.role === "admin" || session?.role === "technician") return true;
  if (clientOwnsBooking(session, booking)) return true;
  return TECHNICIAN_PHONE_STATUSES.has(booking.status);
}

/** Name and phone for the customer. Other driver fields stay off this payload. */
async function customerTechnician(driverId?: string) {
  const id = driverId?.trim();
  if (!id) return null;
  const driver = await Driver.findOne({ id }).select({ name: 1, phone: 1 }).lean();
  if (!driver || typeof driver.name !== "string") return null;
  const name = driver.name.trim();
  if (!name) return null;
  const phone = typeof driver.phone === "string" ? driver.phone.trim() : "";
  return phone ? { name, phone } : { name };
}

function canSeeJobVehicles(
  session: Awaited<ReturnType<typeof getSession>>
): boolean {
  if (session?.role === "technician") return true;
  return session?.role === "admin" && session.adminTier === "full";
}

/** Day-log bakkies for the active stop date, else standing register — display only. */
async function withJobVehicles(
  booking: ClientBooking,
  session: Awaited<ReturnType<typeof getSession>>
): Promise<ClientBooking> {
  if (!canSeeJobVehicles(session)) return booking;
  const deliveryLeg =
    isDeliveryStop(booking.status) && hasDeliverySchedule(booking);
  const driverId = deliveryLeg
    ? effectiveDeliveryDriverId(booking)
    : booking.assignedDriverId?.trim();
  if (!driverId) {
    return { ...booking, dayVehicles: [], standingVehicle: null };
  }
  const serviceDate = deliveryLeg
    ? booking.deliveryDate
    : booking.collectionDate;
  try {
    const [dayVehicles, standingMap] = await Promise.all([
      listDayVehiclesForDriver(driverId, serviceDate),
      vehiclesByDriverId([driverId]),
    ]);
    return {
      ...booking,
      dayVehicles,
      standingVehicle: standingMap.get(driverId) ?? null,
    };
  } catch (err) {
    console.error("[api/bookings] job vehicles", err);
    return { ...booking, dayVehicles: [], standingVehicle: null };
  }
}

/**
 * Public tracking by booking reference (the ID is the capability).
 * A signed-in full client may only open their own bookings.
 */
export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await params;
    const session = await getSession();

    await connectDB();
    try {
      await healInvoiceSettlement(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "invoice heal failed";
      console.error("[api/bookings GET] invoice heal", message);
    }
    const doc = await Booking.findOne({ id }).lean();
    if (!doc) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const booking = toClientBooking(doc as Record<string, unknown>);

    if (isFullAccount(session) && isClientRole(session.role)) {
      const emailMatch =
        booking.customer.email.toLowerCase() === session.email.toLowerCase();
      const ownerMatch = booking.userId === session.id;
      if (!emailMatch && !ownerMatch) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    if (session?.role === "technician") {
      if (!technicianOwnsJob(booking, session.driverProfileId)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    if (session?.role === "admin" && session.mustChangePassword) {
      return NextResponse.json(
        { error: PASSWORD_CHANGE_REQUIRED_MESSAGE },
        { status: 403 }
      );
    }

    if (session?.role === "admin" && session.adminTier === "marketing-only") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const withVehicles = await rugPhotosForSession(
      await withJobVehicles(booking, session),
      session
    );
    const withSignatures = await bookingSignaturesForSession(
      withVehicles,
      doc,
      session
    );
    const technician = await customerTechnician(withSignatures.assignedDriverId);
    const sharedTechnician =
      technician?.phone &&
      !canShareTechnicianPhone(session, {
        status: withSignatures.status,
        userId: withSignatures.userId,
        customer: withSignatures.customer,
      })
        ? { name: technician.name }
        : technician;
    return NextResponse.json(
      sharedTechnician
        ? { ...withSignatures, technician: sharedTechnician }
        : withSignatures
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch booking";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * Persist status / paymentStatus / assignedDriverId / delivery schedule
 * (null / omit via $unset).
 *
 * Assign rule: first assign from BOOKED may set SCHEDULED; later statuses keep
 * their status. Full admin for depot moves and delivery scheduling.
 * Technicians may only (BOOKED|SCHEDULED) → COLLECTED or READY → DELIVERED on
 * their own job, and cannot collect until a rug tag is attached. They correct
 * width and length on the scheduled job (that save reprices the booking). Once
 * the rug is collected, a technician cannot change the size. Technicians cannot
 * send a price. A full admin can mark collected without a tag. Later size
 * corrections go through the admin measurement route.
 */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const { id } = await params;
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const wantsStatus = body.status !== undefined && body.status !== null;
    const wantsPayment =
      body.paymentStatus !== undefined && body.paymentStatus !== null;
    const wantsAssign = Object.prototype.hasOwnProperty.call(
      body,
      "assignedDriverId"
    );
    const wantsDelivery =
      Object.prototype.hasOwnProperty.call(body, "deliveryDate") ||
      Object.prototype.hasOwnProperty.call(body, "deliverySlot") ||
      Object.prototype.hasOwnProperty.call(body, "deliveryDriverId");
    const wantsPickupDetails =
      Object.prototype.hasOwnProperty.call(body, "rugColor") ||
      Object.prototype.hasOwnProperty.call(body, "specialNotes") ||
      Object.prototype.hasOwnProperty.call(body, "collectionPhotos");

    if (
      !wantsStatus &&
      !wantsPayment &&
      !wantsAssign &&
      !wantsDelivery &&
      !wantsPickupDetails
    ) {
      return NextResponse.json({ error: "No updates provided" }, { status: 400 });
    }

    if (session.role === "client") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (session.role === "technician") {
      if (wantsPayment || wantsAssign || wantsDelivery) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (!session.driverProfileId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } else if (wantsPickupDetails) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    } else if (session.role === "admin") {
      requireFullAdminSession(session);
    } else {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (wantsStatus && !isBookingStatus(body.status)) {
      return NextResponse.json(
        { error: "Invalid status" },
        { status: 400 }
      );
    }
    if (wantsPayment && !isPaymentStatus(body.paymentStatus)) {
      return NextResponse.json(
        { error: "Invalid paymentStatus" },
        { status: 400 }
      );
    }

    await connectDB();
    const existing = await Booking.findOne({ id }).lean();
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const existingClient = toClientBooking(existing as Record<string, unknown>);
    if (session.role === "technician") {
      if (!technicianOwnsJob(existingClient, session.driverProfileId)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (wantsPickupDetails && !isVanCollectStatus(existingClient.status)) {
        return NextResponse.json(
          { error: "Rug details can only be updated before collection." },
          { status: 409 }
        );
      }
    }

    let deliveryPatch: ReturnType<typeof sanitizeDeliverySchedulePatch> | null =
      null;
    if (wantsDelivery) {
      deliveryPatch = sanitizeDeliverySchedulePatch(body);
      if (!deliveryPatch.ok) {
        return NextResponse.json(
          { error: deliveryPatch.error },
          { status: 400 }
        );
      }
      if (existingClient.status !== "READY") {
        return NextResponse.json(
          { error: "Schedule delivery once the rug is READY." },
          { status: 409 }
        );
      }
      if (isOfficeCollect(existingClient)) {
        return NextResponse.json(
          { error: "This rug is collected from the branch. It does not need a delivery driver." },
          { status: 409 }
        );
      }
    }

    const existingRug = existing.rug as
      | { widthM?: unknown; lengthM?: unknown; tagCode?: unknown }
      | null
      | undefined;
    const rugLines = bookingRugs(existing as Parameters<typeof bookingRugs>[0]);
    const rugsTagged = everyRugTagged(rugLines);
    const collectionConfirmation = existing.collectionConfirmation as
      | { signatureKey?: unknown; driverName?: unknown; confirmedAt?: unknown }
      | null
      | undefined;
    const deliveryConfirmation = existing.deliveryConfirmation as
      | {
          confirmed?: unknown;
          clientName?: unknown;
          signatureKey?: unknown;
          confirmedAt?: unknown;
        }
      | null
      | undefined;
    const collectionDriverName =
      typeof collectionConfirmation?.driverName === "string"
        ? collectionConfirmation.driverName.trim()
        : "";
    const collectionConfirmedAt =
      typeof collectionConfirmation?.confirmedAt === "string"
        ? collectionConfirmation.confirmedAt
        : "";
    const deliveryClientName =
      typeof deliveryConfirmation?.clientName === "string"
        ? deliveryConfirmation.clientName.trim()
        : "";
    const deliveryConfirmedAt =
      typeof deliveryConfirmation?.confirmedAt === "string"
        ? deliveryConfirmation.confirmedAt
        : "";
    if (
      wantsStatus &&
      body.status === "COLLECTED" &&
      (!isBookingSignatureKey(collectionConfirmation?.signatureKey) ||
        !collectionDriverName ||
        !collectionConfirmedAt ||
        Number.isNaN(Date.parse(collectionConfirmedAt)))
    ) {
      return NextResponse.json(
        { error: "Record the client's collection signature before completing collection." },
        { status: 409 }
      );
    }
    if (
      wantsStatus &&
      body.status === "DELIVERED" &&
      (deliveryConfirmation?.confirmed !== true ||
        !isBookingSignatureKey(deliveryConfirmation.signatureKey) ||
        !deliveryClientName ||
        !deliveryConfirmedAt ||
        Number.isNaN(Date.parse(deliveryConfirmedAt)))
    ) {
      return NextResponse.json(
        { error: "Record the client's delivery confirmation before completing delivery." },
        { status: 409 }
      );
    }
    if (
      session.role === "technician" &&
      wantsStatus &&
      body.status === "COLLECTED" &&
      !rugsTagged
    ) {
      return NextResponse.json(
        {
          error:
            rugLines.length > 1
              ? "Tag every rug before marking this job collected."
              : "Attach a rug tag before marking this job collected.",
        },
        { status: 409 }
      );
    }
    const $set: Record<string, unknown> = {};
    const $unset: Record<string, ""> = {};

    let pickupArrayFilters: Record<string, unknown>[] | undefined;
    if (wantsPickupDetails) {
      const requestedRugId =
        typeof body.rugId === "string" ? body.rugId.trim() : "";
      const pickupRugId =
        requestedRugId || (rugLines.length === 1 ? rugLines[0].id : "");
      if (!pickupRugId) {
        return NextResponse.json(
          { error: "Choose which rug to update." },
          { status: 400 }
        );
      }
      const pickupIndex = rugLines.findIndex((line) => line.id === pickupRugId);
      if (pickupIndex < 0) {
        return NextResponse.json(
          { error: "That rug is not on this booking." },
          { status: 400 }
        );
      }
      const storedList =
        Array.isArray((existing as { rugs?: unknown }).rugs) &&
        ((existing as { rugs?: unknown[] }).rugs?.length ?? 0) > 0;

      let nextColor: string | undefined;
      let nextNotes: string | undefined;
      let nextCollectionPhotos: string[] | undefined;
      if (Object.prototype.hasOwnProperty.call(body, "rugColor")) {
        if (
          typeof body.rugColor !== "string" ||
          body.rugColor.length > MAX_RUG_COLOR_LEN
        ) {
          return NextResponse.json({ error: "Invalid rug color" }, { status: 400 });
        }
        nextColor = body.rugColor.trim();
      }
      if (Object.prototype.hasOwnProperty.call(body, "specialNotes")) {
        if (
          typeof body.specialNotes !== "string" ||
          body.specialNotes.length > MAX_RUG_SPECIAL_NOTES_LEN
        ) {
          return NextResponse.json(
            { error: "Special notes must be 1000 characters or fewer." },
            { status: 400 }
          );
        }
        nextNotes = body.specialNotes.trim();
      }
      if (Object.prototype.hasOwnProperty.call(body, "collectionPhotos")) {
        const parsed = parseRugPhotoKeys(body.collectionPhotos);
        if (parsed == null) {
          return NextResponse.json(
            { error: "Collection photos must be images uploaded for this booking." },
            { status: 400 }
          );
        }
        if (parsed.length > COLLECTION_PHOTO_MAX) {
          return NextResponse.json(
            { error: `Keep collection photos to ${COLLECTION_PHOTO_MAX} per rug.` },
            { status: 400 }
          );
        }
        nextCollectionPhotos = [...new Set(parsed)];
      }

      if (storedList) {
        if (nextColor !== undefined) $set["rugs.$[rugLine].color"] = nextColor;
        if (nextNotes !== undefined) {
          $set["rugs.$[rugLine].specialNotes"] = nextNotes;
        }
        if (nextCollectionPhotos !== undefined) {
          $set["rugs.$[rugLine].collectionPhotos"] = nextCollectionPhotos;
        }
        pickupArrayFilters = [{ "rugLine.id": pickupRugId }];
      } else {
        $set.rugs = rugLines.map((line, index) => {
          if (index !== pickupIndex) return line;
          return {
            ...line,
            ...(nextColor !== undefined ? { color: nextColor } : {}),
            ...(nextNotes !== undefined ? { specialNotes: nextNotes } : {}),
            ...(nextCollectionPhotos !== undefined
              ? { collectionPhotos: nextCollectionPhotos }
              : {}),
          };
        });
      }
      if (pickupIndex === 0) {
        if (nextColor !== undefined) $set["rug.color"] = nextColor;
        if (nextNotes !== undefined) $set["rug.specialNotes"] = nextNotes;
        if (nextCollectionPhotos !== undefined) {
          $set["rug.collectionPhotos"] = nextCollectionPhotos;
        }
      }
    }

    if (session.role === "technician") {
      const widthProvided = Object.prototype.hasOwnProperty.call(body, "widthM");
      const lengthProvided = Object.prototype.hasOwnProperty.call(
        body,
        "lengthM"
      );
      const decision = wantsStatus ? technicianFieldUpdate({
        driverProfileId: session.driverProfileId,
        // Delivery drivers own READY → DELIVERED; collectors own pickups.
        assignedDriverId:
          existingClient.status === "READY"
            ? effectiveDeliveryDriverId(existingClient) ??
              existing.assignedDriverId
            : existing.assignedDriverId,
        from: existing.status as BookingStatus,
        to: body.status as BookingStatus,
        existingWidth: existingRug?.widthM,
        existingLength: existingRug?.lengthM,
        widthProvided,
        lengthProvided,
        widthM: widthProvided ? body.widthM : undefined,
        lengthM: lengthProvided ? body.lengthM : undefined,
        allRugsTagged: rugsTagged,
      }) : null;
      if (decision && !decision.ok) {
        return NextResponse.json({ error: decision.error }, { status: decision.status });
      }
      if (decision?.ok) Object.assign($set, decision.set);
    } else if (wantsStatus) {
      $set.status = body.status as BookingStatus;
    }
    if (wantsPayment) {
      $set.paymentStatus = body.paymentStatus;
    }
    if (wantsAssign) {
      const nextDriver =
        body.assignedDriverId === null || body.assignedDriverId === ""
          ? null
          : String(body.assignedDriverId);

      if (nextDriver === null) {
        $unset.assignedDriverId = "";
      } else {
        const [driver, tech] = await Promise.all([
          Driver.findOne({ id: nextDriver }).select({ id: 1, isActive: 1 }).lean(),
          User.findOne({
            role: "technician",
            driverProfileId: nextDriver,
          })
            .select({ _id: 1, disabledAt: 1, isActive: 1 })
            .lean(),
        ]);
        if (!isAssignableDriverPair(driver, tech)) {
          return NextResponse.json(
            { error: "Unknown or inactive driver" },
            { status: 400 }
          );
        }
        $set.assignedDriverId = nextDriver;
      }

      // New assignee should see prior ops field notes as unread.
      $set.fieldThreadReadAt = null;

      if (!wantsStatus) {
        const nextStatus = statusAfterDriverAssign(
          existing.status as BookingStatus,
          nextDriver
        );
        if (nextStatus) $set.status = nextStatus;
      }
    }

    if (deliveryPatch?.ok) {
      const { deliveryDate, deliverySlot, deliveryDriverId } = deliveryPatch.patch;
      $set.deliveryDate = deliveryDate;
      $set.deliverySlot = deliverySlot;

      if (deliveryDriverId === null) {
        // Fall back to collecting driver when admin clears the field.
        const collecting = existingClient.assignedDriverId?.trim();
        if (collecting) {
          $set.deliveryDriverId = collecting;
        } else {
          $unset.deliveryDriverId = "";
        }
      } else {
        const [driver, tech] = await Promise.all([
          Driver.findOne({ id: deliveryDriverId })
            .select({ id: 1, isActive: 1 })
            .lean(),
          User.findOne({
            role: "technician",
            driverProfileId: deliveryDriverId,
          })
            .select({ _id: 1, disabledAt: 1, isActive: 1 })
            .lean(),
        ]);
        if (!isAssignableDriverPair(driver, tech)) {
          return NextResponse.json(
            { error: "Unknown or inactive delivery driver" },
            { status: 400 }
          );
        }
        $set.deliveryDriverId = deliveryDriverId;
      }

      // Default to collecting driver when schedule is set without an explicit id.
      if (
        !Object.prototype.hasOwnProperty.call(body, "deliveryDriverId") &&
        !existingClient.deliveryDriverId
      ) {
        const collecting = existingClient.assignedDriverId?.trim();
        if (collecting) $set.deliveryDriverId = collecting;
      }
    }

    const measuredWidth = $set["rug.widthM"];
    const measuredLength = $set["rug.lengthM"];
    const savingSize =
      typeof measuredWidth === "number" && typeof measuredLength === "number";

    let doc: Record<string, unknown> | null;
    if (savingSize) {
      const committed = await commitMeasuredSize({
        bookingId: id,
        widthM: measuredWidth,
        lengthM: measuredLength,
        extraSet: $set,
      });
      if (!committed.ok) {
        return NextResponse.json(
          { error: committed.error },
          { status: committed.status }
        );
      }
      doc = committed.doc;
    } else {
      const update: Record<string, unknown> = {};
      if (Object.keys($set).length > 0) update.$set = $set;
      if (Object.keys($unset).length > 0) update.$unset = $unset;

      if (Object.keys(update).length === 0) {
        return NextResponse.json({ error: "No updates provided" }, { status: 400 });
      }

      doc = (await Booking.findOneAndUpdate({ id }, update, {
        new: true,
        runValidators: true,
        ...(pickupArrayFilters ? { arrayFilters: pickupArrayFilters } : {}),
      }).lean()) as Record<string, unknown> | null;
    }

    if (!doc) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    let clientUserId: string | null = null;
    let loyaltyUserId: string | null = null;
    if ($set.status === "DELIVERED") {
      const rewards = await awardDeliveredBooking({
        id: String(existing.id),
        userId: existing.userId,
        customer: existing.customer as { email?: unknown } | null | undefined,
        status: String(existing.status),
        signatureKey:
          typeof deliveryConfirmation?.signatureKey === "string"
            ? deliveryConfirmation.signatureKey
            : null,
      });
      clientUserId = rewards.clientUserId;
      loyaltyUserId = rewards.loyaltyUserId;
    }

    const client = toClientBooking(doc as Record<string, unknown>);
    try {
      await notifyAfterBookingUpdate({
        previousStatus: String(existing.status ?? ""),
        booking: client,
        deliveryDateSet: deliveryPatch?.ok ? deliveryPatch.patch.deliveryDate : null,
        clientUserId,
        loyaltyUserId,
      });
    } catch (err) {
      console.error("[api/bookings] customer email", err);
    }

    if (wantsAssign) {
      const previousDriverId =
        typeof existing.assignedDriverId === "string"
          ? existing.assignedDriverId.trim()
          : "";
      const nextDriverId =
        typeof $set.assignedDriverId === "string"
          ? $set.assignedDriverId.trim()
          : "";
      if (nextDriverId && nextDriverId !== previousDriverId) {
        try {
          await notifyDriverAssigned({
            booking: client,
            previousDriverId,
            nextDriverId,
            previousUpdatedAt: existing.updatedAt,
          });
        } catch (err) {
          console.error("[api/bookings] driver email", err);
        }
      }
    }

    const withVehicles = await rugPhotosForSession(
      await withJobVehicles(client, session),
      session
    );
    return NextResponse.json(
      await bookingSignaturesForSession(withVehicles, doc, session)
    );
  } catch (err) {
    if (isHttpError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof DeliveryRewardError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    const message = err instanceof Error ? err.message : "Failed to update booking";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
