import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  connectDB: vi.fn(),
  bookingFindOne: vi.fn(),
  bookingFindOneAndUpdate: vi.fn(),
  bookingUpdateOne: vi.fn(),
  driverFindOne: vi.fn(),
  userFindOne: vi.fn(),
  paymentFind: vi.fn(),
  couponFindOne: vi.fn(),
  punchOnce: vi.fn(),
  creditReferrerOnce: vi.fn(),
  deliveryClientId: vi.fn(),
  deleteBookingSignature: vi.fn(),
  listDayVehiclesForDriver: vi.fn(),
  vehiclesByDriverId: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getSession: mocks.getSession }));
vi.mock("@/lib/mongodb", () => ({ connectDB: mocks.connectDB }));
vi.mock("@/models/Booking", () => ({
  Booking: {
    findOne: mocks.bookingFindOne,
    findOneAndUpdate: mocks.bookingFindOneAndUpdate,
    updateOne: mocks.bookingUpdateOne,
  },
}));
vi.mock("@/models/Driver", () => ({
  Driver: { findOne: mocks.driverFindOne },
}));
vi.mock("@/models/Payment", () => ({
  Payment: { find: mocks.paymentFind },
}));
vi.mock("@/models/Coupon", () => ({
  Coupon: { findOne: mocks.couponFindOne },
}));
vi.mock("@/lib/promotion/loyalty", () => ({
  punchOnce: mocks.punchOnce,
  deliveryClientId: (...args: unknown[]) => mocks.deliveryClientId(...args),
}));
vi.mock("@/lib/referral", () => ({
  creditReferrerOnce: mocks.creditReferrerOnce,
}));
vi.mock("@/lib/vehicleDay", () => ({
  listDayVehiclesForDriver: mocks.listDayVehiclesForDriver,
}));
vi.mock("@/lib/vehicleStore", () => ({
  vehiclesByDriverId: mocks.vehiclesByDriverId,
}));
vi.mock("@/lib/email/bookingNotifications", () => ({
  notifyAfterBookingUpdate: vi.fn(async () => undefined),
}));
vi.mock("@/lib/email/staffNotifications", () => ({
  notifyDriverAssigned: vi.fn(async () => undefined),
}));
vi.mock("@/models/User", () => ({
  User: {
    findOne: (...args: unknown[]) => mocks.userFindOne(...args),
  },
}));
vi.mock("@/lib/s3RugPhotos", () => ({
  presentPhotoList: async (values?: string[]) =>
    (values ?? []).flatMap((value) => {
      const trimmed = value.trim();
      if (trimmed.startsWith("rug-photos/")) {
        return [`https://signed.example/${trimmed}?expires=900`];
      }
      if (trimmed.startsWith("blob:")) return [];
      if (trimmed.startsWith("/") || /^https?:\/\//.test(trimmed)) return [trimmed];
      return [];
    }),
}));
vi.mock("@/lib/s3BookingSignatures", () => ({
  deleteBookingSignature: mocks.deleteBookingSignature,
}));
vi.mock("@/lib/bookingSignatureAccess", () => ({
    bookingSignaturesForSession: async (booking: unknown) => booking,
}));

import { notifyAfterBookingUpdate } from "@/lib/email/bookingNotifications";
import { notifyDriverAssigned } from "@/lib/email/staffNotifications";
import { GET, PATCH } from "./route";

const sarahId = "507f1f77bcf86cd799439011";

function lean(result: unknown) {
  return { lean: vi.fn().mockResolvedValue(result) };
}

function patch(body: Record<string, unknown>, id = "SC-SARAH") {
  return PATCH(
    new Request(`http://localhost/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );
}

function get(id = "SC-SARAH") {
  return GET(new Request(`http://localhost/api/bookings/${id}`), {
    params: Promise.resolve({ id }),
  });
}

function driverLean(result: unknown) {
  return {
    select: vi.fn(() => ({
      lean: vi.fn().mockResolvedValue(result),
    })),
  };
}

function sarahBooking(overrides: Record<string, unknown> = {}) {
  return {
    id: "SC-SARAH",
    userId: sarahId,
    status: "READY",
    paymentStatus: "UNPAID",
    assignedDriverId: "driver_mark",
    collectionDate: "2026-10-26",
    customer: {
      id: "sarah",
      name: "Sarah",
      phone: "0820000000",
      email: "sarah@example.com",
    },
    rug: {
      type: "Persian",
      areaSqM: 6,
      tagCode: "SC-RUG-1",
      collectionPhotos: [
        "rug-photos/2026/12/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg",
        "rug-photos/2026/12/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff.jpg",
      ],
    },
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
      confirmedAt: "2026-10-26T08:00:00.000Z",
      comments: "",
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.connectDB.mockResolvedValue(undefined);
  mocks.punchOnce.mockResolvedValue(true);
  mocks.creditReferrerOnce.mockResolvedValue(true);
  mocks.listDayVehiclesForDriver.mockResolvedValue([]);
  mocks.vehiclesByDriverId.mockResolvedValue(new Map());
  mocks.driverFindOne.mockImplementation(() =>
    driverLean({ name: "Mark", phone: "0821111111", isActive: true })
  );
  mocks.userFindOne.mockImplementation(() =>
    driverLean({ _id: "tech-1", disabledAt: null, isActive: true })
  );
  mocks.deliveryClientId.mockImplementation(
    async (booking: { userId?: unknown }) => booking.userId ?? null
  );
  mocks.bookingUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  mocks.paymentFind.mockReturnValue({
    select: () => ({ lean: async () => [] }),
  });
  mocks.couponFindOne.mockReturnValue({
    select: () => ({ lean: async () => null }),
  });
  mocks.getSession.mockResolvedValue({
    id: "admin-1",
    email: "ops@example.com",
    role: "admin",
    adminTier: "full",
  });
  mocks.bookingFindOne.mockImplementation(() => lean(sarahBooking()));
  mocks.bookingFindOneAndUpdate.mockImplementation((_filter, update) => {
    const set = (update as { $set?: Record<string, unknown> }).$set ?? {};
    return lean(sarahBooking(set));
  });
});

describe("PATCH /api/bookings/[id] loyalty punch", () => {
  it("punches once when Sarah's booking is marked DELIVERED", async () => {
    const res = await patch({ status: "DELIVERED" });

    expect(res.status).toBe(200);
    expect(mocks.punchOnce).toHaveBeenCalledTimes(1);
    expect(mocks.punchOnce).toHaveBeenCalledWith({
      id: "SC-SARAH",
      userId: sarahId,
    });
    expect(mocks.creditReferrerOnce).toHaveBeenCalledTimes(1);
    expect(mocks.creditReferrerOnce).toHaveBeenCalledWith({
      id: "SC-SARAH",
      userId: sarahId,
    });
    expect(mocks.punchOnce.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.creditReferrerOnce.mock.invocationCallOrder[0]
    );
  });

  it("punches the client the booking was relinked to", async () => {
    const nomsaId = "507f1f77bcf86cd799439099";
    mocks.deliveryClientId.mockResolvedValue(nomsaId);

    const res = await patch({ status: "DELIVERED" });

    expect(res.status).toBe(200);
    expect(mocks.punchOnce).toHaveBeenCalledWith({
      id: "SC-SARAH",
      userId: nomsaId,
    });
    expect(mocks.creditReferrerOnce).toHaveBeenCalledWith({
      id: "SC-SARAH",
      userId: nomsaId,
    });
  });

  it("calls the same punch when a technician marks the job delivered", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });

    const res = await patch({ status: "DELIVERED" });

    expect(res.status).toBe(200);
    expect(mocks.punchOnce).toHaveBeenCalledTimes(1);
    expect(mocks.punchOnce).toHaveBeenCalledWith({
      id: "SC-SARAH",
      userId: sarahId,
    });
  });

  it("does not punch when status becomes COLLECTED", async () => {
    mocks.bookingFindOne.mockImplementation(() =>
      lean(sarahBooking({ status: "SCHEDULED" }))
    );

    const res = await patch({ status: "COLLECTED" });

    expect(res.status).toBe(200);
    expect(mocks.punchOnce).not.toHaveBeenCalled();
    expect(mocks.creditReferrerOnce).not.toHaveBeenCalled();
    const update = mocks.bookingFindOneAndUpdate.mock.calls[0][1] as {
      $set: Record<string, unknown>;
    };
    expect(update.$set).toEqual({ status: "COLLECTED" });
    expect(update.$set).not.toHaveProperty("measuredQuote");
    expect(update.$set).not.toHaveProperty("billing");
  });

  it("refuses collection status updates when no client signature is recorded", async () => {
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          status: "SCHEDULED",
          collectionConfirmation: undefined,
        })
      )
    );

    const res = await patch({ status: "COLLECTED" });

    expect(res.status).toBe(409);
    expect(mocks.bookingFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("refuses delivery status updates without the client's confirmation", async () => {
    mocks.bookingFindOne.mockImplementation(() =>
      lean(sarahBooking({ deliveryConfirmation: undefined }))
    );

    const res = await patch({ status: "DELIVERED" });

    expect(res.status).toBe(409);
    expect(mocks.bookingFindOneAndUpdate).not.toHaveBeenCalled();
    expect(mocks.punchOnce).not.toHaveBeenCalled();
  });

  it("lets a full admin mark a job collected without a rug tag", async () => {
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          status: "SCHEDULED",
          rug: { type: "Persian", areaSqM: 6 },
        })
      )
    );

    const res = await patch({ status: "COLLECTED" });

    expect(res.status).toBe(200);
    expect(mocks.bookingFindOneAndUpdate).toHaveBeenCalled();
  });

  it("refuses a technician who marks a job collected without a rug tag", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          status: "SCHEDULED",
          rug: { type: "Persian", areaSqM: 6 },
        })
      )
    );

    const res = await patch({ status: "COLLECTED" });
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.error).toBe(
      "Attach a rug tag before marking this job collected."
    );
    expect(mocks.bookingFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("lets a technician mark a job collected without collection photos", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          status: "SCHEDULED",
          rug: { type: "Persian", areaSqM: 6, tagCode: "SC-RUG-1" },
        })
      )
    );

    const res = await patch({ status: "COLLECTED" });

    expect(res.status).toBe(200);
    expect(mocks.bookingFindOneAndUpdate).toHaveBeenCalled();
  });

  it("restores the previous status when the punch cannot be saved", async () => {
    mocks.punchOnce.mockRejectedValue(new Error("Could not award the loyalty punch."));
    mocks.deleteBookingSignature.mockResolvedValue(undefined);

    const res = await patch({ status: "DELIVERED" });
    const payload = await res.json();

    expect(res.status).toBe(409);
    expect(payload.error).toBe(
      "Delivery could not be finished because loyalty punches failed. The stop was reopened — ask the client to sign again."
    );
    expect(mocks.creditReferrerOnce).not.toHaveBeenCalled();
    expect(mocks.bookingUpdateOne).toHaveBeenCalledWith(
      { id: "SC-SARAH", status: "DELIVERED" },
      {
        $set: { status: "READY" },
        $unset: { deliveryConfirmation: "" },
      }
    );
    expect(mocks.deleteBookingSignature).toHaveBeenCalledWith(
      "booking-signatures/2026/10/22222222-2222-4222-8222-222222222222.png"
    );
  });

  it("keeps DELIVERED when the referrer credit cannot be saved", async () => {
    mocks.creditReferrerOnce.mockRejectedValue(
      new Error("Could not credit the referrer.")
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await patch({ status: "DELIVERED" });
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.status).toBe("DELIVERED");
    expect(mocks.punchOnce).toHaveBeenCalledTimes(1);
    expect(mocks.creditReferrerOnce).toHaveBeenCalledTimes(1);
    expect(mocks.bookingUpdateOne).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("records the status change for email and still returns the new status when email throws", async () => {
    const res = await patch({ status: "DELIVERED" });
    expect(res.status).toBe(200);
    expect(notifyAfterBookingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        previousStatus: "READY",
        clientUserId: sarahId,
        loyaltyUserId: sarahId,
      })
    );

    vi.mocked(notifyAfterBookingUpdate).mockClear();
    mocks.bookingFindOne.mockImplementation(() =>
      lean(sarahBooking({ status: "DELIVERED" }))
    );
    mocks.punchOnce.mockResolvedValue(false);
    const again = await patch({ status: "DELIVERED" });
    expect(again.status).toBe(200);
    expect(notifyAfterBookingUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        previousStatus: "DELIVERED",
        loyaltyUserId: null,
      })
    );

    vi.mocked(notifyAfterBookingUpdate).mockRejectedValueOnce(new Error("smtp down"));
    mocks.bookingFindOne.mockImplementation(() => lean(sarahBooking()));
    mocks.punchOnce.mockResolvedValue(true);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failedMail = await patch({ status: "DELIVERED" });
    expect(failedMail.status).toBe(200);
    expect((await failedMail.json()).status).toBe("DELIVERED");
    errorSpy.mockRestore();
  });

  it("does not punch when only paymentStatus becomes PAID", async () => {
    const res = await patch({ paymentStatus: "PAID" });

    expect(res.status).toBe(200);
    expect(mocks.punchOnce).not.toHaveBeenCalled();
    expect(mocks.creditReferrerOnce).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/bookings/[id] driver assignment email", () => {
  it("emails the new driver and still saves when that email throws", async () => {
    mocks.bookingFindOne.mockImplementation(() =>
      lean(sarahBooking({ status: "BOOKED", updatedAt: new Date("2026-09-01T08:00:00.000Z") }))
    );

    const res = await patch({ assignedDriverId: "driver_thabo" });
    expect(res.status).toBe(200);
    expect(notifyDriverAssigned).toHaveBeenCalledWith(
      expect.objectContaining({
        previousDriverId: "driver_mark",
        nextDriverId: "driver_thabo",
      })
    );

    vi.mocked(notifyDriverAssigned).mockClear();
    const same = await patch({ assignedDriverId: "driver_mark" });
    expect(same.status).toBe(200);
    expect(notifyDriverAssigned).not.toHaveBeenCalled();

    vi.mocked(notifyDriverAssigned).mockClear();
    const cleared = await patch({ assignedDriverId: null });
    expect(cleared.status).toBe(200);
    expect(notifyDriverAssigned).not.toHaveBeenCalled();

    vi.mocked(notifyDriverAssigned).mockRejectedValueOnce(new Error("smtp down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failed = await patch({ assignedDriverId: "driver_thabo" });
    expect(failed.status).toBe(200);
    expect((await failed.json()).assignedDriverId).toBe("driver_thabo");
    errorSpy.mockRestore();
  });

  it("does not email the driver when only the status changes", async () => {
    const res = await patch({ status: "CLEANING" });
    expect(res.status).toBe(200);
    expect(notifyDriverAssigned).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/bookings/[id] measured size", () => {
  function technician() {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
  }

  it("does not save a size when the driver marks the rug collected", async () => {
    technician();
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          status: "SCHEDULED",
          rug: {
            type: "Persian",
            widthM: null,
            lengthM: null,
            areaSqM: 0,
            tagCode: "SC-RUG-1",
            collectionPhotos: [
              "rug-photos/2026/12/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg",
              "rug-photos/2026/12/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff.jpg",
            ],
          },
        })
      )
    );

    const res = await patch({
      status: "COLLECTED",
      widthM: 2,
      lengthM: 3,
      estimatedPriceMin: 1,
      amountDueCents: 1,
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Correct the size on the job before you mark it collected.",
    });
    expect(mocks.bookingFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("marks a scheduled job collected without changing the saved size", async () => {
    technician();
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          status: "SCHEDULED",
          rug: {
            type: "Persian",
            widthM: 5,
            lengthM: 4,
            areaSqM: 20,
            tagCode: "SC-RUG-1",
            collectionPhotos: [
              "rug-photos/2026/12/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg",
              "rug-photos/2026/12/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff.jpg",
            ],
          },
        })
      )
    );

    const res = await patch({ status: "COLLECTED" });

    expect(res.status).toBe(200);
    const update = mocks.bookingFindOneAndUpdate.mock.calls[0][1] as {
      $set: Record<string, unknown>;
    };
    expect(update.$set).toEqual({ status: "COLLECTED" });
    expect(update.$set).not.toHaveProperty("measuredQuote");
    expect(update.$set).not.toHaveProperty("rug.widthM");
  });
});

describe("PATCH /api/bookings/[id] pickup rug details", () => {
  it("lets the assigned technician update rug color and special notes before collection", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
    mocks.bookingFindOne.mockImplementation(() =>
      lean(sarahBooking({ status: "SCHEDULED" }))
    );

    const res = await patch({ rugColor: "  Blue and cream  ", specialNotes: "  Loose fringe  " });

    expect(res.status).toBe(200);
    expect(mocks.bookingFindOneAndUpdate).toHaveBeenCalledWith(
      { id: "SC-SARAH" },
      {
        $set: expect.objectContaining({
          "rug.color": "Blue and cream",
          "rug.specialNotes": "Loose fringe",
          rugs: [
            expect.objectContaining({
              id: "rug-1",
              color: "Blue and cream",
              specialNotes: "Loose fringe",
            }),
          ],
        }),
      },
      { new: true, runValidators: true }
    );
  });

  it("lets the assigned technician update rug details on a booked job", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
    mocks.bookingFindOne.mockImplementation(() =>
      lean(sarahBooking({ status: "BOOKED" }))
    );

    const res = await patch({ rugColor: "Blue", specialNotes: "Loose fringe" });

    expect(res.status).toBe(200);
    expect(mocks.bookingFindOneAndUpdate).toHaveBeenCalledWith(
      { id: "SC-SARAH" },
      {
        $set: expect.objectContaining({
          "rug.color": "Blue",
          "rug.specialNotes": "Loose fringe",
          rugs: [
            expect.objectContaining({
              id: "rug-1",
              color: "Blue",
              specialNotes: "Loose fringe",
            }),
          ],
        }),
      },
      { new: true, runValidators: true }
    );
  });

  it("updates colour on the chosen rug line without rewriting sibling rugs", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          status: "SCHEDULED",
          rugs: [
            {
              id: "line-a",
              type: "Persian",
              areaSqM: 6,
              addOns: { odourRemoval: false, stainProtection: false },
              estimatedPriceMin: 720,
              estimatedPriceMax: 864,
            },
            {
              id: "line-b",
              type: "Kilim",
              areaSqM: 2,
              addOns: { odourRemoval: false, stainProtection: false },
              estimatedPriceMin: 160,
              estimatedPriceMax: 192,
            },
          ],
        })
      )
    );

    const res = await patch({
      rugId: "line-b",
      rugColor: "Red",
      specialNotes: "Corner wear",
    });

    expect(res.status).toBe(200);
    expect(mocks.bookingFindOneAndUpdate).toHaveBeenCalledWith(
      { id: "SC-SARAH" },
      {
        $set: {
          "rugs.$[rugLine].color": "Red",
          "rugs.$[rugLine].specialNotes": "Corner wear",
        },
      },
      {
        new: true,
        runValidators: true,
        arrayFilters: [{ "rugLine.id": "line-b" }],
      }
    );
  });

  it("rejects pickup rug detail edits after collection", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
    mocks.bookingFindOne.mockImplementation(() =>
      lean(sarahBooking({ status: "COLLECTED" }))
    );

    const res = await patch({ specialNotes: "Loose fringe" });

    expect(res.status).toBe(409);
    expect(mocks.bookingFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("lets the assigned technician save collection photos for a rug", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
    mocks.bookingFindOne.mockImplementation(() =>
      lean(sarahBooking({ status: "SCHEDULED" }))
    );
    const photos = [
      "rug-photos/2026/12/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg",
      "rug-photos/2026/12/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff.jpg",
    ];

    const res = await patch({
      collectionPhotos: photos,
    });

    expect(res.status).toBe(200);
    expect(mocks.bookingFindOneAndUpdate).toHaveBeenCalledWith(
      { id: "SC-SARAH" },
      {
        $set: expect.objectContaining({
          "rug.collectionPhotos": photos,
        }),
      },
      { new: true, runValidators: true }
    );
  });

  it("does not allow clients to update pickup rug details", async () => {
    mocks.getSession.mockResolvedValue({ id: sarahId, role: "client" });

    const res = await patch({ rugColor: "Blue" });

    expect(res.status).toBe(403);
    expect(mocks.bookingFindOne).not.toHaveBeenCalled();
  });
});

describe("GET /api/bookings/[id] job vehicles", () => {
  const quantum = { label: "Toyota Quantum", plate: "CA 555-001" };
  const np200 = { label: "Nissan NP200", plate: "CA 123-456" };

  beforeEach(() => {
    mocks.listDayVehiclesForDriver.mockResolvedValue([quantum]);
    mocks.vehiclesByDriverId.mockResolvedValue(
      new Map([["driver_mark", np200]])
    );
  });

  it("attaches day-log and standing vehicles for a full admin", async () => {
    const res = await get();
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.dayVehicles).toEqual([quantum]);
    expect(payload.standingVehicle).toEqual(np200);
    expect(mocks.listDayVehiclesForDriver).toHaveBeenCalledWith(
      "driver_mark",
      "2026-10-26"
    );
  });

  it("attaches day-log and standing vehicles for the assigned technician", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });

    const res = await get();
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.dayVehicles).toEqual([quantum]);
    expect(payload.standingVehicle).toEqual(np200);
  });

  it("omits job vehicles on a public tracking GET", async () => {
    mocks.getSession.mockResolvedValue(null);

    const res = await get();
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).not.toHaveProperty("dayVehicles");
    expect(payload).not.toHaveProperty("standingVehicle");
    expect(mocks.listDayVehiclesForDriver).not.toHaveBeenCalled();
  });

  it("omits job vehicles for the owning client", async () => {
    mocks.getSession.mockResolvedValue({
      id: sarahId,
      email: "sarah@example.com",
      role: "client",
    });

    const res = await get();
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload).not.toHaveProperty("dayVehicles");
    expect(payload).not.toHaveProperty("standingVehicle");
    expect(mocks.listDayVehiclesForDriver).not.toHaveBeenCalled();
  });

  it("still returns the booking when day-log lookup fails", async () => {
    mocks.listDayVehiclesForDriver.mockRejectedValue(
      new Error("vehicleDayUses unavailable")
    );
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const res = await get();
    const payload = await res.json();

    expect(res.status).toBe(200);
    expect(payload.id).toBe("SC-SARAH");
    expect(payload.dayVehicles).toEqual([]);
    expect(payload.standingVehicle).toBeNull();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

const RUG_KEY =
  "rug-photos/2026/10/11111111-1111-4111-8111-111111111111.jpg";

describe("GET /api/bookings/[id] rug photos", () => {
  beforeEach(() => {
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          rug: {
            type: "Persian",
            areaSqM: 6,
            photos: [RUG_KEY],
            labelPhotos: [RUG_KEY],
            collectionPhotos: [RUG_KEY],
          },
        })
      )
    );
  });

  it("gives a full admin a short-lived photo URL", async () => {
    const res = await get();
    const payload = await res.json();
    expect(res.status).toBe(200);
    expect(payload.rug.photos).toEqual([
      `https://signed.example/${RUG_KEY}?expires=900`,
    ]);
    expect(payload.rug.labelPhotos).toEqual(payload.rug.photos);
    expect(payload.rug.collectionPhotos).toEqual(payload.rug.photos);
    expect(JSON.stringify(payload)).not.toContain(`"${RUG_KEY}"`);
  });

  it("gives the assigned technician and the owning client the same kind of URL", async () => {
    mocks.getSession.mockResolvedValue({
      id: "tech-1",
      email: "mark@example.com",
      role: "technician",
      driverProfileId: "driver_mark",
    });
    const tech = await (await get()).json();
    expect(tech.rug.photos[0]).toContain("https://signed.example/");

    mocks.getSession.mockResolvedValue({
      id: sarahId,
      email: "sarah@example.com",
      role: "client",
    });
    const owner = await (await get()).json();
    expect(owner.rug.photos[0]).toContain("https://signed.example/");
  });

  it("does not give a photo URL to another client, another technician, or a public link", async () => {
    mocks.getSession.mockResolvedValue({
      id: "507f1f77bcf86cd799439099",
      email: "other@example.com",
      role: "client",
    });
    expect((await get()).status).toBe(403);

    mocks.getSession.mockResolvedValue({
      id: "tech-2",
      email: "other-tech@example.com",
      role: "technician",
      driverProfileId: "driver_other",
    });
    expect((await get()).status).toBe(403);

    mocks.getSession.mockResolvedValue(null);
    const payload = await (await get()).json();
    expect(payload.rug.photos).toEqual([]);
    expect(payload.rug.labelPhotos).toEqual([]);
    expect(payload.rug.collectionPhotos).toEqual([]);
    expect(JSON.stringify(payload)).not.toContain("rug-photos/");
    expect(JSON.stringify(payload)).not.toContain("signed.example");
  });

  it("returns client rug details without exposing ops internal notes", async () => {
    mocks.getSession.mockResolvedValue({
      id: sarahId,
      email: "sarah@example.com",
      role: "client",
    });
    mocks.bookingFindOne.mockImplementation(() =>
      lean(
        sarahBooking({
          rug: {
            type: "Persian",
            color: "Blue and cream",
            specialNotes: "Loose fringe",
            areaSqM: 6,
            photos: [],
            labelPhotos: [],
          },
          notes: [{ id: "ops-note", body: "Ops only", author: "Admin", createdAt: "2026-10-01" }],
        })
      )
    );

    const payload = await (await get()).json();

    expect(payload.rug.color).toBe("Blue and cream");
    expect(payload.rug.specialNotes).toBe("Loose fringe");
    expect(payload).not.toHaveProperty("notes");
  });

  it("never exposes stored signature keys or links to a client", async () => {
    mocks.getSession.mockResolvedValue({
      id: sarahId,
      email: "sarah@example.com",
      role: "client",
    });

    const payload = await (await get()).json();
    const serialized = JSON.stringify(payload);

    expect(serialized).not.toContain("booking-signatures/");
    expect(serialized).not.toContain("signatureUrl");
    expect(payload).not.toHaveProperty("collectionConfirmation");
    expect(payload).not.toHaveProperty("deliveryConfirmation");
  });
});
