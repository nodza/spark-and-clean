import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  connectDB: vi.fn(),
  bookingFindOne: vi.fn(),
  bookingFindOneAndUpdate: vi.fn(),
  driverFindOne: vi.fn(),
  saveBookingSignature: vi.fn(),
  deleteBookingSignature: vi.fn(),
  awardDeliveredBooking: vi.fn(),
  notifyAfterBookingUpdate: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getSession: mocks.getSession }));
vi.mock("@/lib/mongodb", () => ({ connectDB: mocks.connectDB }));
vi.mock("@/models/Booking", () => ({
  Booking: {
    findOne: mocks.bookingFindOne,
    findOneAndUpdate: mocks.bookingFindOneAndUpdate,
    updateOne: vi.fn(),
  },
}));
vi.mock("@/models/Driver", () => ({
  Driver: { findOne: mocks.driverFindOne },
}));
vi.mock("@/lib/s3BookingSignatures", () => ({
  saveBookingSignature: mocks.saveBookingSignature,
  deleteBookingSignature: mocks.deleteBookingSignature,
}));
vi.mock("@/lib/bookingDeliveryRewards", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/bookingDeliveryRewards")
  >("@/lib/bookingDeliveryRewards");
  return {
    ...actual,
    awardDeliveredBooking: mocks.awardDeliveredBooking,
  };
});
vi.mock("@/lib/email/bookingNotifications", () => ({
  notifyAfterBookingUpdate: mocks.notifyAfterBookingUpdate,
}));

import { POST } from "./route";

const signaturePng = Buffer.alloc(512, 1);
Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(signaturePng);
const signature = `data:image/png;base64,${signaturePng.toString("base64")}`;

const COLLECTION_PHOTOS = [
  "rug-photos/2026/12/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg",
  "rug-photos/2026/12/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff.jpg",
];

function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: "SC-1001",
    status: "SCHEDULED",
    assignedDriverId: "driver-mark",
    customer: { name: "Sarah", email: "sarah@example.com" },
    rug: {
      type: "Persian",
      areaSqM: 4,
      tagCode: "SC-RUG-1",
      collectionPhotos: COLLECTION_PHOTOS,
    },
    ...overrides,
  };
}

function lean(value: unknown) {
  return { lean: vi.fn().mockResolvedValue(value) };
}

function request(body: Record<string, unknown>) {
  return POST(
    new Request("http://localhost/api/bookings/SC-1001/confirmation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "SC-1001" }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.connectDB.mockResolvedValue(undefined);
  mocks.getSession.mockResolvedValue({
    id: "tech-1",
    email: "mark@example.com",
    role: "technician",
    driverProfileId: "driver-mark",
  });
  mocks.bookingFindOne.mockImplementation(() => lean(booking()));
  mocks.bookingFindOneAndUpdate.mockImplementation((_filter, update) => {
    const set = (update as { $set?: Record<string, unknown> }).$set ?? {};
    return lean(booking(set));
  });
  mocks.driverFindOne.mockReturnValue({
    select: () => ({ lean: async () => ({ name: "Mark Driver" }) }),
  });
  mocks.saveBookingSignature.mockResolvedValue(
    "booking-signatures/2026/10/11111111-1111-4111-8111-111111111111.png"
  );
  mocks.awardDeliveredBooking.mockResolvedValue({
    clientUserId: null,
    loyaltyUserId: null,
  });
  mocks.notifyAfterBookingUpdate.mockResolvedValue(undefined);
});

describe("POST /api/bookings/[id]/confirmation", () => {
  it("stores the collection signature, assigned driver, timestamp, and status", async () => {
    const response = await request({ status: "COLLECTED", signature });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.booking.status).toBe("COLLECTED");
    const [filter, update] = mocks.bookingFindOneAndUpdate.mock.calls[0];
    expect(filter).toMatchObject({
      id: "SC-1001",
      status: { $in: ["BOOKED", "SCHEDULED"] },
      assignedDriverId: "driver-mark",
    });
    expect(update.$set.collectionConfirmation).toMatchObject({
      signatureKey:
        "booking-signatures/2026/10/11111111-1111-4111-8111-111111111111.png",
      driverName: "Mark Driver",
    });
    expect(update.$set.collectionConfirmation.confirmedAt).toEqual(
      expect.any(String)
    );
    expect(mocks.awardDeliveredBooking).not.toHaveBeenCalled();
  });

  it("normalizes the signed-in driver's ID before checking and saving", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: " driver-mark ",
    });

    const response = await request({ status: "COLLECTED", signature });

    expect(response.status).toBe(200);
    expect(mocks.driverFindOne).toHaveBeenCalledWith({ id: "driver-mark" });
    expect(mocks.bookingFindOneAndUpdate.mock.calls[0][0]).toMatchObject({
      assignedDriverId: "driver-mark",
    });
  });

  it("lets the driver complete collection without photos", async () => {
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        booking({
          rug: { type: "Persian", areaSqM: 4, tagCode: "SC-RUG-1", collectionPhotos: [] },
        })
      )
    );

    const response = await request({ status: "COLLECTED", signature });

    expect(response.status).toBe(200);
    expect(mocks.saveBookingSignature).toHaveBeenCalled();
    expect(mocks.bookingFindOneAndUpdate).toHaveBeenCalled();
  });

  it("requires the client to be present and sign before collection can complete", async () => {
    const response = await request({ status: "COLLECTED" });

    expect(response.status).toBe(400);
    expect(mocks.saveBookingSignature).not.toHaveBeenCalled();
    expect(mocks.bookingFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("requires delivery tick, name, and signature, then records comments and date", async () => {
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        booking({
          status: "READY",
          deliveryDriverId: "driver-mark",
        })
      )
    );

    const response = await request({
      status: "DELIVERED",
      confirmed: true,
      clientName: "Sarah Smith",
      comments: "Clean and satisfactory.",
      signature,
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.booking.status).toBe("DELIVERED");
    const [filter, update] = mocks.bookingFindOneAndUpdate.mock.calls[0];
    expect(filter).toMatchObject({
      id: "SC-1001",
      status: "READY",
      $or: [{ deliveryDriverId: "driver-mark" }, expect.any(Object)],
    });
    expect(update.$set.deliveryConfirmation).toMatchObject({
      confirmed: true,
      clientName: "Sarah Smith",
      comments: "Clean and satisfactory.",
      confirmedAt: expect.any(String),
    });
    expect(mocks.awardDeliveredBooking).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "SC-1001",
        status: "READY",
        signatureKey:
          "booking-signatures/2026/10/11111111-1111-4111-8111-111111111111.png",
      })
    );
    expect(mocks.notifyAfterBookingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        previousStatus: "READY",
        booking: expect.objectContaining({ status: "DELIVERED" }),
      })
    );
  });

  it("returns a clear 409 when loyalty punch rolls delivery back", async () => {
    const { DeliveryRewardError } = await import(
      "@/lib/bookingDeliveryRewards"
    );
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        booking({
          status: "READY",
          deliveryDriverId: "driver-mark",
        })
      )
    );
    mocks.awardDeliveredBooking.mockRejectedValue(
      new DeliveryRewardError(
        "Delivery could not be finished because loyalty punches failed. The stop was reopened — ask the client to sign again."
      )
    );

    const response = await request({
      status: "DELIVERED",
      confirmed: true,
      clientName: "Sarah Smith",
      comments: "",
      signature,
    });
    const payload = await response.json();

    expect(response.status).toBe(409);
    expect(payload.error).toMatch(/ask the client to sign again/i);
  });

  it("does not complete delivery if the client confirmation is unchecked", async () => {
    const response = await request({
      status: "DELIVERED",
      confirmed: false,
      clientName: "Sarah",
      comments: "",
      signature,
    });

    expect(response.status).toBe(400);
    expect(mocks.saveBookingSignature).not.toHaveBeenCalled();
    expect(mocks.bookingFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects missing clients and non-technicians", async () => {
    mocks.getSession.mockResolvedValue(null);
    const anon = await request({ status: "COLLECTED", signature });
    expect(anon.status).toBe(403);
    expect(mocks.bookingFindOne).not.toHaveBeenCalled();

    mocks.getSession.mockResolvedValue({
      id: "other",
      role: "technician",
      driverProfileId: "driver-other",
    });
    const otherDriver = await request({ status: "COLLECTED", signature });
    expect(otherDriver.status).toBe(403);
    expect(mocks.bookingFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("removes the private upload if the booking changes before saving", async () => {
    mocks.bookingFindOneAndUpdate.mockReturnValue(lean(null));

    const response = await request({ status: "COLLECTED", signature });

    expect(response.status).toBe(409);
    expect(mocks.deleteBookingSignature).toHaveBeenCalledWith(
      "booking-signatures/2026/10/11111111-1111-4111-8111-111111111111.png"
    );
  });
});
