import { describe, expect, it } from "vitest";
import {
  BOOKING_SIGNATURE_MAX_BYTES,
  BOOKING_SIGNATURE_MIN_BYTES,
  isBookingSignatureKey,
  parseBookingSignature,
  parseDeliveryConfirmation,
} from "@/lib/bookingSignatures";

const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function pngOfSize(bytes: number): Buffer {
  const image = Buffer.alloc(bytes, 1);
  PNG_HEADER.copy(image);
  return image;
}

describe("booking signature validation", () => {
  it("accepts a PNG signature image and limits stored object keys", () => {
    const image = pngOfSize(BOOKING_SIGNATURE_MIN_BYTES);
    const parsed = parseBookingSignature(
      `data:image/png;base64,${image.toString("base64")}`
    );

    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.image).toEqual(image);
    expect(
      isBookingSignatureKey(
        "booking-signatures/2026/10/11111111-1111-4111-8111-111111111111.png"
      )
    ).toBe(true);
    expect(isBookingSignatureKey("rug-photos/2026/10/signature.png")).toBe(false);
  });

  it("rejects empty, tiny, non-PNG, and oversized signature images", () => {
    expect(parseBookingSignature(null).ok).toBe(false);
    expect(
      parseBookingSignature(
        `data:image/png;base64,${Buffer.from("not png").toString("base64")}`
      ).ok
    ).toBe(false);
    expect(
      parseBookingSignature(
        `data:image/png;base64,${PNG_HEADER.toString("base64")}`
      )
    ).toMatchObject({ ok: false });
    expect(
      parseBookingSignature(
        `data:image/png;base64,${pngOfSize(BOOKING_SIGNATURE_MIN_BYTES - 1).toString("base64")}`
      )
    ).toMatchObject({ ok: false });
    const large = Buffer.alloc(BOOKING_SIGNATURE_MAX_BYTES + 1);
    PNG_HEADER.copy(large);
    expect(
      parseBookingSignature(`data:image/png;base64,${large.toString("base64")}`)
    ).toMatchObject({ ok: false });
  });
});

describe("delivery confirmation validation", () => {
  it("requires a checked confirmation and a client name", () => {
    expect(
      parseDeliveryConfirmation({
        confirmed: false,
        clientName: "Sarah",
        comments: "",
      })
    ).toMatchObject({ ok: false });
    expect(
      parseDeliveryConfirmation({
        confirmed: true,
        clientName: " ",
        comments: "",
      })
    ).toMatchObject({ ok: false });
  });

  it("normalizes the client name and preserves optional comments", () => {
    expect(
      parseDeliveryConfirmation({
        confirmed: true,
        clientName: "  Sarah   Smith ",
        comments: "  Left at the front door  ",
      })
    ).toEqual({
      ok: true,
      clientName: "Sarah Smith",
      comments: "Left at the front door",
    });
  });
});
