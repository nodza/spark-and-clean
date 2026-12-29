import { Booking, BookingStatus, PaymentStatus } from "@/types/booking";

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === "string") return data.error;
  } catch {
    // ignore
  }
  return fallback;
}

function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

class BookingService {
  async getBookings(): Promise<Booking[]> {
    const res = await fetch("/api/bookings", {
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) throw new Error(await readError(res, "Failed to fetch bookings"));
    return res.json();
  }

  async getBookingById(id: string): Promise<Booking | undefined> {
    const res = await fetch(`/api/bookings/${id}`, {
      credentials: "include",
      cache: "no-store",
    });
    if (res.status === 404) return undefined;
    if (res.status === 401) {
      throw httpError("Unauthorized", 401);
    }
    if (res.status === 403) {
      throw httpError("Forbidden", 403);
    }
    if (!res.ok) throw new Error(await readError(res, "Failed to fetch booking"));
    return res.json();
  }

  async createBooking(booking: Booking): Promise<Booking> {
    const res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(booking),
    });
    if (!res.ok) throw new Error(await readError(res, "Failed to create booking"));
    return res.json();
  }

  async updateStatus(
    id: string,
    status: BookingStatus,
    size?: { widthM: number; lengthM: number } | null
  ): Promise<Booking> {
    const payload: {
      status: BookingStatus;
      widthM?: number;
      lengthM?: number;
    } = { status };
    if (
      size &&
      Number.isFinite(size.widthM) &&
      Number.isFinite(size.lengthM)
    ) {
      payload.widthM = size.widthM;
      payload.lengthM = size.lengthM;
    }
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      throw httpError("Unauthorized", 401);
    }
    if (res.status === 403) {
      throw httpError("You can only update your own jobs", 403);
    }
    if (!res.ok) {
      throw httpError(
        await readError(res, "Failed to update status"),
        res.status
      );
    }
    return res.json();
  }

  async completeStop(
    id: string,
    input: {
      status: "COLLECTED" | "DELIVERED";
      signature: string;
      confirmed?: boolean;
      clientName?: string;
      comments?: string;
    }
  ): Promise<Booking> {
    const res = await fetch(`/api/bookings/${id}/confirmation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      throw httpError(
        await readError(res, "Could not save the client confirmation."),
        res.status
      );
    }
    const data = (await res.json()) as { booking: Booking };
    return data.booking;
  }

  /** Assigned driver corrects metres while the job is still scheduled. */
  async saveMeasuredSize(
    id: string,
    size: { widthM: number; lengthM: number; rugId?: string }
  ): Promise<Booking> {
    const res = await fetch(`/api/bookings/${id}/measurement`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        widthM: size.widthM,
        lengthM: size.lengthM,
        ...(size.rugId ? { rugId: size.rugId } : {}),
      }),
    });
    if (res.status === 401) {
      throw httpError("Unauthorized", 401);
    }
    if (res.status === 403) {
      throw httpError("You can only update your own jobs", 403);
    }
    if (!res.ok) {
      throw httpError(
        await readError(res, "Could not save the measured size."),
        res.status
      );
    }
    return res.json();
  }

  async saveCollectionPhotos(
    id: string,
    details: {
      collectionPhotos: string[];
      rugId?: string;
    }
  ): Promise<Booking> {
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(details),
    });
    if (!res.ok) {
      throw httpError(
        await readError(res, "Could not save collection photos."),
        res.status
      );
    }
    return res.json();
  }

  async savePickupDetails(
    id: string,
    details: { rugColor: string; specialNotes: string; rugId?: string }
  ): Promise<Booking> {
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(details),
    });
    if (!res.ok) {
      throw httpError(
        await readError(res, "Could not save rug details."),
        res.status
      );
    }
    return res.json();
  }

  async updatePaymentStatus(
    id: string,
    status: PaymentStatus
  ): Promise<Booking> {
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ paymentStatus: status }),
    });
    if (!res.ok) throw new Error(await readError(res, "Failed to update payment"));
    return res.json();
  }

  /** Pass null (or empty string) to unassign. */
  async assignDriver(
    id: string,
    driverId: string | null
  ): Promise<Booking> {
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        assignedDriverId: driverId && driverId.length > 0 ? driverId : null,
      }),
    });
    if (!res.ok) throw new Error(await readError(res, "Failed to assign driver"));
    return res.json();
  }

  /** Full admin: set return date/slot and optional delivery driver. */
  async scheduleDelivery(
    id: string,
    input: {
      deliveryDate: string;
      deliverySlot: "MORNING" | "AFTERNOON";
      deliveryDriverId?: string | null;
    }
  ): Promise<Booking> {
    const payload: Record<string, unknown> = {
      deliveryDate: input.deliveryDate,
      deliverySlot: input.deliverySlot,
    };
    if (Object.prototype.hasOwnProperty.call(input, "deliveryDriverId")) {
      payload.deliveryDriverId =
        input.deliveryDriverId && input.deliveryDriverId.length > 0
          ? input.deliveryDriverId
          : null;
    }
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await readError(res, "Failed to schedule delivery"));
    }
    return res.json();
  }
}

export const bookingService = new BookingService();
