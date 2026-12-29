"use client";

import { create } from "zustand";
import { Booking, BookingStatus, PaymentStatus } from "@/types/booking";
import { bookingService } from "@/services/bookingService";
import { statusAfterDriverAssign } from "@/lib/bookingAssignment";
import { rugAreaSqM } from "@/lib/fieldStatus";
import { mergeJobVehiclesFromDetail } from "@/lib/vehicle";

export type FieldSizeUpdate = {
  widthM: number;
  lengthM: number;
  rugId?: string;
};

export type PickupDetailsUpdate = {
  rugColor: string;
  specialNotes: string;
  rugId?: string;
};

export type CollectionPhotosUpdate = {
  collectionPhotos: string[];
  rugId?: string;
};

interface BookingState {
  bookings: Booking[];
  isLoading: boolean;
  error: string | null;

  fetchBookings: (opts?: { silent?: boolean }) => Promise<void>;
  fetchBookingById: (id: string) => Promise<Booking | undefined>;
  addBooking: (booking: Booking) => Promise<Booking | undefined>;
  /** null = success; string = error message for toast */
  updateBookingStatus: (
    id: string,
    status: BookingStatus,
    size?: FieldSizeUpdate | null
  ) => Promise<string | null>;
  completeStop: (
    id: string,
    input: {
      status: "COLLECTED" | "DELIVERED";
      signature: string;
      confirmed?: boolean;
      clientName?: string;
      comments?: string;
    }
  ) => Promise<string | null>;
  /** Correct metres on a scheduled job. null = success. */
  saveMeasuredSize: (
    id: string,
    size: FieldSizeUpdate
  ) => Promise<string | null>;
  savePickupDetails: (
    id: string,
    details: PickupDetailsUpdate
  ) => Promise<string | null>;
  saveCollectionPhotos: (
    id: string,
    details: CollectionPhotosUpdate
  ) => Promise<string | null>;
  updatePaymentStatus: (
    id: string,
    status: PaymentStatus
  ) => Promise<string | null>;
  assignDriver: (
    id: string,
    driverId: string | null
  ) => Promise<string | null>;
  scheduleDelivery: (
    id: string,
    input: {
      deliveryDate: string;
      deliverySlot: "MORNING" | "AFTERNOON";
      deliveryDriverId?: string | null;
    }
  ) => Promise<string | null>;
}

/**
 * In-memory UI cache only — source of truth is Mongo via /api/bookings.
 * Optimistic updates roll back on PATCH failure (no silent list refetch).
 */
export const useBookingStore = create<BookingState>((set, get) => ({
  bookings: [],
  isLoading: false,
  error: null,

  fetchBookings: async (opts) => {
    const silent = opts?.silent === true;
    if (!silent) set({ isLoading: true, error: null });
    try {
      const data = await bookingService.getBookings();
      set({ bookings: data, isLoading: false, error: null });
    } catch {
      set({
        error: "Failed to fetch bookings",
        isLoading: silent ? get().isLoading : false,
      });
    }
  },

  fetchBookingById: async (id) => {
    try {
      const booking = await bookingService.getBookingById(id);
      if (booking) {
        set((state) => {
          const idx = state.bookings.findIndex((b) => b.id === id);
          if (idx === -1) {
            return { bookings: [booking, ...state.bookings], error: null };
          }
          const current = state.bookings[idx];
          const currentUpdated = current.updatedAt;
          const incomingUpdated = booking.updatedAt;
          // A poll that started before the driver saved a size must not
          // wipe the priced booking the PATCH just stored.
          const incomingOlder =
            typeof currentUpdated === "string" &&
            typeof incomingUpdated === "string" &&
            incomingUpdated < currentUpdated;
          const dropsMeasurement =
            Boolean(current.measuredQuote) &&
            !booking.measuredQuote &&
            (!incomingUpdated ||
              !currentUpdated ||
              incomingUpdated <= currentUpdated);
          if (incomingOlder || dropsMeasurement) {
            const next = [...state.bookings];
            next[idx] = mergeJobVehiclesFromDetail(current, booking);
            return { bookings: next, error: null };
          }
          const next = [...state.bookings];
          next[idx] = {
            ...booking,
            technician: booking.technician ?? current.technician,
          };
          return { bookings: next, error: null };
        });
      } else {
        set((state) => ({
          bookings: state.bookings.filter((b) => b.id !== id),
        }));
      }
      return booking;
    } catch (err) {
      const status =
        err && typeof err === "object" && "status" in err
          ? Number((err as { status: number }).status)
          : 0;
      if (status === 403 || status === 401) {
        set((state) => ({
          bookings: state.bookings.filter((b) => b.id !== id),
          error: status === 403 ? "FORBIDDEN" : "UNAUTHORIZED",
        }));
      } else {
        set({ error: "Failed to fetch booking" });
      }
      throw err;
    }
  },

  addBooking: async (booking) => {
    set({ isLoading: true, error: null });
    try {
      const newBooking = await bookingService.createBooking(booking);
      set((state) => ({
        bookings: [...state.bookings, newBooking],
        isLoading: false,
      }));
      return newBooking;
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Failed to create booking";
      set({ error: message, isLoading: false });
      return undefined;
    }
  },

  updateBookingStatus: async (id, status, size) => {
    const prev = get().bookings;
    set({
      error: null,
      bookings: prev.map((b) => {
        if (b.id !== id) return b;
        if (!size) return { ...b, status };
        return {
          ...b,
          status,
          rug: {
            ...b.rug,
            widthM: size.widthM,
            lengthM: size.lengthM,
            areaSqM: rugAreaSqM(size.widthM, size.lengthM),
          },
        };
      }),
    });
    try {
      const updated = await bookingService.updateStatus(id, status, size);
      set((state) => {
        const idx = state.bookings.findIndex((b) => b.id === id);
        if (idx === -1) {
          return { bookings: [updated, ...state.bookings] };
        }
        const current = state.bookings[idx];
        const next = [...state.bookings];
        // Server booking carries the repriced amount due. Keep display-only
        // fields the status PATCH does not return.
        next[idx] = {
          ...current,
          ...updated,
          technician: updated.technician ?? current.technician,
          dayVehicles: updated.dayVehicles ?? current.dayVehicles,
          standingVehicle:
            updated.standingVehicle !== undefined
              ? updated.standingVehicle
              : current.standingVehicle,
        };
        return { bookings: next };
      });
      return null;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to update status";
      set({ error: message, bookings: prev });
      return message;
    }
  },

  completeStop: async (id, input) => {
    try {
      const updated = await bookingService.completeStop(id, input);
      set((state) => {
        const idx = state.bookings.findIndex((booking) => booking.id === id);
        if (idx === -1) {
          return { bookings: [updated, ...state.bookings], error: null };
        }
        const current = state.bookings[idx];
        const next = [...state.bookings];
        next[idx] = {
          ...current,
          ...updated,
          technician: updated.technician ?? current.technician,
          dayVehicles: updated.dayVehicles ?? current.dayVehicles,
          standingVehicle:
            updated.standingVehicle !== undefined
              ? updated.standingVehicle
              : current.standingVehicle,
        };
        return { bookings: next, error: null };
      });
      return null;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save the client confirmation.";
      set({ error: message });
      return message;
    }
  },

  saveMeasuredSize: async (id, size) => {
    const prev = get().bookings;
    set({
      error: null,
      bookings: prev.map((b) => {
        if (b.id !== id) return b;
        const areaSqM = rugAreaSqM(size.widthM, size.lengthM);
        const lines = b.rugs ?? [];
        const targetId =
          size.rugId || (lines.length === 1 ? lines[0]?.id : undefined);
        const updatesFirst =
          lines.length === 0 || (targetId != null && lines[0]?.id === targetId);
        return {
          ...b,
          ...(updatesFirst
            ? {
                rug: {
                  ...b.rug,
                  widthM: size.widthM,
                  lengthM: size.lengthM,
                  areaSqM,
                },
              }
            : {}),
          ...(targetId
            ? {
                rugs: lines.map((line) =>
                  line.id === targetId
                    ? { ...line, widthM: size.widthM, lengthM: size.lengthM, areaSqM }
                    : line
                ),
              }
            : {}),
        };
      }),
    });
    try {
      const updated = await bookingService.saveMeasuredSize(id, size);
      set((state) => {
        const idx = state.bookings.findIndex((b) => b.id === id);
        if (idx === -1) {
          return { bookings: [updated, ...state.bookings] };
        }
        const current = state.bookings[idx];
        const next = [...state.bookings];
        next[idx] = {
          ...current,
          ...updated,
          technician: updated.technician ?? current.technician,
          dayVehicles: updated.dayVehicles ?? current.dayVehicles,
          standingVehicle:
            updated.standingVehicle !== undefined
              ? updated.standingVehicle
              : current.standingVehicle,
        };
        return { bookings: next };
      });
      return null;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save the measured size.";
      set({ error: message, bookings: prev });
      return message;
    }
  },

  saveCollectionPhotos: async (id, details) => {
    const prev = get().bookings;
    try {
      const updated = await bookingService.saveCollectionPhotos(id, details);
      set((state) => ({
        error: null,
        bookings: state.bookings.map((booking) =>
          booking.id === id
            ? {
                ...booking,
                ...updated,
                technician: updated.technician ?? booking.technician,
                dayVehicles: updated.dayVehicles ?? booking.dayVehicles,
                standingVehicle:
                  updated.standingVehicle !== undefined
                    ? updated.standingVehicle
                    : booking.standingVehicle,
              }
            : booking
        ),
      }));
      return null;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save collection photos.";
      set({ error: message, bookings: prev });
      return message;
    }
  },

  savePickupDetails: async (id, details) => {
    const prev = get().bookings;
    set({
      error: null,
      bookings: prev.map((booking) => {
        if (booking.id !== id) return booking;
        const lines = booking.rugs ?? [];
        const targetId =
          details.rugId?.trim() ||
          (lines.length === 1 ? lines[0]?.id : undefined) ||
          undefined;
        const rugs =
          lines.length > 0
            ? lines.map((line, index) => {
                const isTarget = targetId
                  ? line.id === targetId
                  : index === 0;
                if (!isTarget) return line;
                return {
                  ...line,
                  color: details.rugColor,
                  specialNotes: details.specialNotes,
                };
              })
            : booking.rugs;
        const mirrorFirst =
          !targetId ||
          targetId === lines[0]?.id ||
          lines.length === 0;
        return {
          ...booking,
          ...(rugs ? { rugs } : {}),
          rug: mirrorFirst
            ? {
                ...booking.rug,
                color: details.rugColor,
                specialNotes: details.specialNotes,
              }
            : booking.rug,
        };
      }),
    });
    try {
      const updated = await bookingService.savePickupDetails(id, details);
      set((state) => ({
        bookings: state.bookings.map((booking) =>
          booking.id === id
            ? {
                ...booking,
                ...updated,
                technician: updated.technician ?? booking.technician,
                dayVehicles: updated.dayVehicles ?? booking.dayVehicles,
                standingVehicle:
                  updated.standingVehicle !== undefined
                    ? updated.standingVehicle
                    : booking.standingVehicle,
              }
            : booking
        ),
      }));
      return null;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save rug details.";
      set({ error: message, bookings: prev });
      return message;
    }
  },

  updatePaymentStatus: async (id, status) => {
    const prev = get().bookings;
    set({
      error: null,
      bookings: prev.map((b) =>
        b.id === id ? { ...b, paymentStatus: status } : b
      ),
    });
    try {
      const updated = await bookingService.updatePaymentStatus(id, status);
      set((state) => ({
        bookings: state.bookings.map((b) => (b.id === id ? updated : b)),
      }));
      return null;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to update payment";
      set({ error: message, bookings: prev });
      return message;
    }
  },

  assignDriver: async (id, driverId) => {
    const prev = get().bookings;
    const nextDriver = driverId && driverId.length > 0 ? driverId : null;
    set({
      error: null,
      bookings: prev.map((b) => {
        if (b.id !== id) return b;
        const nextStatus = statusAfterDriverAssign(b.status, nextDriver);
        return {
          ...b,
          assignedDriverId: nextDriver ?? undefined,
          ...(nextStatus ? { status: nextStatus } : {}),
          // Previous driver's day/standing vehicles must not flash on the new assignee.
          dayVehicles: undefined,
          standingVehicle: undefined,
        };
      }),
    });
    try {
      const updated = await bookingService.assignDriver(id, nextDriver);
      set((state) => ({
        bookings: state.bookings.map((b) => (b.id === id ? updated : b)),
      }));
      return null;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to assign driver";
      set({ error: message, bookings: prev });
      return message;
    }
  },

  scheduleDelivery: async (id, input) => {
    const prev = get().bookings;
    const nextDriver =
      input.deliveryDriverId && input.deliveryDriverId.length > 0
        ? input.deliveryDriverId
        : undefined;
    set({
      error: null,
      bookings: prev.map((b) => {
        if (b.id !== id) return b;
        return {
          ...b,
          deliveryDate: input.deliveryDate,
          deliverySlot: input.deliverySlot,
          deliveryDriverId:
            nextDriver ??
            b.deliveryDriverId ??
            b.assignedDriverId ??
            undefined,
          dayVehicles: undefined,
          standingVehicle: undefined,
        };
      }),
    });
    try {
      const updated = await bookingService.scheduleDelivery(id, input);
      set((state) => ({
        bookings: state.bookings.map((b) => (b.id === id ? updated : b)),
      }));
      return null;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to schedule delivery";
      set({ error: message, bookings: prev });
      return message;
    }
  },
}));
