import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  BOOKING_SIGNATURE_GET_TTL_SECONDS,
  isBookingSignatureKey,
} from "@/lib/bookingSignatures";

const PRIVATE_SIGNATURE_DIRECTORY = path.join(
  process.cwd(),
  ".local-private",
  "booking-signatures"
);

function signatureFilePath(key: string): string {
  if (!isBookingSignatureKey(key)) {
    throw new Error("Invalid booking signature key");
  }
  const filePath = path.resolve(process.cwd(), ".local-private", key);
  const basePath = path.resolve(PRIVATE_SIGNATURE_DIRECTORY);
  if (!filePath.startsWith(`${basePath}${path.sep}`)) {
    throw new Error("Invalid booking signature path");
  }
  return filePath;
}

function tokenFor(key: string, expiresAt: number): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("Missing AUTH_SECRET for local signature access");
  return createHmac("sha256", secret)
    .update(`${key}:${expiresAt}`)
    .digest("hex");
}

export async function saveLocalBookingSignature(
  key: string,
  image: Buffer
): Promise<void> {
  const filePath = signatureFilePath(key);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, image, { flag: "wx", mode: 0o600 });
}

export async function deleteLocalBookingSignature(key: string): Promise<void> {
  try {
    await rm(signatureFilePath(key));
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      return;
    }
    throw err;
  }
}

export async function readLocalBookingSignature(key: string): Promise<Buffer> {
  return readFile(signatureFilePath(key));
}

export function createLocalBookingSignatureUrl(key: string): string {
  const expiresAt =
    Math.floor(Date.now() / 1000) + BOOKING_SIGNATURE_GET_TTL_SECONDS;
  const token = tokenFor(key, expiresAt);
  const query = new URLSearchParams({
    key,
    expires: String(expiresAt),
    token,
  });
  return `/api/admin/booking-signatures?${query.toString()}`;
}

export function verifyLocalBookingSignatureToken(input: {
  key: string;
  expires: string | null;
  token: string | null;
}): boolean {
  if (!isBookingSignatureKey(input.key) || !input.expires || !input.token) {
    return false;
  }
  const expiresAt = Number(input.expires);
  const now = Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= now ||
    expiresAt > now + BOOKING_SIGNATURE_GET_TTL_SECONDS
  ) {
    return false;
  }
  const expected = Buffer.from(tokenFor(input.key, expiresAt), "hex");
  const supplied = Buffer.from(input.token, "hex");
  return (
    expected.length === supplied.length &&
    timingSafeEqual(expected, supplied)
  );
}
