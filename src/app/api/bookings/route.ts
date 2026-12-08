import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { Booking } from "@/models/Booking";
import { Coupon } from "@/models/Coupon";
import { getSession } from "@/lib/session";
import {
  COUPON_APPLY_FIELDS,
  COUPON_CODE_PATTERN,
  UNKNOWN_COUPON_MESSAGE,
  couponApplyError,
  couponClaimOwner,
  normalizeCouponCode,
} from "@/lib/coupon";
import { toClientBooking } from "@/lib/serialize";
import { createNewBookingAlert } from "@/lib/createNewBookingAlert";
import { singularBookingRug } from "@/lib/bookingRugs";
import { parsePostedRugs } from "@/lib/postedRugs";
import { notifyBookingConfirmed } from "@/lib/email/bookingNotifications";
import { notifyAdminTeamNewBooking } from "@/lib/email/staffNotifications";
import { confirmBookingQuote, confirmRugsQuote } from "@/lib/promotion/confirmCoupon";
import { PASSWORD_CHANGE_REQUIRED_MESSAGE } from "@/lib/accessControl";
import { rugPhotosForSession } from "@/lib/rugPhotoAccess";
import { parseRugPhotoKeys } from "@/lib/rugPhotos";
import {
  MAX_RUG_COLOR_LEN,
  MAX_RUG_SPECIAL_NOTES_LEN,
} from "@/lib/bookingFieldLimits";
import { isClientRole, isFullAccount, isPersistedClient } from "@/types/user";
import { attachGeocodedCoordinates } from "@/lib/geocode/provider";
import { normalizeBookingHandover } from "@/lib/handover";
import { quoteCollectionFee } from "@/lib/collectionFee";
import type { Coordinates } from "@/types/booking";

export async function GET() {
  try {
    await connectDB();
    const session = await getSession();

    // Guests / leftover guest JWTs cannot list bookings by email.
    if (!session || !isFullAccount(session)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const filter: Record<string, unknown> = {};

    if (isPersistedClient(session)) {
      filter.$or = [
        { userId: session.id },
        { "customer.email": session.email.toLowerCase() },
      ];
    } else if (session.role === "technician") {
      // Fail closed: no driverProfileId must never mean "all bookings".
      if (!session.driverProfileId) {
        return NextResponse.json([]);
      }
      // Include READY returns where this tech is the delivery driver only.
      filter.$or = [
        { assignedDriverId: session.driverProfileId },
        {
          status: "READY",
          deliveryDriverId: session.driverProfileId,
        },
      ];
    } else if (session.role === "admin") {
      if (session.mustChangePassword) {
        return NextResponse.json(
          { error: PASSWORD_CHANGE_REQUIRED_MESSAGE },
          { status: 403 }
        );
      }
      // Operations booking list — full admin only (marketing-only denied)
      if (session.adminTier === "marketing-only") {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      // empty filter = all bookings
    } else {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const docs = await Booking.find(filter)
      // Admin list default: newest createdAt. Client list may re-sort by collectionDate.
      .sort({ createdAt: -1 })
      .lean();
    const bookings = await Promise.all(
      docs.map((doc) =>
        rugPhotosForSession(
          toClientBooking(doc as Record<string, unknown>),
          session
        )
      )
    );
    return NextResponse.json(bookings);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch bookings";
    console.error("[api/bookings GET]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await connectDB();
    const session = await getSession();
    const body = await request.json();

    const id =
      body.id ||
      `SC-${new Date().getFullYear()}-${Math.floor(Math.random() * 10000)
        .toString()
        .padStart(4, "0")}`;

    // Create-only: never overwrite an existing booking (blocks coupon inventory attacks).
    const existingBefore = await Booking.findOne({ id }).select("_id").lean();
    if (existingBefore) {
      return NextResponse.json(
        { error: "A booking with this id already exists" },
        { status: 409 }
      );
    }

    const couponRaw =
      typeof body.couponCode === "string" ? body.couponCode.trim() : "";
    let couponCode = "";
    let couponMax: number | null = null;
    let claimOwner: { ownerUserId: string | null } | null = null;
    let couponForQuote: {
      couponId: string;
      code: string;
      coupon: { type: "PERCENT" | "FIXED_CENTS"; value: number };
    } | null = null;

    if (couponRaw) {
      couponCode = normalizeCouponCode(couponRaw);
      if (!COUPON_CODE_PATTERN.test(couponCode)) {
        return NextResponse.json(
          { error: UNKNOWN_COUPON_MESSAGE },
          { status: 400 }
        );
      }
      const coupon = await Coupon.findOne({ code: couponCode })
        .select(`${COUPON_APPLY_FIELDS} type value`)
        .lean();
      const city = typeof body.city === "string" ? body.city : null;
      const userId = session && isPersistedClient(session) ? session.id : null;
      const applyError = couponApplyError(coupon, { city, userId });
      if (applyError || !coupon) {
        return NextResponse.json(
          { error: applyError ?? UNKNOWN_COUPON_MESSAGE },
          { status: 400 }
        );
      }
      const ownerClaim = couponClaimOwner(coupon, userId);
      if (!ownerClaim) {
        return NextResponse.json(
          { error: UNKNOWN_COUPON_MESSAGE },
          { status: 400 }
        );
      }
      claimOwner = ownerClaim;
      const type =
        coupon.type === "PERCENT" || coupon.type === "FIXED_CENTS"
          ? coupon.type
          : null;
      const value = typeof coupon.value === "number" ? coupon.value : NaN;
      if (!type || !Number.isFinite(value)) {
        return NextResponse.json(
          { error: UNKNOWN_COUPON_MESSAGE },
          { status: 400 }
        );
      }
      couponMax =
        typeof coupon.maxRedemptions === "number" &&
        Number.isInteger(coupon.maxRedemptions)
          ? coupon.maxRedemptions
          : null;
      couponForQuote = {
        couponId: String(coupon._id),
        code: couponCode,
        coupon: { type, value },
      };
    }

    const rug =
      body.rug && typeof body.rug === "object" && !Array.isArray(body.rug)
        ? body.rug
        : null;
    if (
      rug?.color !== undefined &&
      (typeof rug.color !== "string" || rug.color.length > MAX_RUG_COLOR_LEN)
    ) {
      return NextResponse.json({ error: "Invalid rug color" }, { status: 400 });
    }
    if (
      rug?.specialNotes !== undefined &&
      (typeof rug.specialNotes !== "string" ||
        rug.specialNotes.length > MAX_RUG_SPECIAL_NOTES_LEN)
    ) {
      return NextResponse.json(
        { error: "Special notes must be 1000 characters or fewer." },
        { status: 400 }
      );
    }
    const addOns =
      body.addOns &&
      typeof body.addOns === "object" &&
      !Array.isArray(body.addOns)
        ? body.addOns
        : null;
    const postedRugs = parsePostedRugs(body.rugs);
    if (!postedRugs.ok) {
      return NextResponse.json({ error: postedRugs.error }, { status: 400 });
    }

    const quoted = postedRugs.rugs
      ? confirmRugsQuote({
          coupon: couponForQuote,
          rugs: postedRugs.rugs.map((line) => ({
            type: line.type,
            widthM: line.widthM,
            lengthM: line.lengthM,
            addOns: line.addOns,
          })),
        })
      : confirmBookingQuote({
          coupon: couponForQuote,
          rug,
          addOns,
        });
    if ("error" in quoted) {
      return NextResponse.json({ error: quoted.error }, { status: 400 });
    }

    const rest = { ...(body as Record<string, unknown>) };
    delete rest.userId;
    delete rest.notes;
    delete rest.fieldMessages;
    delete rest.fieldThreadReadAt;
    delete rest.status;
    delete rest.collectionConfirmation;
    delete rest.deliveryConfirmation;
    delete rest.couponHoldId;
    delete rest.promotion;
    delete rest.paymentStatus;
    delete rest.billing;
    delete rest.couponCode;
    delete rest.estimatedPriceMin;
    delete rest.estimatedPriceMax;
    delete rest.rugs;

    const payload: Record<string, unknown> = {
      ...rest,
      id,
      createdAt: body.createdAt || new Date().toISOString(),
      status: "BOOKED",
      paymentStatus: "UNPAID",
      estimatedPriceMin: quoted.estimatedPriceMin,
      estimatedPriceMax: quoted.estimatedPriceMax,
      customer: {
        ...body.customer,
        email: body.customer?.email?.toLowerCase?.() ?? body.customer?.email,
      },
    };

    if (postedRugs.rugs) {
      const lines = postedRugs.rugs.map((line, index) => {
        const priced = quoted.lines[index];
        return singularBookingRug({
          id: line.id,
          rug: {
            type: line.type,
            color: line.color,
            specialNotes: line.specialNotes,
            widthM: line.widthM,
            lengthM: line.lengthM,
            areaSqM: priced?.areaSqM ?? 0,
            photos: line.photos,
            labelPhotos: line.labelPhotos,
            ...(line.color ? { color: line.color } : {}),
            ...(line.specialNotes ? { specialNotes: line.specialNotes } : {}),
          },
          addOns: line.addOns,
          estimatedPriceMin: priced?.estimatedPriceMin ?? 0,
          estimatedPriceMax: priced?.estimatedPriceMax ?? 0,
        });
      });
      const first = lines[0];
      payload.addOns = first.addOns;
      payload.rug = {
        type: first.type,
        ...(first.color ? { color: first.color } : {}),
        ...(first.specialNotes ? { specialNotes: first.specialNotes } : {}),
        widthM: first.widthM,
        lengthM: first.lengthM,
        areaSqM: first.areaSqM,
        photos: first.photos ?? [],
        labelPhotos: first.labelPhotos ?? [],
        ...(first.color ? { color: first.color } : {}),
        ...(first.specialNotes ? { specialNotes: first.specialNotes } : {}),
      };
      payload.rugs = lines;
    } else if (
      payload.rug &&
      typeof payload.rug === "object" &&
      !Array.isArray(payload.rug)
    ) {
      const rug: Record<string, unknown> = {
        ...(payload.rug as Record<string, unknown>),
        areaSqM: "areaSqM" in quoted ? quoted.areaSqM : quoted.lines[0]?.areaSqM ?? 0,
      };
      const photos = parseRugPhotoKeys(rug.photos);
      const labelPhotos = parseRugPhotoKeys(rug.labelPhotos);
      if (photos === null || labelPhotos === null) {
        return NextResponse.json(
          { error: "Rug photos must be images uploaded for this booking." },
          { status: 400 }
        );
      }
      if (photos) rug.photos = photos;
      if (labelPhotos) rug.labelPhotos = labelPhotos;
      payload.rug = rug;
      const line = quoted.lines[0];
      payload.rugs = [
        singularBookingRug({
          rug,
          addOns: payload.addOns as
            | { odourRemoval?: boolean; stainProtection?: boolean }
            | undefined,
          estimatedPriceMin: line?.estimatedPriceMin ?? quoted.subtotalMin,
          estimatedPriceMax: line?.estimatedPriceMax ?? quoted.subtotalMax,
        }),
      ];
    }

    if (quoted.promotion) {
      payload.couponCode = quoted.promotion.code;
      payload.promotion = quoted.promotion;
    }

    // Only a full client session may stamp userId. Guests stay unclaimed.
    if (session && isFullAccount(session) && isClientRole(session.role)) {
      payload.userId = session.id;
    }

    const handoverError = normalizeBookingHandover(payload);
    if (handoverError) {
      return NextResponse.json({ error: handoverError }, { status: 400 });
    }

    try {
      await attachGeocodedCoordinates(payload);
    } catch (geoErr) {
      console.error(
        "[api/bookings POST] geocode failed",
        geoErr instanceof Error ? geoErr.message : geoErr
      );
    }
    if (typeof payload.postalCode === "string" && !payload.postalCode.trim()) {
      delete payload.postalCode;
    }

    const coordinates = readPayloadCoordinates(payload.coordinates);
    const collectionFee = quoteCollectionFee({
      handoverIn: payload.handoverIn === "dropoff" ? "dropoff" : "collection",
      handoverOut: payload.handoverOut === "collect" ? "collect" : "delivery",
      branchKey: typeof payload.branchKey === "string" ? payload.branchKey : undefined,
      suburb: typeof payload.suburb === "string" ? payload.suburb : "",
      city: typeof payload.city === "string" ? payload.city : "",
      coordinates,
    });
    payload.collectionDistanceKm = collectionFee.distanceKm;
    payload.collectionTrips = collectionFee.trips;
    payload.collectionFeeRand = collectionFee.feeRand;
    payload.estimatedPriceMin =
      Number(payload.estimatedPriceMin) + collectionFee.feeRand;
    payload.estimatedPriceMax =
      Number(payload.estimatedPriceMax) + collectionFee.feeRand;
    if (
      collectionFee.feeRand > 0 &&
      payload.promotion &&
      typeof payload.promotion === "object" &&
      !Array.isArray(payload.promotion)
    ) {
      const promotion = payload.promotion as { amountDueCents?: unknown };
      if (typeof promotion.amountDueCents === "number") {
        promotion.amountDueCents += collectionFee.feeRand * 100;
      }
    }

    let claimedCode: string | null = null;
    if (couponCode) {
      if (!claimOwner) {
        return NextResponse.json(
          { error: UNKNOWN_COUPON_MESSAGE },
          { status: 400 }
        );
      }
      const claimFilter: Record<string, unknown> = {
        code: couponCode,
        ownerUserId: claimOwner.ownerUserId,
      };
      if (couponMax != null) claimFilter.redeemedCount = { $lt: couponMax };
      const claimed = await Coupon.findOneAndUpdate(claimFilter, {
        $inc: { redeemedCount: 1 },
      });
      if (!claimed) {
        const used = couponMax ?? 0;
        return NextResponse.json(
          { error: `This coupon has been fully used (${used}/${used})` },
          { status: 400 }
        );
      }
      claimedCode = couponCode;
    }

    let created;
    try {
      created = await Booking.create(payload);
    } catch (writeErr) {
      if (claimedCode) {
        await Coupon.updateOne(
          { code: claimedCode, redeemedCount: { $gt: 0 } },
          { $inc: { redeemedCount: -1 } }
        );
      }
      if (
        writeErr &&
        typeof writeErr === "object" &&
        "code" in writeErr &&
        (writeErr as { code?: unknown }).code === 11000
      ) {
        return NextResponse.json(
          { error: "A booking with this id already exists" },
          { status: 409 }
        );
      }
      throw writeErr;
    }

    const clientBooking = await rugPhotosForSession(
      toClientBooking(created.toObject() as Record<string, unknown>),
      session
    );

    // In-app ops alert on create. Customer confirmation is email, not WhatsApp.
    try {
      await createNewBookingAlert({
        id: clientBooking.id,
        customer: clientBooking.customer,
        suburb: clientBooking.suburb,
      });
    } catch (alertErr) {
      console.error(
        "[api/bookings POST] ops alert failed",
        alertErr instanceof Error ? alertErr.message : alertErr
      );
    }

    try {
      await notifyBookingConfirmed(clientBooking);
    } catch (err) {
      console.error("[api/bookings POST] confirmation email", err);
    }

    try {
      await notifyAdminTeamNewBooking(clientBooking);
    } catch (err) {
      console.error("[api/bookings POST] admin email", err);
    }

    return NextResponse.json(clientBooking);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create booking";
    console.error("[api/bookings POST]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

function readPayloadCoordinates(value: unknown): Coordinates | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as { lat?: unknown; lng?: unknown };
  if (typeof raw.lat !== "number" || typeof raw.lng !== "number") return undefined;
  if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) return undefined;
  return { lat: raw.lat, lng: raw.lng };
}
