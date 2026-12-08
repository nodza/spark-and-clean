import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  presign: vi.fn(),
}));

vi.mock("@/lib/s3BookingSignatures", () => ({
  presignBookingSignatureGet: mocks.presign,
}));

import { bookingSignaturesForSession } from "@/lib/bookingSignatureAccess";
import type { Booking } from "@/types/booking";

const booking = { id: "SC-1001" } as Booking;
const source = {
  collectionConfirmation: {
    signatureKey:
      "booking-signatures/2026/10/11111111-1111-4111-8111-111111111111.png",
    driverName: "Mark",
    confirmedAt: "2026-10-26T08:00:00.000Z",
  },
  deliveryConfirmation: {
    confirmed: true,
    clientName: "Sarah",
    signatureKey:
      "booking-signatures/2026/10/22222222-2222-4222-8222-222222222222.png",
    confirmedAt: "2026-10-27T09:00:00.000Z",
    comments: "All good",
  },
};

describe("booking signature access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("adds expiring signature URLs only for full admins", async () => {
    mocks.presign
      .mockResolvedValueOnce("https://signed.example/collection")
      .mockResolvedValueOnce("https://signed.example/delivery");
    const admin = {
      id: "admin-1",
      email: "ops@example.com",
      role: "admin",
      adminTier: "full",
      mustChangePassword: false,
    } as const;

    const visible = await bookingSignaturesForSession(
      booking,
      source,
      admin
    );

    expect(visible.collectionConfirmation).toEqual({
      driverName: "Mark",
      signedAt: "2026-10-26T08:00:00.000Z",
      signatureUrl: "https://signed.example/collection",
    });
    expect(visible.deliveryConfirmation).toEqual({
      confirmed: true,
      clientName: "Sarah",
      confirmedAt: "2026-10-27T09:00:00.000Z",
      comments: "All good",
      signatureUrl: "https://signed.example/delivery",
    });
    expect(JSON.stringify(visible)).not.toContain("booking-signatures/");
  });

  it("does not include signature metadata or URLs for clients and drivers", async () => {
    const client = await bookingSignaturesForSession(booking, source, {
      id: "client-1",
      email: "sarah@example.com",
      role: "client",
    });
    const technician = await bookingSignaturesForSession(booking, source, {
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver-mark",
    });

    expect(client).toBe(booking);
    expect(technician).toBe(booking);
    expect(mocks.presign).not.toHaveBeenCalled();
  });
});
