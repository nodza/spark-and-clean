import { afterEach, describe, expect, it } from "vitest";
import {
  createLocalBookingSignatureUrl,
  verifyLocalBookingSignatureToken,
} from "@/lib/localBookingSignatures";

const originalAuthSecret = process.env.AUTH_SECRET;
const key =
  "booking-signatures/2026/10/11111111-1111-4111-8111-111111111111.png";

afterEach(() => {
  if (originalAuthSecret === undefined) {
    delete process.env.AUTH_SECRET;
  } else {
    process.env.AUTH_SECRET = originalAuthSecret;
  }
});

describe("local private signature links", () => {
  it("creates an expiring HMAC-protected link and rejects tampering", () => {
    process.env.AUTH_SECRET = "test-session-secret";
    const url = new URL(
      createLocalBookingSignatureUrl(key),
      "http://localhost"
    );
    const params = {
      key: url.searchParams.get("key") ?? "",
      expires: url.searchParams.get("expires"),
      token: url.searchParams.get("token"),
    };

    expect(verifyLocalBookingSignatureToken(params)).toBe(true);
    expect(
      verifyLocalBookingSignatureToken({
        ...params,
        key: `${key}.invalid`,
      })
    ).toBe(false);
    expect(
      verifyLocalBookingSignatureToken({
        ...params,
        expires: "1",
      })
    ).toBe(false);
  });
});
