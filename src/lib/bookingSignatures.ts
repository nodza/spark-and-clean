export const BOOKING_SIGNATURE_MAX_BYTES = 2 * 1024 * 1024;
export const BOOKING_SIGNATURE_MAX_LABEL = "2 MB";
/** Reject magic-only / near-empty PNG uploads that are not real handwriting. */
export const BOOKING_SIGNATURE_MIN_BYTES = 512;
export const BOOKING_SIGNATURE_GET_TTL_SECONDS = 15 * 60;
export const MAX_DELIVERY_CLIENT_NAME_LEN = 120;
export const MAX_DELIVERY_COMMENTS_LEN = 1000;
/** Minimum drawn path length (canvas units) before the pad counts as signed. */
export const BOOKING_SIGNATURE_MIN_STROKE = 48;

const SIGNATURE_DATA_URL =
  /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const SIGNATURE_KEY =
  /^booking-signatures\/\d{4}\/(0[1-9]|1[0-2])\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/i;

export function parseBookingSignature(value: unknown):
  | { ok: true; image: Buffer }
  | { ok: false; error: string } {
  if (typeof value !== "string") {
    return { ok: false, error: "Capture the client's signature before continuing." };
  }

  const match = SIGNATURE_DATA_URL.exec(value);
  if (!match) {
    return { ok: false, error: "The signature could not be read. Please sign again." };
  }

  const image = Buffer.from(match[1], "base64");
  if (
    image.length < PNG_SIGNATURE.length ||
    !image.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
  ) {
    return { ok: false, error: "The signature image is invalid. Please sign again." };
  }
  if (image.length < BOOKING_SIGNATURE_MIN_BYTES) {
    return {
      ok: false,
      error: "The signature is too short. Ask the client to sign again.",
    };
  }
  if (image.length > BOOKING_SIGNATURE_MAX_BYTES) {
    return {
      ok: false,
      error: `The signature image must be ${BOOKING_SIGNATURE_MAX_LABEL} or smaller.`,
    };
  }

  return { ok: true, image };
}

export function isBookingSignatureKey(value: unknown): value is string {
  return typeof value === "string" && SIGNATURE_KEY.test(value.trim());
}

export function buildBookingSignatureKey(
  now = new Date(),
  id = crypto.randomUUID()
): string {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `booking-signatures/${year}/${month}/${id}.png`;
}

export function parseDeliveryConfirmation(input: {
  confirmed: unknown;
  clientName: unknown;
  comments: unknown;
}):
  | {
      ok: true;
      clientName: string;
      comments: string;
    }
  | { ok: false; error: string } {
  if (input.confirmed !== true) {
    return {
      ok: false,
      error: "The client must confirm the delivery condition before continuing.",
    };
  }
  if (typeof input.clientName !== "string") {
    return { ok: false, error: "Enter the client's name." };
  }
  const clientName = input.clientName.trim().replace(/\s+/g, " ");
  if (!clientName) {
    return { ok: false, error: "Enter the client's name." };
  }
  if (clientName.length > MAX_DELIVERY_CLIENT_NAME_LEN) {
    return {
      ok: false,
      error: `The client's name must be ${MAX_DELIVERY_CLIENT_NAME_LEN} characters or fewer.`,
    };
  }
  if (input.comments != null && typeof input.comments !== "string") {
    return { ok: false, error: "Enter comments as text." };
  }
  const comments =
    typeof input.comments === "string" ? input.comments.trim() : "";
  if (comments.length > MAX_DELIVERY_COMMENTS_LEN) {
    return {
      ok: false,
      error: `Comments must be ${MAX_DELIVERY_COMMENTS_LEN} characters or fewer.`,
    };
  }
  return { ok: true, clientName, comments };
}
