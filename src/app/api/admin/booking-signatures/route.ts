import { NextResponse } from "next/server";
import { isHttpError, requireFullAdmin } from "@/lib/adminAuth";
import {
  readLocalBookingSignature,
  verifyLocalBookingSignatureToken,
} from "@/lib/localBookingSignatures";
import { readS3Settings } from "@/lib/s3RugPhotos";
import { isBookingSignatureKey } from "@/lib/bookingSignatures";

export async function GET(request: Request) {
  try {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    try {
      readS3Settings();
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    } catch (err) {
      if (!(err instanceof Error) || err.message !== "S3 is not configured") {
        throw err;
      }
    }

    await requireFullAdmin();
    const url = new URL(request.url);
    const key = url.searchParams.get("key") ?? "";
    if (
      !isBookingSignatureKey(key) ||
      !verifyLocalBookingSignatureToken({
        key,
        expires: url.searchParams.get("expires"),
        token: url.searchParams.get("token"),
      })
    ) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const image = await readLocalBookingSignature(key);
    return new Response(new Uint8Array(image), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (isHttpError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      err.code === "ENOENT"
    ) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    console.error(
      "[api/admin/booking-signatures GET]",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "Could not read the signature." },
      { status: 500 }
    );
  }
}
