import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import {
  HttpError,
  isHttpError,
  requireFullAdminSession,
} from "@/lib/adminAuth";
import { Booking } from "@/models/Booking";
import { RugAsset } from "@/models/RugAsset";
import { toClientBooking } from "@/lib/serialize";
import { isVanCollectStatus } from "@/lib/fieldStatus";
import { bookingRugs } from "@/lib/bookingRugs";
import { generateRugTagCode } from "@/lib/rugAsset/tagCode";
import { getSession, type SessionUser } from "@/lib/session";
import { presentPhotoList } from "@/lib/s3RugPhotos";
import type { BookingStatus } from "@/types/booking";

const LOOKUP_FIELDS = { id: 1, customer: 1, rug: 1, status: 1 } as const;

function bookingHasTag(
  booking: { rug?: { tagCode?: string | null } } | null | undefined,
  tagCode: string
) {
  return booking?.rug?.tagCode?.trim().toUpperCase() === tagCode;
}

function authorizeTagCreation(session: SessionUser | null): {
  session: SessionUser;
  isTechnician: boolean;
} {
  if (!session) throw new HttpError(401, "Unauthorized");
  if (session.role === "admin") {
    return { session: requireFullAdminSession(session), isTechnician: false };
  }
  if (session.role === "technician" && session.driverProfileId) {
    return { session, isTechnician: true };
  }
  throw new HttpError(403, "Forbidden");
}

export async function GET(request: Request) {
  try {
    requireFullAdminSession(await getSession());

    const params = new URL(request.url).searchParams;
    const tagCode = (params.get("tagCode") || params.get("q") || "")
      .trim()
      .toUpperCase();
    if (!tagCode || !/^[A-Z0-9][A-Z0-9-]{2,63}$/.test(tagCode)) {
      return NextResponse.json({ results: [] });
    }

    await connectDB();
    const asset = await RugAsset.findOne({ tagCode }).lean();

    // All bookings that historically carry this tag (repeat cleans keep prior tagCode).
    const taggedBookings = await Booking.find({ "rug.tagCode": tagCode })
      .select(LOOKUP_FIELDS)
      .sort({ updatedAt: -1 })
      .lean();

    let current =
      asset?.currentBookingId
        ? taggedBookings.find((b) => b.id === asset.currentBookingId) ?? null
        : null;

    // Stale currentBookingId (tag moved/reused) — ignore for ordering.
    if (current && !bookingHasTag(current, tagCode)) {
      current = null;
    }

    const ordered = current
      ? [current, ...taggedBookings.filter((b) => b.id !== current.id)]
      : taggedBookings;

    if (ordered.length === 0) return NextResponse.json({ results: [] });

    const assetPhotos = asset?.photoUrls ?? [];
    const results = await Promise.all(
      ordered.map(async (booking, index) => {
        const stored = [
          ...(index === 0 ? assetPhotos : []),
          ...(booking.rug?.photos ?? []),
        ].filter(
          (photo, photoIndex, photos) =>
            Boolean(photo) && photos.indexOf(photo) === photoIndex
        );
        let thumbnails: string[] = [];
        try {
          thumbnails = await presentPhotoList(stored);
        } catch (err) {
          console.error(
            "[api/rugs] could not sign photos",
            err instanceof Error ? err.message : err
          );
          thumbnails = stored.filter((photo) => {
            const value = photo.trim();
            return (
              (value.startsWith("/") && !value.startsWith("//")) ||
              value.startsWith("http://") ||
              value.startsWith("https://")
            );
          });
        }
        return {
          tagCode,
          customer: booking.customer?.name ?? "",
          bookingId: booking.id,
          status: booking.status,
          thumbnails,
          isCurrent: Boolean(current && booking.id === current.id),
        };
      })
    );
    return NextResponse.json({ results });
  } catch (err) {
    if (isHttpError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to search rug tags" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { session, isTechnician } = authorizeTagCreation(await getSession());
    let body: { bookingId?: unknown; tagCode?: unknown; rugId?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const bookingId =
      typeof body.bookingId === "string" ? body.bookingId.trim() : "";
    const suppliedTagCode =
      typeof body.tagCode === "string" ? body.tagCode.trim().toUpperCase() : "";
    if (!bookingId || (body.tagCode !== undefined && !suppliedTagCode)) {
      return NextResponse.json(
        { error: "bookingId and a valid tagCode are required" },
        { status: 400 }
      );
    }
    if (suppliedTagCode && !/^[A-Z0-9][A-Z0-9-]{2,63}$/.test(suppliedTagCode)) {
      return NextResponse.json({ error: "Invalid tag code" }, { status: 400 });
    }

    await connectDB();
    const booking = await Booking.findOne({ id: bookingId }).lean();
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (
      isTechnician &&
      booking.assignedDriverId !== session.driverProfileId
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!isVanCollectStatus(booking.status as BookingStatus)) {
      return NextResponse.json(
        { error: "Tags can only be attached before collection" },
        { status: 409 }
      );
    }

    const lines = bookingRugs(booking as Parameters<typeof bookingRugs>[0]);
    const requestedRugId =
      typeof body.rugId === "string" ? body.rugId.trim() : "";
    const targetId = requestedRugId || (lines.length === 1 ? lines[0].id : "");
    if (!targetId) {
      return NextResponse.json(
        { error: "Choose which rug to tag." },
        { status: 400 }
      );
    }
    const index = lines.findIndex((line) => line.id === targetId);
    if (index < 0) {
      return NextResponse.json(
        { error: "That rug is not on this booking." },
        { status: 400 }
      );
    }
    const target = lines[index];
    const currentTagCode = target.tagCode?.trim();
    if (currentTagCode) {
      if (suppliedTagCode && currentTagCode.toUpperCase() !== suppliedTagCode) {
        return NextResponse.json(
          { error: "This rug already has a different tag" },
          { status: 409 }
        );
      }
      return NextResponse.json(toClientBooking(booking as Record<string, unknown>));
    }
    if (
      suppliedTagCode &&
      lines.some(
        (line) =>
          line.id !== target.id &&
          line.tagCode?.trim().toUpperCase() === suppliedTagCode
      )
    ) {
      return NextResponse.json(
        { error: "This tag is already on another rug in this booking." },
        { status: 409 }
      );
    }

    const tagCode = suppliedTagCode || generateRugTagCode();
    let asset = await RugAsset.findOne({ tagCode });
    let createdAsset = false;
    let claimedAsset = false;
    const previousAssetStatus = asset?.status;

    if (asset) {
      if (asset.currentBookingId && asset.currentBookingId !== bookingId) {
        return NextResponse.json(
          { error: "This tag is already attached to another booking" },
          { status: 409 }
        );
      }
      if (asset.status === "RETIRED") {
        return NextResponse.json(
          { error: "This tag is retired and cannot be reused" },
          { status: 409 }
        );
      }
      if (!asset.currentBookingId) {
        asset = await RugAsset.findOneAndUpdate(
          { _id: asset._id, currentBookingId: null },
          { $set: { currentBookingId: bookingId, status: "IN_CARE" } },
          { new: true }
        );
        if (!asset) {
          return NextResponse.json(
            { error: "This tag was just attached to another booking" },
            { status: 409 }
          );
        }
        claimedAsset = true;
      }
    } else {
      asset = await RugAsset.create({
        tagCode,
        ownerUserId: booking.userId,
        ownerEmail: booking.customer.email,
        type: target.type || booking.rug.type,
        photoUrls: target.photos ?? booking.rug.photos ?? [],
        currentBookingId: bookingId,
        status: "IN_CARE",
      });
      createdAsset = true;
    }

    const storedList =
      Array.isArray((booking as { rugs?: unknown }).rugs) &&
      ((booking as { rugs?: unknown[] }).rugs?.length ?? 0) > 0;
    const set: Record<string, unknown> = {};
    const options: {
      new: true;
      runValidators: true;
      arrayFilters?: Record<string, unknown>[];
    } = { new: true, runValidators: true };

    if (storedList) {
      set["rugs.$[rugLine].tagCode"] = tagCode;
      set["rugs.$[rugLine].assetId"] = asset._id;
      options.arrayFilters = [{ "rugLine.id": targetId }];
    } else {
      set.rugs = lines.map((line, lineIndex) =>
        lineIndex === index
          ? { ...line, tagCode, assetId: String(asset._id) }
          : line
      );
    }
    if (index === 0) {
      set["rug.tagCode"] = tagCode;
      set["rug.assetId"] = asset._id;
    }

    const tagGuard = storedList
      ? {
          rugs: {
            $elemMatch: {
              id: targetId,
              $or: [
                { tagCode: { $exists: false } },
                { tagCode: null },
                { tagCode: "" },
              ],
            },
          },
        }
      : {
          $or: [
            { "rug.tagCode": { $exists: false } },
            { "rug.tagCode": null },
            { "rug.tagCode": "" },
          ],
        };
    const updated = await Booking.findOneAndUpdate(
      {
        id: bookingId,
        ...(isTechnician ? { assignedDriverId: session.driverProfileId } : {}),
        status: { $in: ["BOOKED", "SCHEDULED"] },
        ...tagGuard,
      } as never,
      { $set: set },
      options
    ).lean();

    if (!updated) {
      if (createdAsset) {
        await RugAsset.deleteOne({ _id: asset._id, currentBookingId: bookingId });
      } else if (claimedAsset) {
        await RugAsset.updateOne(
          { _id: asset._id, currentBookingId: bookingId },
          {
            $set: {
              currentBookingId: null,
              status: previousAssetStatus ?? "IN_CARE",
            },
          }
        );
      }
      return NextResponse.json(
        { error: "The booking changed before the tag could be attached" },
        { status: 409 }
      );
    }

    return NextResponse.json(toClientBooking(updated as Record<string, unknown>));
  } catch (err) {
    if (isHttpError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err && typeof err === "object" && "code" in err && err.code === 11000) {
      return NextResponse.json(
        { error: "This tag code is already in use" },
        { status: 409 }
      );
    }
    const message = err instanceof Error ? err.message : "Failed to attach rug tag";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
