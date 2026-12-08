import { beforeEach, describe, expect, it, vi } from "vitest";
import "./route";
import { estimateBookingPrice } from "@/lib/bookingEstimate";
import {
  applyCoupon,
  estimateQuoteMidpointCents,
} from "@/lib/promotion/applyCoupon";
import { getSession } from "@/lib/session";

const bookingFindOne = vi.fn();
const bookingCreate = vi.fn();
const couponFindOne = vi.fn();
const couponFindOneAndUpdate = vi.fn();
const couponUpdateOne = vi.fn();
const paymentCreate = vi.fn();

vi.mock("@/lib/mongodb", () => ({
  connectDB: vi.fn(async () => undefined),
}));

vi.mock("@/lib/session", () => ({
  getSession: vi.fn(async () => null),
}));

vi.mock("@/lib/createNewBookingAlert", () => ({
  createNewBookingAlert: vi.fn(async () => undefined),
}));

vi.mock("@/lib/email/bookingNotifications", () => ({
  notifyBookingConfirmed: vi.fn(async () => undefined),
}));

vi.mock("@/lib/email/staffNotifications", () => ({
  notifyAdminTeamNewBooking: vi.fn(async () => undefined),
}));

vi.mock("@/models/Booking", () => ({
  Booking: {
    findOne: (...args: unknown[]) => bookingFindOne(...args),
    create: (...args: unknown[]) => bookingCreate(...args),
  },
}));

vi.mock("@/models/Coupon", () => ({
  Coupon: {
    findOne: (...args: unknown[]) => couponFindOne(...args),
    findOneAndUpdate: (...args: unknown[]) => couponFindOneAndUpdate(...args),
    updateOne: (...args: unknown[]) => couponUpdateOne(...args),
  },
}));

vi.mock("@/models/Payment", () => ({
  Payment: {
    create: (...args: unknown[]) => paymentCreate(...args),
  },
}));

function couponLookup(doc: Record<string, unknown> | null) {
  couponFindOne.mockReturnValue({
    select: () => ({ lean: async () => doc }),
  });
}

function post(extra: Record<string, unknown> = {}) {
  return new Request("http://localhost/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: "SC-2026-0001",
      customer: {
        id: "guest-1",
        name: "Amina",
        phone: "0820000000",
        email: "amina@example.com",
      },
      suburb: "Sea Point",
      addressLine1: "1 Main",
      city: "Cape Town",
      collectionDate: "2026-10-06",
      collectionSlot: "MORNING",
      rug: {
        type: "Persian",
        widthM: 2,
        lengthM: 3,
        areaSqM: 999,
        photos: [],
      },
      addOns: { odourRemoval: false, stainProtection: true },
      estimatedPriceMin: 1,
      estimatedPriceMax: 1,
      promotion: { discountCents: 1, amountDueCents: 50 },
      status: "BOOKED",
      paymentStatus: "PAID",
      ...extra,
    }),
  });
}

function writtenPayload(): Record<string, unknown> {
  return bookingCreate.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

const sarahId = "507f1f77bcf86cd799439011";

describe("POST /api/bookings confirm coupon", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockReset();
    vi.mocked(getSession).mockResolvedValue(null);
    bookingFindOne.mockReset();
    bookingCreate.mockReset();
    couponFindOne.mockReset();
    couponFindOneAndUpdate.mockReset();
    couponUpdateOne.mockReset();
    paymentCreate.mockReset();
    bookingFindOne.mockReturnValue({
      select: () => ({ lean: async () => null }),
    });
    bookingCreate.mockImplementation(async (payload: Record<string, unknown>) => ({
      toObject: () => ({ ...payload }),
    }));
    couponLookup(null);
    couponUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  });

  it("stores server discount math and stays unpaid, ignoring the posted total", async () => {
    couponLookup({
      _id: "coupon-1",
      code: "SPARK10",
      active: true,
      type: "PERCENT",
      value: 10,
      redeemedCount: 0,
      maxRedemptions: 10,
    });
    couponFindOneAndUpdate.mockResolvedValue({ code: "SPARK10", redeemedCount: 1 });

    const { POST } = await import("./route");
    const res = await POST(post({ couponCode: "SPARK10" }));
    expect(res.status).toBe(200);

    const estimate = estimateBookingPrice({
      rug: { type: "Persian", widthM: 2, lengthM: 3, areaSqM: 6 },
      addOns: { odourRemoval: false, stainProtection: true },
    });
    const applied = applyCoupon(
      { type: "PERCENT", value: 10 },
      estimate.totalMin,
      estimate.totalMax
    );
    const payload = writtenPayload();
    const collectionFeeRand = payload.collectionFeeRand;
    expect(payload.collectionTrips).toBe(2);
    expect(collectionFeeRand).toEqual(expect.any(Number));
    expect(Number(collectionFeeRand)).toBeGreaterThan(0);
    expect(payload.promotion).toEqual({
      couponId: "coupon-1",
      code: "SPARK10",
      discountCents: applied.discountCents,
      amountDueCents:
        estimateQuoteMidpointCents(applied.estimateMin, applied.estimateMax) +
        Number(collectionFeeRand) * 100,
    });
    expect(payload.couponCode).toBe("SPARK10");
    expect(payload.estimatedPriceMin).toBe(applied.estimateMin + Number(collectionFeeRand));
    expect(payload.estimatedPriceMax).toBe(applied.estimateMax + Number(collectionFeeRand));
    const lines = payload.rugs as { estimatedPriceMin: number; estimatedPriceMax: number }[];
    expect(lines[0].estimatedPriceMin).toBe(estimate.totalMin);
    expect(lines[0].estimatedPriceMax).toBe(estimate.totalMax);
    expect(payload.paymentStatus).toBe("UNPAID");
    expect(payload.promotion).not.toMatchObject({ discountCents: 1 });
    expect(couponFindOneAndUpdate).toHaveBeenCalledWith(
      { code: "SPARK10", ownerUserId: null, redeemedCount: { $lt: 10 } },
      { $inc: { redeemedCount: 1 } }
    );
    expect(couponUpdateOne).not.toHaveBeenCalled();
    expect(paymentCreate).not.toHaveBeenCalled();
  });

  it("server-prices bookings without a coupon and drops a posted promotion", async () => {
    const { POST } = await import("./route");
    const res = await POST(post());
    expect(res.status).toBe(200);
    const estimate = estimateBookingPrice({
      rug: { type: "Persian", widthM: 2, lengthM: 3, areaSqM: 6 },
      addOns: { odourRemoval: false, stainProtection: true },
    });
    const payload = writtenPayload();
    const collectionFeeRand = Number(payload.collectionFeeRand);
    expect(payload.promotion).toBeUndefined();
    expect(payload.couponCode).toBeUndefined();
    expect(payload.collectionTrips).toBe(2);
    expect(collectionFeeRand).toBeGreaterThan(0);
    expect(payload.estimatedPriceMin).toBe(estimate.totalMin + collectionFeeRand);
    expect(payload.estimatedPriceMax).toBe(estimate.totalMax + collectionFeeRand);
    expect(payload.paymentStatus).toBe("UNPAID");
    expect(payload.estimatedPriceMin).not.toBe(1);
    const rugs = payload.rugs as {
      id: string;
      type: string;
      areaSqM: number;
      addOns: { stainProtection: boolean };
      estimatedPriceMin: number;
      estimatedPriceMax: number;
    }[];
    expect(rugs).toHaveLength(1);
    expect(rugs[0].id).toEqual(expect.any(String));
    expect(rugs[0].id).not.toBe("rug-1");
    expect(rugs[0]).toMatchObject({
      type: "Persian",
      areaSqM: 6,
      addOns: { odourRemoval: false, stainProtection: true },
      estimatedPriceMin: estimate.totalMin,
      estimatedPriceMax: estimate.totalMax,
    });
    expect(paymentCreate).not.toHaveBeenCalled();
  });

  it("does not accept a posted status or forged signature confirmations", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      post({
        status: "DELIVERED",
        collectionConfirmation: {
          signatureKey:
            "booking-signatures/2026/10/11111111-1111-4111-8111-111111111111.png",
          driverName: "Forged",
          confirmedAt: new Date().toISOString(),
        },
        deliveryConfirmation: {
          confirmed: true,
          clientName: "Forged",
          signatureKey:
            "booking-signatures/2026/10/22222222-2222-4222-8222-222222222222.png",
          confirmedAt: new Date().toISOString(),
        },
      })
    );

    expect(res.status).toBe(200);
    const payload = writtenPayload();
    expect(payload.status).toBe("BOOKED");
    expect(payload.collectionConfirmation).toBeUndefined();
    expect(payload.deliveryConfirmation).toBeUndefined();
  });

  it("prices each posted rug and ignores the posted line prices", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      post({
        rug: { type: "Wool", widthM: 9, lengthM: 9, areaSqM: 1 },
        rugs: [
          {
            id: "line-a",
            type: "Persian",
            widthM: 2,
            lengthM: 3,
            areaSqM: 1,
            estimatedPriceMin: 1,
            addOns: { odourRemoval: false, stainProtection: false },
          },
          {
            id: "line-b",
            type: "Kilim",
            widthM: 1,
            lengthM: 2,
            estimatedPriceMin: 5,
            addOns: { odourRemoval: true, stainProtection: false },
          },
        ],
      })
    );
    expect(res.status).toBe(200);
    const persian = estimateBookingPrice({
      rug: { type: "Persian", widthM: 2, lengthM: 3, areaSqM: 6 },
      addOns: { odourRemoval: false, stainProtection: false },
    });
    const kilim = estimateBookingPrice({
      rug: { type: "Kilim", widthM: 1, lengthM: 2, areaSqM: 2 },
      addOns: { odourRemoval: true, stainProtection: false },
    });
    const payload = writtenPayload();
    const rugs = payload.rugs as {
      id: string;
      type: string;
      estimatedPriceMin: number;
      areaSqM: number;
    }[];
    expect(rugs.map((line) => line.id)).toEqual(["line-a", "line-b"]);
    expect(rugs[0].estimatedPriceMin).toBe(persian.totalMin);
    expect(rugs[1].estimatedPriceMin).toBe(kilim.totalMin);
    expect(rugs[0].estimatedPriceMin).not.toBe(1);
    const collectionFeeRand = Number(payload.collectionFeeRand);
    expect(payload.estimatedPriceMin).toBe(
      persian.totalMin + kilim.totalMin + collectionFeeRand
    );
    expect(payload.rug).toMatchObject({ type: "Persian", areaSqM: 6 });
    expect(payload.addOns).toMatchObject({
      odourRemoval: false,
      stainProtection: false,
    });
  });

  it("persists the client's rug color and special notes", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      post({
        rug: {
          type: "Persian",
          color: "Blue and cream",
          specialNotes: "Loose fringe near one corner",
          widthM: 2,
          lengthM: 3,
          areaSqM: 999,
          photos: [],
        },
      })
    );

    expect(res.status).toBe(200);
    expect(writtenPayload().rug).toMatchObject({
      color: "Blue and cream",
      specialNotes: "Loose fringe near one corner",
      areaSqM: 6,
    });
  });

  it("rejects oversized special notes during booking creation", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      post({
        rug: {
          type: "Persian",
          color: "",
          specialNotes: "x".repeat(1001),
          widthM: 2,
          lengthM: 3,
          areaSqM: 6,
          photos: [],
        },
      })
    );

    expect(res.status).toBe(400);
    expect(bookingCreate).not.toHaveBeenCalled();
  });

  it("rejects create when the booking id already exists", async () => {
    bookingFindOne.mockReturnValue({
      select: () => ({ lean: async () => ({ _id: "existing" }) }),
    });
    couponLookup({
      _id: "coupon-1",
      code: "SPARK10",
      active: true,
      type: "PERCENT",
      value: 10,
      redeemedCount: 0,
      maxRedemptions: 1,
    });

    const { POST } = await import("./route");
    const res = await POST(post({ couponCode: "SPARK10" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "A booking with this id already exists",
    });
    expect(bookingCreate).not.toHaveBeenCalled();
    expect(couponFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("does not store a promotion when the code is already fully redeemed", async () => {
    couponLookup({
      _id: "coupon-1",
      code: "SPARK10",
      active: true,
      type: "PERCENT",
      value: 10,
      redeemedCount: 1,
      maxRedemptions: 1,
    });

    const { POST } = await import("./route");
    const res = await POST(post({ couponCode: "SPARK10" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "This coupon has been fully used (1/1)",
    });
    expect(bookingCreate).not.toHaveBeenCalled();
    expect(couponFindOneAndUpdate).not.toHaveBeenCalled();
    expect(paymentCreate).not.toHaveBeenCalled();
  });

  it("does not store a promotion when the redemption cap is lost at claim time", async () => {
    couponLookup({
      _id: "coupon-1",
      code: "SPARK10",
      active: true,
      type: "PERCENT",
      value: 10,
      redeemedCount: 0,
      maxRedemptions: 1,
    });
    couponFindOneAndUpdate.mockResolvedValue(null);

    const { POST } = await import("./route");
    const res = await POST(post({ couponCode: "SPARK10" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "This coupon has been fully used (1/1)",
    });
    expect(bookingCreate).not.toHaveBeenCalled();
    expect(paymentCreate).not.toHaveBeenCalled();
  });

  it("counts one redemption on confirm and ignores a posted hold id", async () => {
    couponLookup({
      _id: "coupon-1",
      code: "SPARK10",
      active: true,
      type: "PERCENT",
      value: 10,
      redeemedCount: 0,
      maxRedemptions: 1,
    });
    couponFindOneAndUpdate.mockResolvedValue({ code: "SPARK10", redeemedCount: 1 });

    const { POST } = await import("./route");
    const res = await POST(
      post({ couponCode: "SPARK10", couponHoldId: "hold-spark10" })
    );
    expect(res.status).toBe(200);
    expect(couponFindOneAndUpdate).toHaveBeenCalledWith(
      { code: "SPARK10", ownerUserId: null, redeemedCount: { $lt: 1 } },
      { $inc: { redeemedCount: 1 } }
    );
    expect(writtenPayload().promotion).toMatchObject({
      couponId: "coupon-1",
      code: "SPARK10",
    });
    expect(writtenPayload().couponHoldId).toBeUndefined();
    expect(writtenPayload().paymentStatus).toBe("UNPAID");
    expect(paymentCreate).not.toHaveBeenCalled();
  });

  it("rejects a coupon when rug dimensions are missing", async () => {
    couponLookup({
      _id: "coupon-1",
      code: "SPARK10",
      active: true,
      type: "PERCENT",
      value: 10,
      redeemedCount: 0,
      maxRedemptions: 10,
    });

    const { POST } = await import("./route");
    const res = await POST(
      post({
        couponCode: "SPARK10",
        rug: { type: "Persian", widthM: null, lengthM: null, areaSqM: 6, photos: [] },
      })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Rug width and length are required to apply a coupon",
    });
    expect(bookingCreate).not.toHaveBeenCalled();
    expect(couponFindOneAndUpdate).not.toHaveBeenCalled();
  });

  it("rejects a full coupon even when the caller sends an old hold id", async () => {
    couponLookup({
      _id: "coupon-1",
      code: "SPARK10",
      active: true,
      type: "PERCENT",
      value: 10,
      redeemedCount: 1,
      maxRedemptions: 1,
    });

    const { POST } = await import("./route");
    const res = await POST(
      post({ couponCode: "SPARK10", couponHoldId: "hold-spark10" })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "This coupon has been fully used (1/1)",
    });
    expect(bookingCreate).not.toHaveBeenCalled();
    expect(couponFindOneAndUpdate).not.toHaveBeenCalled();
    expect(paymentCreate).not.toHaveBeenCalled();
  });

  it("rejects another client's booking that uses Sarah's personal code", async () => {
    vi.mocked(getSession).mockResolvedValue({
      id: "507f1f77bcf86cd799439012",
      email: "lee@example.com",
      role: "client",
    });
    couponLookup({
      _id: "coupon-sarah",
      code: "RWDSARAH",
      active: true,
      type: "FIXED_CENTS",
      value: 50000,
      redeemedCount: 0,
      maxRedemptions: 1,
      ownerUserId: sarahId,
    });

    const { POST } = await import("./route");
    const res = await POST(post({ couponCode: "RWDSARAH" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "That coupon code isn't valid" });
    expect(bookingCreate).not.toHaveBeenCalled();
  });

  it("claims Sarah's personal code only for Sarah", async () => {
    vi.mocked(getSession).mockResolvedValue({
      id: sarahId,
      email: "sarah@example.com",
      role: "client",
    });
    couponLookup({
      _id: "coupon-sarah",
      code: "RWDSARAH",
      active: true,
      type: "FIXED_CENTS",
      value: 50000,
      redeemedCount: 0,
      maxRedemptions: 1,
      ownerUserId: sarahId,
    });
    couponFindOneAndUpdate.mockResolvedValue({
      code: "RWDSARAH",
      redeemedCount: 1,
    });

    const { POST } = await import("./route");
    const res = await POST(post({ couponCode: "RWDSARAH" }));
    expect(res.status).toBe(200);
    expect(couponFindOneAndUpdate).toHaveBeenCalledWith(
      {
        code: "RWDSARAH",
        ownerUserId: sarahId,
        redeemedCount: { $lt: 1 },
      },
      { $inc: { redeemedCount: 1 } }
    );
    expect(writtenPayload().userId).toBe(sarahId);
  });

  it("stores an uploaded photo key and rejects a blob or outside link", async () => {
    const key =
      "rug-photos/2026/10/11111111-1111-4111-8111-111111111111.jpg";
    const rug = {
      type: "Persian",
      widthM: 2,
      lengthM: 3,
      areaSqM: 6,
      photos: [key],
      labelPhotos: [] as string[],
    };

    const { POST } = await import("./route");
    const saved = await POST(post({ rug }));
    expect(saved.status).toBe(200);
    expect((writtenPayload().rug as { photos: string[] }).photos).toEqual([key]);

    const blob = await POST(
      post({ rug: { ...rug, photos: ["blob:http://localhost/photo"] } })
    );
    expect(blob.status).toBe(400);
    expect(await blob.json()).toEqual({
      error: "Rug photos must be images uploaded for this booking.",
    });

    const outside = await POST(
      post({
        rug: {
          ...rug,
          labelPhotos: ["https://cdn.example/label.jpg"],
        },
      })
    );
    expect(outside.status).toBe(400);
    expect(bookingCreate).toHaveBeenCalledTimes(1);
  });

  it("accepts office drop-off and collect without a customer address", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      post({
        handoverIn: "dropoff",
        handoverOut: "collect",
        branchKey: "gauteng",
        addressLine1: "",
        suburb: "",
        city: "",
      })
    );
    expect(res.status).toBe(200);
    expect(writtenPayload()).toMatchObject({
      handoverIn: "dropoff",
      handoverOut: "collect",
      branchKey: "gauteng",
      city: "Gauteng",
      suburb: "Kya Sand",
    });
    expect(writtenPayload().collectionSlot).toBeUndefined();
    expect(writtenPayload().collectionFeeRand).toBe(0);
    expect(writtenPayload().collectionTrips).toBe(0);
  });

  it("sends a confirmation for a guest and for a signed-in client", async () => {
    const { notifyBookingConfirmed } = await import(
      "@/lib/email/bookingNotifications"
    );
    vi.mocked(notifyBookingConfirmed).mockClear();
    const { POST } = await import("./route");

    const guest = await POST(post());
    expect(guest.status).toBe(200);
    expect(notifyBookingConfirmed).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifyBookingConfirmed).mock.calls[0]?.[0]).toMatchObject({
      id: "SC-2026-0001",
      customer: { email: "amina@example.com" },
    });

    vi.mocked(getSession).mockResolvedValue({
      id: sarahId,
      email: "amina@example.com",
      role: "client",
    });
    const client = await POST(post({ id: "SC-2026-0002" }));
    expect(client.status).toBe(200);
    expect(notifyBookingConfirmed).toHaveBeenCalledTimes(2);
    expect(vi.mocked(notifyBookingConfirmed).mock.calls[1]?.[0]).toMatchObject({
      id: "SC-2026-0002",
      userId: sarahId,
      customer: { email: "amina@example.com" },
    });
  });

  it("emails the admin team when a booking is created", async () => {
    const { notifyAdminTeamNewBooking } = await import(
      "@/lib/email/staffNotifications"
    );
    vi.mocked(notifyAdminTeamNewBooking).mockClear();
    const { POST } = await import("./route");
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(notifyAdminTeamNewBooking).toHaveBeenCalledTimes(1);
    expect(vi.mocked(notifyAdminTeamNewBooking).mock.calls[0]?.[0]).toMatchObject({
      id: "SC-2026-0001",
      customer: { name: "Amina", email: "amina@example.com" },
    });
  });

  it("still creates the booking when the admin email throws", async () => {
    const { notifyAdminTeamNewBooking } = await import(
      "@/lib/email/staffNotifications"
    );
    vi.mocked(notifyAdminTeamNewBooking).mockRejectedValueOnce(new Error("smtp down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { POST } = await import("./route");
    const res = await POST(post());
    expect(res.status).toBe(200);
    errorSpy.mockRestore();
  });

  it("still creates the booking when the confirmation email throws", async () => {
    const { notifyBookingConfirmed } = await import(
      "@/lib/email/bookingNotifications"
    );
    vi.mocked(notifyBookingConfirmed).mockRejectedValueOnce(new Error("smtp down"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { POST } = await import("./route");
    const res = await POST(post());
    expect(res.status).toBe(200);
    errorSpy.mockRestore();
  });

  it("saves a typed address without inventing a pin when geocoding is not configured", async () => {
    const previous = {
      GOOGLE_MAPS_API_KEY: process.env.GOOGLE_MAPS_API_KEY,
      GOOGLE_PLACES_API_KEY: process.env.GOOGLE_PLACES_API_KEY,
      MAPBOX_ACCESS_TOKEN: process.env.MAPBOX_ACCESS_TOKEN,
      GEOCODER_PROVIDER: process.env.GEOCODER_PROVIDER,
    };
    delete process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.MAPBOX_ACCESS_TOKEN;
    delete process.env.GEOCODER_PROVIDER;
    try {
      const { POST } = await import("./route");
      const res = await POST(post());
      expect(res.status).toBe(200);
      expect(writtenPayload().coordinates).toBeUndefined();
      expect(writtenPayload().coordinatesManual).toBeUndefined();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("keeps a customer pin and drops the manual flag", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      post({
        coordinates: { lat: -33.91812, lng: 18.38451 },
        coordinatesManual: true,
        postalCode: "8005",
      })
    );
    expect(res.status).toBe(200);
    expect(writtenPayload().coordinates).toEqual({
      lat: -33.91812,
      lng: 18.38451,
    });
    expect(writtenPayload().postalCode).toBe("8005");
    expect(writtenPayload().coordinatesManual).toBeUndefined();
  });
});
