"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  CalendarDays,
  Clock,
  Layers,
  MapPin,
  Ruler,
  Sparkles,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useBookingStore } from "@/store/useBookingStore";
import { useBookingLiveTracking } from "@/hooks/useBookingLiveTracking";
import { BOOKING_STATUSES, isPaymentStatus } from "@/lib/bookingPatchFields";
import { MAX_NOTE_LEN } from "@/lib/internalNotes";
import type { Booking, BookingStatus, InternalNote, PaymentStatus } from "@/types/booking";
import { formatServiceAreaLabel } from "@/types/user";
import {
  effectiveDeliveryDriverId,
  hasDeliverySchedule,
} from "@/lib/deliverySchedule";
import {
  branchForBooking,
  branchLabel,
  isOfficeCollect,
  isOfficeDropoff,
} from "@/lib/handover";
import {
  bookingCalendarDate,
  formatBookingCollection,
  localCalendarDate,
} from "@/lib/localCalendarDate";
import type { ClientVehicleDayUse } from "@/lib/vehicleDay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  CallAction,
  driverProfileHref,
} from "@/components/admin/CallAction";
import { InactiveDriverBadge } from "@/components/admin/InactiveDriverBadge";
import {
  AdminBackLink,
  AdminPortalShell,
} from "@/components/admin/AdminPortalShell";
import {
  bookingStatusVariant,
  paymentStatusVariant,
} from "@/components/admin/bookingBadges";
import { BookingReceipts } from "@/components/admin/BookingReceipts";
import { bookingRugs } from "@/lib/bookingRugs";
import { MeasuredSizeEditor } from "@/components/admin/MeasuredSizeCard";
import { RugTagIntake } from "@/components/tech/RugTagIntake";
import { FieldMessagesPanel } from "@/components/booking/FieldMessagesPanel";
import { 
  bookingAddOnLabels, 
  isDisplayablePhotoUrl, 
  OPS_ADD_ON_COPY, 
  rugDimensionLabel } from "@/lib/techUi";
import { RugPhotoGallery } from "@/components/booking/RugPhotoGallery";
import {
  formatAssignedDriverLine,
  resolveJobVehicles,
} from "@/lib/vehicle";
import { formatQuoteRange, formatRandCents } from "@/lib/priceFormat";
import { amountDueCentsForBooking, refundOverageCents } from "@/lib/payments/deposit";
import type { WorkshopActivityEntry } from "@/types/workshop";

const STATUS_OPTIONS = BOOKING_STATUSES;

const PAYMENT_OVERRIDE_LABEL: Record<PaymentStatus, string> = {
  UNPAID: "Unpaid",
  DEPOSIT: "Deposit paid",
  PAID: "Paid in full",
};

const PAYMENT_RANK: Record<PaymentStatus, number> = {
  UNPAID: 0,
  DEPOSIT: 1,
  PAID: 2,
};

function isPaymentUpgrade(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_RANK[to] > PAYMENT_RANK[from];
}

function paymentOverrideWarning(next: PaymentStatus): string {
  if (next === "PAID") {
    return "The booking will show as paid in full even if no gateway payment was received.";
  }
  if (next === "UNPAID") {
    return "The booking will show as unpaid even if a gateway receipt already exists.";
  }
  return "The booking will show as deposit paid even if that deposit was not taken through the gateway.";
}

type DriverOption = {
  id: string;
  name: string;
  vehicle?: string;
  phone?: string;
  isActive?: boolean;
};

function JobDetailLabel({
  icon: Icon,
  children,
  action,
}: {
  icon: LucideIcon;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="text-eyebrow flex items-center gap-1.5" style={{ color: "#9aa0a6" }}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
      {action}
    </div>
  );
}

function addOnLabels(booking: Booking): string[] {
  return bookingAddOnLabels(booking.addOns, OPS_ADD_ON_COPY);
}

function CollectionFeeNote({ booking }: { booking: Booking }) {
  const fee = booking.collectionFeeRand;
  if (typeof fee !== "number" || fee <= 0) return null;
  const km =
    typeof booking.collectionDistanceKm === "number"
      ? booking.collectionDistanceKm.toFixed(1)
      : null;
  const trips = booking.collectionTrips;
  const detail =
    km && (trips === 1 || trips === 2)
      ? ` · ${km} km × ${trips === 1 ? "1 trip" : `${trips} trips`}`
      : "";
  return (
    <p className="text-meta mt-[4px]" style={{ color: "#6b7280" }}>
      Includes a R{fee} collection fee{detail}
    </p>
  );
}

function RugPhotoCard({
  title,
  photos,
}: {
  title: string;
  photos?: string[];
}) {
  const visible = (photos ?? []).filter(isDisplayablePhotoUrl);
  if (visible.length === 0) return null;
  return (
    <div className="ds-card">
      <div className="text-card-title" style={{ color: "#000b49" }}>
        {title}
      </div>
      <div className="mt-[14px]">
        <RugPhotoGallery title={title} photos={visible} />
      </div>
    </div>
  );
}

function SignatureEvidenceCard({
  title,
  signatureUrl,
  details,
}: {
  title: string;
  signatureUrl?: string;
  details: ReactNode;
}) {
  return (
    <div className="ds-card">
      <div className="text-card-title" style={{ color: "#000b49" }}>
        {title}
      </div>
      <div className="mt-[10px] text-body" style={{ color: "#32373c" }}>
        {details}
      </div>
      {signatureUrl ? (
        <div className="mt-[14px]">
          <RugPhotoGallery
            title={title}
            label="Client signature"
            photos={[signatureUrl]}
          />
        </div>
      ) : (
        <p className="text-meta mt-[8px]" style={{ color: "#9aa0a6" }}>
          No signature recorded
        </p>
      )}
    </div>
  );
}

function formatCollectionLong(value: string) {
  return formatBookingCollection(value, "PPP");
}

function formatNoteTime(iso: string) {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso : format(parsed, "PPp");
}

function AssignedDriverCall({
  assignedDriverId,
  drivers,
  inactiveAssigned,
}: {
  assignedDriverId?: string;
  drivers: DriverOption[];
  inactiveAssigned: DriverOption | null;
}) {
  const assignedDriver =
    drivers.find((driver) => driver.id === assignedDriverId) ??
    (inactiveAssigned?.id === assignedDriverId ? inactiveAssigned : null);
  const hasAssignment = Boolean(assignedDriverId);
  const isInactive =
    hasAssignment &&
    (assignedDriver?.isActive === false ||
      !drivers.some((driver) => driver.id === assignedDriverId));
  const phone = assignedDriver?.phone?.trim();

  if (!hasAssignment || isInactive) {
    return null;
  }

  return (
    <div className="mt-[14px] space-y-2">
      <Label>Driver contact</Label>
      <div
        className="flex flex-wrap items-center gap-2 text-[13px]"
        style={{ color: "#6b7280" }}
      >
        {phone ? <span>{phone}</span> : null}
        <CallAction
          appearance="inline"
          label="Call driver"
          phone={phone}
          disabledReason="No number on profile"
          profileHref={
            assignedDriver ? driverProfileHref(assignedDriver.id) : undefined
          }
        />
      </div>
    </div>
  );
}

function AssignedDriverSummary({
  assignedDriverId,
  assigned,
  drivers,
  dayVehicles,
  standingVehicle,
}: {
  assignedDriverId?: string;
  assigned: DriverOption | null;
  drivers: DriverOption[];
  dayVehicles?: { label: string; plate: string }[];
  standingVehicle?: { label: string; plate: string } | null;
}) {
  if (!assignedDriverId) {
    return (
      <p className="text-body mt-[10px]" style={{ color: "#32373c" }}>
        Unassigned
      </p>
    );
  }

  const isInactive =
    assigned?.isActive === false ||
    !drivers.some((driver) => driver.id === assignedDriverId);
  const jobVehicles = resolveJobVehicles(
    dayVehicles,
    standingVehicle ?? assigned?.vehicle ?? null
  );
  const showName =
    assigned && assigned.name.trim() && assigned.name !== assigned.id
      ? formatAssignedDriverLine(assigned.name, jobVehicles)
      : null;

  if (isInactive) {
    return (
      <div className="mt-[10px] flex flex-wrap items-center gap-2">
        {showName ? (
          <span className="text-body" style={{ color: "#32373c" }}>
            {showName}
          </span>
        ) : null}
        <InactiveDriverBadge />
      </div>
    );
  }

  return (
    <p className="text-body mt-[10px]" style={{ color: "#32373c" }}>
      {showName ?? assigned?.name ?? "Assigned"}
    </p>
  );
}

export default function AdminBookingDetail() {
  const params = useParams();
  const id = String(params.id ?? "");
  const { user, ready: authReady } = useAuth();
  const canRefund =
    authReady && user?.role === "admin" && user.adminTier === "full";
  const [receiptNonce, setReceiptNonce] = useState(0);
  const {
    bookings,
    fetchBookingById,
    updateBookingStatus,
    updatePaymentStatus,
    assignDriver,
    scheduleDelivery,
  } = useBookingStore();
  const booking = bookings.find((candidate) => candidate.id === id);
  const rugLines = booking ? bookingRugs(booking) : [];

  // Live status from tech Mark Collected / other ops — no hard refresh needed
  useBookingLiveTracking(id, Boolean(id));

  const [drivers, setDrivers] = useState<DriverOption[]>([]);
  const [inactiveAssigned, setInactiveAssigned] = useState<DriverOption | null>(
    null
  );
  const [loadState, setLoadState] = useState<"loading" | "ready" | "missing">(
    booking ? "ready" : "loading"
  );
  const [saving, setSaving] = useState(false);
  const [notes, setNotes] = useState<InternalNote[]>([]);
  const [notesLoading, setNotesLoading] = useState(true);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [workshopActivity, setWorkshopActivity] = useState<
    WorkshopActivityEntry[]
  >([]);
  const [workshopActivityLoading, setWorkshopActivityLoading] = useState(true);
  const [workshopActivityError, setWorkshopActivityError] = useState<
    string | null
  >(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteSaving, setNoteSaving] = useState(false);
  const [pendingPayment, setPendingPayment] = useState<{
    from: PaymentStatus;
    to: PaymentStatus;
  } | null>(null);
  const [dayVehicles, setDayVehicles] = useState<
    { label: string; plate: string }[]
  >([]);
  const [deliveryDate, setDeliveryDate] = useState("");
  const [deliverySlot, setDeliverySlot] = useState<"MORNING" | "AFTERNOON">(
    "MORNING"
  );
  const [deliveryDriverId, setDeliveryDriverId] = useState("unassigned");

  const loadNotes = useCallback(async () => {
    setNotesLoading(true);
    setNotesError(null);
    try {
      const res = await fetch(`/api/bookings/${id}/notes`, {
        credentials: "include",
      });
      if (!res.ok) {
        setNotesError("Could not load notes");
        return;
      }
      const data = await res.json();
      const list: InternalNote[] = Array.isArray(data.notes) ? data.notes : [];
      list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      setNotes(list);
    } catch {
      setNotesError("Could not load notes");
    } finally {
      setNotesLoading(false);
    }
  }, [id]);

  const loadWorkshopActivity = useCallback(async () => {
    setWorkshopActivityLoading(true);
    setWorkshopActivityError(null);
    try {
      const res = await fetch(
        `/api/admin/bookings/${encodeURIComponent(id)}/workshop-activity`,
        { credentials: "include", cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        activity?: WorkshopActivityEntry[];
      };
      if (!res.ok) {
        setWorkshopActivityError(
          data.error || "Could not load workshop activity"
        );
        return;
      }
      setWorkshopActivity(
        Array.isArray(data.activity) ? data.activity : []
      );
    } catch {
      setWorkshopActivityError("Could not load workshop activity");
    } finally {
      setWorkshopActivityLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoadState(booking ? "ready" : "loading");
      void loadNotes();
      void loadWorkshopActivity();
    }, 0);

    void fetch("/api/drivers", { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (Array.isArray(data)) {
          setDrivers(
            data.filter(
              (driver): driver is DriverOption => driver?.isActive !== false
            )
          );
        }
      })
      .catch(() => {
        if (!cancelled) setDrivers([]);
      });

    void fetchBookingById(id)
      .then((found) => {
        if (cancelled) return;
        setLoadState(found ? "ready" : "missing");
      })
      .catch(() => {
        if (!cancelled) setLoadState("missing");
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // Show cached row immediately; refresh this id from S1 without refetching the full list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, fetchBookingById, loadNotes, loadWorkshopActivity]);

  useEffect(() => {
    const assignedId = booking?.assignedDriverId;
    if (!assignedId || drivers.some((driver) => driver.id === assignedId)) {
      const timer = window.setTimeout(() => setInactiveAssigned(null), 0);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    void fetch(`/api/drivers/${assignedId}`, { credentials: "include" })
      .then(async (res) =>
        res.ok ? res.json() : { id: assignedId, name: assignedId }
      )
      .then((data) => {
        if (cancelled) return;
        setInactiveAssigned({
          id: String(data.id || assignedId),
          name: String(data.name || assignedId),
          vehicle: typeof data.vehicle === "string" ? data.vehicle : undefined,
          phone: typeof data.phone === "string" ? data.phone : undefined,
          isActive: false,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setInactiveAssigned({
            id: assignedId,
            name: assignedId,
            isActive: false,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [booking?.assignedDriverId, drivers]);

  const dayVehiclesFromPayload = Array.isArray(booking?.dayVehicles);
  const dayVehiclesKey = dayVehiclesFromPayload
    ? (booking?.dayVehicles ?? [])
        .map((vehicle) => `${vehicle.label}\0${vehicle.plate}`)
        .join("\n")
    : null;

  const hasBooking = Boolean(booking);
  const bookingId = booking?.id;
  const deliveryDateValue = booking?.deliveryDate;
  const deliverySlotValue = booking?.deliverySlot;
  const deliveryDriverIdValue = booking?.deliveryDriverId;
  const assignedDriverIdValue = booking?.assignedDriverId;
  const bookingStatus = booking?.status;

  useEffect(() => {
    if (!hasBooking) return;
    const timer = window.setTimeout(() => {
      const schedule = {
        deliveryDate: deliveryDateValue,
        deliverySlot: deliverySlotValue,
        deliveryDriverId: deliveryDriverIdValue,
        assignedDriverId: assignedDriverIdValue,
      };
      if (hasDeliverySchedule(schedule)) {
        setDeliveryDate(bookingCalendarDate(deliveryDateValue!) ?? "");
        setDeliverySlot(
          deliverySlotValue === "AFTERNOON" ? "AFTERNOON" : "MORNING"
        );
        setDeliveryDriverId(effectiveDeliveryDriverId(schedule) || "unassigned");
        return;
      }
      setDeliveryDate(localCalendarDate());
      setDeliverySlot("MORNING");
      setDeliveryDriverId(assignedDriverIdValue || "unassigned");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    hasBooking,
    bookingId,
    deliveryDateValue,
    deliverySlotValue,
    deliveryDriverIdValue,
    assignedDriverIdValue,
    bookingStatus,
  ]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!booking) {
        setDayVehicles([]);
        return;
      }
      const deliveryLeg =
        booking.status === "READY" && hasDeliverySchedule(booking);
      const driverId = deliveryLeg
        ? effectiveDeliveryDriverId(booking)
        : booking.assignedDriverId?.trim();
      const dayRaw = deliveryLeg
        ? booking.deliveryDate
        : booking.collectionDate;
      const day = dayRaw ? bookingCalendarDate(dayRaw) : null;
      if (!driverId || !day) {
        setDayVehicles([]);
        return;
      }

      if (dayVehiclesFromPayload) {
        setDayVehicles(booking?.dayVehicles ?? []);
        return;
      }

      setDayVehicles([]);
      void fetch(
        `/api/admin/vehicle-days?date=${encodeURIComponent(day)}`,
        { credentials: "include" }
      )
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as {
            entries?: ClientVehicleDayUse[];
          };
          if (!res.ok || cancelled) return;
          const rows = Array.isArray(data.entries) ? data.entries : [];
          setDayVehicles(
            rows
              .filter((row) => row.driverId === driverId)
              .map((row) => ({ label: row.label, plate: row.plate }))
              .filter((row) => row.label.trim() || row.plate.trim())
          );
        })
        .catch(() => {
          if (!cancelled) setDayVehicles([]);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    booking,
    booking?.assignedDriverId,
    booking?.collectionDate,
    booking?.deliveryDate,
    booking?.deliveryDriverId,
    booking?.status,
    dayVehiclesFromPayload,
    dayVehiclesKey,
  ]);

  const assigned = useMemo(
    () =>
      drivers.find((d) => d.id === booking?.assignedDriverId) ||
      inactiveAssigned,
    [drivers, inactiveAssigned, booking?.assignedDriverId]
  );

  const addNote = async () => {
    const body = noteDraft.trim();
    setNoteError(null);
    if (!body) return;
    if (body.length > MAX_NOTE_LEN) {
      setNoteError(`Note must be at most ${MAX_NOTE_LEN} characters`);
      return;
    }

    setNoteSaving(true);
    try {
      const res = await fetch(`/api/bookings/${id}/notes`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNoteError(
          typeof data.error === "string" ? data.error : "Failed to add note"
        );
        return;
      }
      const created = data.note as InternalNote | undefined;
      if (created) {
        setNotes((prev) => [created, ...prev]);
        setNotesError(null);
      } else {
        await loadNotes();
      }
      setNoteDraft("");
    } catch {
      setNoteError("Failed to add note");
    } finally {
      setNoteSaving(false);
    }
  };

  const handleStatus = async (val: string) => {
    if (!booking || saving) return;
    setSaving(true);
    try {
      const error = await updateBookingStatus(booking.id, val as BookingStatus);
      if (error) toast.error(error);
    } finally {
      setSaving(false);
    }
  };

  const handleAssign = async (val: string) => {
    if (!booking || saving) return;
    if (val !== "unassigned" && !drivers.some((driver) => driver.id === val)) {
      return;
    }
    setSaving(true);
    try {
      const error = await assignDriver(
        booking.id,
        val === "unassigned" ? null : val
      );
      if (error) toast.error(error);
    } finally {
      setSaving(false);
    }
  };

  const handleScheduleDelivery = async () => {
    if (!booking || saving) return;
    if (!deliveryDate) {
      toast.error("Enter a delivery date");
      return;
    }
    if (
      deliveryDriverId !== "unassigned" &&
      !drivers.some((driver) => driver.id === deliveryDriverId)
    ) {
      return;
    }
    setSaving(true);
    try {
      const error = await scheduleDelivery(booking.id, {
        deliveryDate,
        deliverySlot,
        deliveryDriverId:
          deliveryDriverId === "unassigned" ? null : deliveryDriverId,
      });
      if (error) toast.error(error);
      else toast.success("Delivery scheduled");
    } finally {
      setSaving(false);
    }
  };

  const requestPaymentChange = (val: string) => {
    if (!booking || saving || pendingPayment) return;
    if (!isPaymentStatus(val) || val === booking.paymentStatus) return;
    setPendingPayment({ from: booking.paymentStatus, to: val });
  };

  const confirmPaymentChange = async () => {
    if (!booking || !pendingPayment || saving) return;
    setSaving(true);
    try {
      const error = await updatePaymentStatus(booking.id, pendingPayment.to);
      if (error) {
        toast.error(error);
        return;
      }
      setPendingPayment(null);
    } finally {
      setSaving(false);
    }
  };

  const upgrading = pendingPayment
    ? isPaymentUpgrade(pendingPayment.from, pendingPayment.to)
    : false;

  return (
    <AdminPortalShell
      pageTitle={booking ? booking.id : "Booking"}
      active="bookings"
    >
      <div className="portal-page flex flex-col gap-[18px]">
        <AdminBackLink href="/admin/bookings" label="Back to bookings" />

        {loadState === "loading" && !booking && (
          <div className="ds-card text-meta" style={{ color: "#9aa0a6" }} role="status">
            Loading…
          </div>
        )}

        {loadState === "missing" && !booking && (
          <div className="ds-card">
            <div className="text-card-title" style={{ color: "#000b49" }}>
              Booking not found
            </div>
            <p className="text-body mt-[8px]" style={{ color: "#6b7280" }}>
              No booking exists for <span className="tabular">{id}</span>.
            </p>
            <Link href="/admin/bookings" className="ds-text-action mt-[14px] inline-block">
              Back to the bookings list
            </Link>
          </div>
        )}

        {booking && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-[16px]">
              <div>
                <div className="flex flex-wrap items-center gap-[10px]">
                  <h1 className="text-page-title" style={{ color: "#000b49" }}>
                    {booking.id}
                  </h1>
                  <Badge variant={bookingStatusVariant(booking.status)}>
                    {booking.status}
                  </Badge>
                  <Badge variant={paymentStatusVariant(booking.paymentStatus)}>
                    {booking.paymentStatus}
                  </Badge>
                </div>
                <div className="text-body mt-[8px]" style={{ color: "#32373c" }}>
                  {booking.customer.name}
                </div>
                <div
                  className="text-meta mt-[6px] flex flex-wrap items-center gap-x-[14px] gap-y-[4px]"
                  style={{ color: "#6b7280" }}
                >
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span>{booking.customer.phone}</span>
                    <CallAction
                      appearance="inline"
                      label="Call customer"
                      phone={booking.customer.phone}
                      disabledReason="No customer number"
                    />
                  </span>
                  <a className="ds-text-action" href={`mailto:${booking.customer.email}`}>
                    {booking.customer.email}
                  </a>
                </div>
              </div>
              <div className="min-w-0 w-full text-left sm:w-auto sm:max-w-xs sm:text-right">
                {booking.measuredQuote ? (
                  <>
                    <p className="text-meta" style={{ color: "#9aa0a6" }}>
                      Original estimate
                    </p>
                    <p
                      className="tabular text-[15px] font-bold break-words"
                      style={{ color: "#6b7280" }}
                    >
                      {formatQuoteRange(
                        booking.estimatedPriceMin,
                        booking.estimatedPriceMax
                      )}
                    </p>
                    <p className="mt-[8px] text-[12.5px] font-extrabold" style={{ color: "#0a7a63" }}>
                      Final price after measurement
                    </p>
                    <p
                      className="tabular text-[22px] font-extrabold leading-tight break-words"
                      style={{ color: "#000b49" }}
                    >
                      {formatQuoteRange(
                        booking.measuredQuote.estimatedPriceMin,
                        booking.measuredQuote.estimatedPriceMax
                      )}
                    </p>
                    <CollectionFeeNote booking={booking} />
                  </>
                ) : (
                  <>
                    <p
                      className="tabular text-[22px] font-extrabold break-words"
                      style={{ color: "#000b49" }}
                    >
                      {formatQuoteRange(
                        booking.estimatedPriceMin,
                        booking.estimatedPriceMax
                      )}
                    </p>
                    <p className="text-meta" style={{ color: "#9aa0a6" }}>
                      Estimated total
                    </p>
                    <CollectionFeeNote booking={booking} />
                  </>
                )}
              </div>
            </div>

            {booking.refundRequired ? (
              <div
                className="rounded-[14px] border border-[#f6c9c9] bg-[#fdecec] px-4 py-3.5 sm:px-[22px]"
                role="status"
              >
                <p className="text-card-title" style={{ color: "#b33232" }}>
                  Refund needed
                </p>
                <p className="text-body mt-[6px]" style={{ color: "#7a2424" }}>
                  The final amount due is{" "}
                  {formatRandCents(amountDueCentsForBooking(booking))}. Refund{" "}
                  {formatRandCents(refundOverageCents(booking))}, which is still held
                  above that price.
                </p>
              </div>
            ) : null}

            <BookingReceipts
              bookingId={booking.id}
              canRefund={canRefund}
              suggestedCents={refundOverageCents(booking)}
              refreshKey={`${booking.paymentStatus}:${booking.billing?.amountPaidCents ?? 0}:${receiptNonce}`}
              onRefunded={() => {
                setReceiptNonce((current) => current + 1);
                void fetchBookingById(booking.id);
              }}
            />

            <div className="grid gap-[18px] lg:grid-cols-[minmax(0,1fr)_minmax(320px,24rem)]">
              <div className="flex min-w-0 flex-col gap-[18px]">
                <div className="ds-card">
                  <div className="text-card-title" style={{ color: "#000b49" }}>
                    Job details
                  </div>
                  <div className="mt-[16px] grid grid-cols-1 items-start gap-[14px] sm:grid-cols-2">
                    {rugLines.length > 1 ? (
                      <div>
                        <JobDetailLabel icon={Layers}>Rugs</JobDetailLabel>
                        <p className="text-body mt-[4px]" style={{ color: "#32373c" }}>
                          {rugLines.length} rugs
                        </p>
                        <p className="text-meta mt-[2px]" style={{ color: "#9aa0a6" }}>
                          Type, size, colour, and notes for each rug are listed below.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div>
                          <JobDetailLabel icon={Layers}>Rug type</JobDetailLabel>
                          <p className="text-body mt-[4px]" style={{ color: "#32373c" }}>
                            {booking.rug.type}
                          </p>
                        </div>
                        <div>
                          <JobDetailLabel icon={Sparkles}>Rug colour</JobDetailLabel>
                          <p className="text-body mt-[4px]" style={{ color: "#32373c" }}>
                            {booking.rug.color?.trim() || "Not provided"}
                          </p>
                        </div>
                        <div>
                          <JobDetailLabel
                            icon={Ruler}
                            action={
                              <MeasuredSizeEditor
                                booking={booking}
                                onUpdated={(next) => {
                                  useBookingStore.setState((state) => ({
                                    bookings: state.bookings.map((row) =>
                                      row.id === next.id
                                        ? {
                                            ...next,
                                            dayVehicles:
                                              row.dayVehicles ?? next.dayVehicles,
                                            standingVehicle:
                                              row.standingVehicle ??
                                              next.standingVehicle,
                                            technician:
                                              row.technician ?? next.technician,
                                            collectionConfirmation:
                                              next.collectionConfirmation ??
                                              row.collectionConfirmation,
                                            deliveryConfirmation:
                                              next.deliveryConfirmation ??
                                              row.deliveryConfirmation,
                                          }
                                        : row
                                    ),
                                  }));
                                }}
                              />
                            }
                          >
                            Dimensions
                          </JobDetailLabel>
                          <p className="text-body mt-[4px]" style={{ color: "#32373c" }}>
                            {rugDimensionLabel(booking.rug)}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <JobDetailLabel icon={Sparkles}>
                            Client special notes
                          </JobDetailLabel>
                          <p
                            className="text-body mt-[4px] whitespace-pre-wrap break-words"
                            style={{ color: "#32373c" }}
                          >
                            {booking.rug.specialNotes?.trim() || "None"}
                          </p>
                        </div>
                      </>
                    )}
                    <div>
                      <JobDetailLabel icon={CalendarDays}>Collection date</JobDetailLabel>
                      <p className="text-body mt-[4px]" style={{ color: "#32373c" }}>
                        {formatCollectionLong(booking.collectionDate)}
                      </p>
                    </div>
                    <div>
                      <JobDetailLabel icon={Clock}>
                        {isOfficeDropoff(booking) ? "Arrival" : "Time slot"}
                      </JobDetailLabel>
                      <p className="text-body mt-[4px]" style={{ color: "#32373c" }}>
                        {isOfficeDropoff(booking)
                          ? `Drop-off at ${branchLabel(booking)}`
                          : booking.collectionSlot || "—"}
                      </p>
                    </div>
                  </div>
                  {isOfficeDropoff(booking) || isOfficeCollect(booking) ? (
                    <div className="mt-[16px]">
                      <JobDetailLabel icon={MapPin}>Branch</JobDetailLabel>
                      <p className="text-body mt-[4px]" style={{ color: "#32373c" }}>
                        {branchLabel(booking)}
                      </p>
                      <p className="text-meta mt-[2px]" style={{ color: "#9aa0a6" }}>
                        {branchForBooking(booking)?.address}
                        {isOfficeCollect(booking)
                          ? " · Client collects the rug here"
                          : ""}
                        {isOfficeDropoff(booking)
                          ? " · Client drops the rug here"
                          : ""}
                      </p>
                    </div>
                  ) : null}
                  <div className="mt-[16px]">
                    <JobDetailLabel icon={MapPin}>
                      {isOfficeDropoff(booking) && !isOfficeCollect(booking)
                        ? "Delivery address"
                        : "Address"}
                    </JobDetailLabel>
                    <p className="text-body mt-[4px]" style={{ color: "#32373c" }}>
                      {booking.addressLine1}
                    </p>
                    <p className="text-meta mt-[2px]" style={{ color: "#9aa0a6" }}>
                      {booking.suburb},{" "}
                      {formatServiceAreaLabel(booking.city)}
                    </p>
                  </div>
                  {rugLines.length > 1 ? null : (
                    <div className="mt-[16px]">
                      <JobDetailLabel icon={Sparkles}>Add-ons</JobDetailLabel>
                      <div className="mt-[8px] flex flex-wrap gap-[8px]">
                        {addOnLabels(booking).length === 0 ? (
                          <span className="text-meta" style={{ color: "#9aa0a6" }}>
                            None
                          </span>
                        ) : (
                          addOnLabels(booking).map((label) => (
                            <Badge key={label} variant="outline">
                              {label}
                            </Badge>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                  {booking.couponCode || booking.promotion?.code ? (
                    <div className="mt-[16px]">
                      <JobDetailLabel icon={Ticket}>Coupon</JobDetailLabel>
                      <p className="text-body mt-[4px] tabular" style={{ color: "#32373c" }}>
                        {booking.promotion?.code || booking.couponCode}
                      </p>
                    </div>
                  ) : null}
                  <div className="mt-[16px] flex flex-col gap-3">
                    {rugLines.map((rug, index, lines) => (
                      <div
                        key={rug.id}
                        className="rounded-[12px] border border-[#e3e7ed] px-3 py-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-meta" style={{ color: "#9aa0a6" }}>
                              Rug {index + 1} / {lines.length}
                            </p>
                            <p className="text-body mt-[2px]" style={{ color: "#32373c" }}>
                              {rug.type || "Rug"} · {rugDimensionLabel(rug)}
                            </p>
                            <p className="text-meta mt-[6px]" style={{ color: "#32373c" }}>
                              {rug.color?.trim()
                                ? `Colour ${rug.color.trim()}`
                                : "Colour not provided"}
                              {" · "}
                              {rug.tagCode ? `Tag ${rug.tagCode}` : "No tag yet"}
                              {bookingAddOnLabels(rug.addOns, OPS_ADD_ON_COPY).length > 0
                                ? ` · ${bookingAddOnLabels(rug.addOns, OPS_ADD_ON_COPY).join(", ")}`
                                : ""}
                            </p>
                            {rug.specialNotes?.trim() ? (
                              <p
                                className="text-meta mt-[4px] whitespace-pre-wrap break-words"
                                style={{ color: "#6b7280" }}
                              >
                                Notes: {rug.specialNotes.trim()}
                              </p>
                            ) : null}
                          </div>
                          {lines.length > 1 ? (
                          <MeasuredSizeEditor
                            booking={booking}
                            line={rug}
                            label={`Rug ${index + 1} of ${lines.length}`}
                            onUpdated={(next) => {
                              useBookingStore.setState((state) => ({
                                bookings: state.bookings.map((row) =>
                                  row.id === next.id
                                    ? {
                                        ...next,
                                        dayVehicles: row.dayVehicles ?? next.dayVehicles,
                                        standingVehicle:
                                          row.standingVehicle ?? next.standingVehicle,
                                        technician: row.technician ?? next.technician,
                                        collectionConfirmation:
                                          next.collectionConfirmation ??
                                          row.collectionConfirmation,
                                        deliveryConfirmation:
                                          next.deliveryConfirmation ??
                                          row.deliveryConfirmation,
                                      }
                                    : row
                                ),
                              }));
                            }}
                          />
                          ) : null}
                        </div>
                        {lines.length > 1 ? (
                          <div className="mt-3 flex flex-col gap-3">
                            <RugPhotoCard title="Condition photos" photos={rug.photos} />
                            <RugPhotoCard title="Label photos" photos={rug.labelPhotos} />
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>

                <RugTagIntake
                  booking={booking}
                  onTagged={(next) => {
                    useBookingStore.setState((state) => ({
                      bookings: state.bookings.map((row) =>
                        row.id === next.id
                          ? {
                              ...next,
                              dayVehicles: row.dayVehicles ?? next.dayVehicles,
                              standingVehicle:
                                row.standingVehicle ?? next.standingVehicle,
                              technician: row.technician ?? next.technician,
                            }
                          : row
                      ),
                    }));
                  }}
                />

                {rugLines.length > 1 ? null : (
                  <>
                    <RugPhotoCard title="Condition photos" photos={booking.rug.photos} />
                    <RugPhotoCard title="Label photos" photos={booking.rug.labelPhotos} />
                  </>
                )}
                <SignatureEvidenceCard
                  title="Collection confirmation"
                  signatureUrl={booking.collectionConfirmation?.signatureUrl}
                  details={
                    booking.collectionConfirmation ? (
                      <>
                        <p>
                          Driver:{" "}
                          {booking.collectionConfirmation.driverName || "Not recorded"}
                        </p>
                        <p className="text-meta mt-1" style={{ color: "#6b7280" }}>
                          Signed: {formatNoteTime(booking.collectionConfirmation.signedAt)}
                        </p>
                      </>
                    ) : (
                      "No client collection confirmation on file."
                    )
                  }
                />
                <SignatureEvidenceCard
                  title="Delivery confirmation"
                  signatureUrl={booking.deliveryConfirmation?.signatureUrl}
                  details={
                    booking.deliveryConfirmation ? (
                      <>
                        <p>
                          Client confirmed clean and satisfactory return:{" "}
                          {booking.deliveryConfirmation.confirmed ? "Yes" : "No"}
                        </p>
                        <p className="mt-1">
                          Client: {booking.deliveryConfirmation.clientName || "Not recorded"}
                        </p>
                        <p className="text-meta mt-1" style={{ color: "#6b7280" }}>
                          Date: {formatNoteTime(booking.deliveryConfirmation.confirmedAt)}
                        </p>
                        <p className="mt-2 whitespace-pre-wrap">
                          Comments: {booking.deliveryConfirmation.comments || "None"}
                        </p>
                      </>
                    ) : (
                      "No client delivery confirmation on file."
                    )
                  }
                />

                <div className="ds-card">
                  <div className="text-card-title" style={{ color: "#000b49" }}>
                    Field messages
                  </div>
                  <p className="text-meta mt-[6px]" style={{ color: "#9aa0a6" }}>
                    Visible to the assigned technician on the job. Ops-only notes
                    stay in Internal notes below.
                  </p>
                  <div className="mt-[14px]">
                    <FieldMessagesPanel
                      bookingId={booking.id}
                      variant="admin"
                      placeholder="Gate on the left, call when you arrive…"
                    />
                  </div>
                </div>

                <div className="ds-card">
                  <div className="text-card-title" style={{ color: "#000b49" }}>
                    Internal notes
                  </div>
                  <div className="mt-[14px] space-y-2">
                    <Label htmlFor="internal-note">Internal note</Label>
                    <Textarea
                      id="internal-note"
                      value={noteDraft}
                      onChange={(e) => {
                        setNoteDraft(e.target.value);
                        if (noteError) setNoteError(null);
                      }}
                      placeholder="Gate code, dog on site, customer will EFT after collection…"
                      maxLength={MAX_NOTE_LEN}
                      rows={3}
                      aria-invalid={noteError ? true : undefined}
                      aria-describedby={noteError ? "internal-note-error" : undefined}
                    />
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-meta" style={{ color: "#9aa0a6" }}>
                        {noteDraft.trim().length}/{MAX_NOTE_LEN}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        disabled={noteSaving || !noteDraft.trim()}
                        onClick={() => void addNote()}
                      >
                        {noteSaving ? "Adding…" : "Add"}
                      </Button>
                    </div>
                    {noteError ? (
                      <p
                        id="internal-note-error"
                        role="alert"
                        className="text-sm"
                        style={{ color: "#b3261e" }}
                      >
                        {noteError}
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-[16px]">
                    {notesLoading ? (
                      <p className="text-meta" style={{ color: "#9aa0a6" }}>
                        Loading notes…
                      </p>
                    ) : notesError ? (
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm" style={{ color: "#b3261e" }} role="alert">
                          {notesError}
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void loadNotes()}
                        >
                          Retry
                        </Button>
                      </div>
                    ) : notes.length === 0 ? (
                      <p className="text-meta italic" style={{ color: "#9aa0a6" }}>
                        No internal notes yet.
                      </p>
                    ) : (
                      <ul className="space-y-3">
                        {notes.map((note) => (
                          <li
                            key={note.id}
                            className="rounded-[10px] border border-[#f0f2f6] bg-[#f7f9fb] px-3 py-3"
                          >
                            <p className="text-body whitespace-pre-wrap" style={{ color: "#32373c" }}>
                              {note.body}
                            </p>
                            <p className="text-meta mt-2" style={{ color: "#9aa0a6" }}>
                              {note.author} · {formatNoteTime(note.createdAt)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="ds-card">
                  <div className="text-card-title" style={{ color: "#000b49" }}>
                    Workshop activity
                  </div>
                  <p className="text-meta mt-[6px]" style={{ color: "#9aa0a6" }}>
                    Append-only record of who received and completed cleaning
                    for this rug.
                  </p>
                  <div className="mt-[14px]">
                    {workshopActivityLoading ? (
                      <p className="text-meta" style={{ color: "#9aa0a6" }}>
                        Loading workshop activity…
                      </p>
                    ) : workshopActivityError ? (
                      <div className="flex items-center justify-between gap-3">
                        <p role="alert" className="text-sm" style={{ color: "#b3261e" }}>
                          {workshopActivityError}
                        </p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void loadWorkshopActivity()}
                        >
                          Retry
                        </Button>
                      </div>
                    ) : workshopActivity.length === 0 ? (
                      <p className="text-meta italic" style={{ color: "#9aa0a6" }}>
                        No workshop activity recorded.
                      </p>
                    ) : (
                      <ol className="space-y-3">
                        {workshopActivity.map((entry) => (
                          <li
                            key={entry.id}
                            className="rounded-[10px] border border-[#f0f2f6] bg-[#f7f9fb] px-3 py-3"
                          >
                            <p className="text-body font-bold" style={{ color: "#32373c" }}>
                              {entry.action === "RECEIVED"
                                ? "Received at workshop"
                                : "Cleaning completed"}
                            </p>
                            <p className="text-meta mt-2" style={{ color: "#6b7280" }}>
                              {entry.actorName} · {entry.actorEmail}
                            </p>
                            <p className="text-meta mt-1" style={{ color: "#9aa0a6" }}>
                              Tag {entry.tagCode} · {formatNoteTime(entry.occurredAt)}
                            </p>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-[14px]">
                <div className="ds-card">
                  <div className="text-card-title" style={{ color: "#000b49" }}>
                    Status
                  </div>
                  <div className="mt-[14px] space-y-2">
                    <Label>Current status</Label>
                    <Select
                      value={booking.status}
                      disabled={saving}
                      onValueChange={(val) => void handleStatus(val)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_OPTIONS.map((status) => (
                          <SelectItem key={status} value={status}>
                            {status}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="ds-card">
                  <div className="text-card-title" style={{ color: "#000b49" }}>
                    Assignment
                  </div>
                  <AssignedDriverSummary
                    assignedDriverId={booking.assignedDriverId}
                    assigned={assigned ?? null}
                    drivers={drivers}
                    dayVehicles={
                      Array.isArray(booking.dayVehicles)
                        ? booking.dayVehicles
                        : dayVehicles
                    }
                    standingVehicle={booking.standingVehicle}
                  />
                  <div className="mt-[14px] space-y-2">
                    <Label>Assign driver</Label>
                    <Select
                      value={booking.assignedDriverId || "unassigned"}
                      disabled={saving}
                      onValueChange={(val) => void handleAssign(val)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select driver" />
                      </SelectTrigger>
                      <SelectContent className="max-h-72 overflow-y-auto">
                        <SelectItem value="unassigned">Unassigned</SelectItem>
                        {inactiveAssigned &&
                        !drivers.some((driver) => driver.id === inactiveAssigned.id) ? (
                          <SelectItem value={inactiveAssigned.id} disabled>
                            {inactiveAssigned.name &&
                            inactiveAssigned.name !== inactiveAssigned.id
                              ? inactiveAssigned.name
                              : "Assigned driver"}
                            {inactiveAssigned.vehicle
                              ? ` (${inactiveAssigned.vehicle})`
                              : ""}{" "}
                            — inactive
                          </SelectItem>
                        ) : null}
                        {drivers.map((driver) => (
                          <SelectItem key={driver.id} value={driver.id}>
                            {driver.name}
                            {driver.vehicle ? ` (${driver.vehicle})` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <AssignedDriverCall
                    assignedDriverId={booking.assignedDriverId}
                    drivers={drivers}
                    inactiveAssigned={inactiveAssigned}
                  />
                  {booking.assignedDriverId ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="mt-[12px]"
                      disabled={saving}
                      onClick={() => void handleAssign("unassigned")}
                    >
                      Unassign
                    </Button>
                  ) : null}
                </div>

                {isOfficeCollect(booking) ? (
                  <div className="ds-card">
                    <div className="text-card-title" style={{ color: "#000b49" }}>
                      Office collect
                    </div>
                    <p className="text-meta mt-[6px]" style={{ color: "#9aa0a6" }}>
                      No delivery driver. The client fetches the rug from the branch.
                    </p>
                    <p className="text-body mt-[12px]" style={{ color: "#32373c" }}>
                      {branchLabel(booking)}
                    </p>
                    <p className="text-meta mt-[2px]" style={{ color: "#9aa0a6" }}>
                      {branchForBooking(booking)?.address}
                    </p>
                  </div>
                ) : booking.status === "READY" ||
                booking.status === "DELIVERED" ||
                hasDeliverySchedule(booking) ? (
                  <div className="ds-card">
                    <div className="text-card-title" style={{ color: "#000b49" }}>
                      Delivery
                    </div>
                    <p className="text-meta mt-[6px]" style={{ color: "#9aa0a6" }}>
                      {hasDeliverySchedule(booking)
                        ? "Return window for the customer and the driver’s Today list."
                        : "Set a date and slot so this READY job leaves the to-schedule list and appears on the driver’s Today list."}
                    </p>
                    {booking.status === "READY" ? (
                      <div className="mt-[14px] space-y-3">
                        <div className="space-y-2">
                          <Label htmlFor="delivery-date">Delivery date</Label>
                          <Input
                            id="delivery-date"
                            type="date"
                            value={deliveryDate}
                            disabled={saving}
                            onChange={(event) =>
                              setDeliveryDate(event.target.value)
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Time slot</Label>
                          <Select
                            value={deliverySlot}
                            disabled={saving}
                            onValueChange={(val) =>
                              setDeliverySlot(
                                val === "AFTERNOON" ? "AFTERNOON" : "MORNING"
                              )
                            }
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="MORNING">Morning</SelectItem>
                              <SelectItem value="AFTERNOON">Afternoon</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>Delivery driver</Label>
                          <Select
                            value={deliveryDriverId}
                            disabled={saving}
                            onValueChange={setDeliveryDriverId}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Collecting driver" />
                            </SelectTrigger>
                            <SelectContent className="max-h-72 overflow-y-auto">
                              <SelectItem value="unassigned">
                                Collecting driver
                                {booking.assignedDriverId && assigned
                                  ? ` (${assigned.name})`
                                  : ""}
                              </SelectItem>
                              {drivers.map((driver) => (
                                <SelectItem key={driver.id} value={driver.id}>
                                  {driver.name}
                                  {driver.vehicle ? ` (${driver.vehicle})` : ""}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <Button
                          type="button"
                          className="w-full"
                          disabled={saving || !deliveryDate}
                          onClick={() => void handleScheduleDelivery()}
                        >
                          {saving
                            ? "Saving…"
                            : hasDeliverySchedule(booking)
                              ? "Update delivery"
                              : "Schedule delivery"}
                        </Button>
                      </div>
                    ) : hasDeliverySchedule(booking) ? (
                      <div className="mt-[14px] grid grid-cols-1 gap-[10px]">
                        <div>
                          <div className="text-eyebrow" style={{ color: "#9aa0a6" }}>
                            DELIVERY DATE
                          </div>
                          <p
                            className="text-body mt-[4px]"
                            style={{ color: "#32373c" }}
                          >
                            {formatCollectionLong(booking.deliveryDate!)}
                          </p>
                        </div>
                        <div>
                          <div className="text-eyebrow" style={{ color: "#9aa0a6" }}>
                            TIME SLOT
                          </div>
                          <p
                            className="text-body mt-[4px]"
                            style={{ color: "#32373c" }}
                          >
                            {booking.deliverySlot}
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="ds-card">
                  <div
                    id="ops-override-title"
                    className="text-card-title"
                    style={{ color: "#000b49" }}
                  >
                    Ops override
                  </div>
                  <p
                    id="ops-override-help"
                    className="text-meta mt-[6px]"
                    style={{ color: "#9aa0a6" }}
                  >
                    Manual payment status. You will be asked to confirm. It does
                    not create or change a gateway receipt.
                  </p>
                  <RadioGroup
                    className="mt-[14px]"
                    value={booking.paymentStatus}
                    disabled={saving || pendingPayment !== null}
                    aria-labelledby="ops-override-title"
                    aria-describedby="ops-override-help"
                    onValueChange={requestPaymentChange}
                  >
                    <div className="flex min-h-11 items-center gap-3">
                      <RadioGroupItem value="UNPAID" id="unpaid" disabled={saving || pendingPayment !== null} className="size-5" />
                      <Label htmlFor="unpaid" className="min-h-11 flex-1 cursor-pointer text-destructive font-medium">
                        Unpaid
                      </Label>
                    </div>
                    <div className="flex min-h-11 items-center gap-3">
                      <RadioGroupItem value="DEPOSIT" id="deposit" disabled={saving || pendingPayment !== null} className="size-5" />
                      <Label htmlFor="deposit" className="min-h-11 flex-1 cursor-pointer text-orange-500 font-medium">
                        Deposit paid
                      </Label>
                    </div>
                    <div className="flex min-h-11 items-center gap-3">
                      <RadioGroupItem value="PAID" id="paid" disabled={saving || pendingPayment !== null} className="size-5" />
                      <Label htmlFor="paid" className="min-h-11 flex-1 cursor-pointer text-green-600 font-medium">
                        Paid in full
                      </Label>
                    </div>
                  </RadioGroup>
                </div>

                <Dialog
                  open={pendingPayment !== null}
                  onOpenChange={(open) => {
                    if (!open && !saving) setPendingPayment(null);
                  }}
                >
                  <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                      <DialogTitle>Confirm payment status?</DialogTitle>
                      <DialogDescription>
                        {pendingPayment
                          ? `Change this booking from ${PAYMENT_OVERRIDE_LABEL[pendingPayment.from]} to ${PAYMENT_OVERRIDE_LABEL[pendingPayment.to]}?`
                          : ""}
                      </DialogDescription>
                    </DialogHeader>
                    {pendingPayment ? (
                      <p className="text-sm leading-relaxed text-[#32373c]">
                        {paymentOverrideWarning(pendingPayment.to)} This does not
                        create a gateway receipt.
                      </p>
                    ) : null}
                    <DialogFooter className="mt-2">
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-11"
                        disabled={saving}
                        onClick={() => setPendingPayment(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant={upgrading ? "default" : "highlight"}
                        className={
                          upgrading
                            ? "min-h-11 px-5 text-[13px] font-extrabold"
                            : "min-h-11"
                        }
                        disabled={saving || !pendingPayment}
                        onClick={() => void confirmPaymentChange()}
                      >
                        {saving
                          ? "Saving…"
                          : pendingPayment
                            ? `Set to ${PAYMENT_OVERRIDE_LABEL[pendingPayment.to]}`
                            : "Confirm"}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          </>
        )}
      </div>
    </AdminPortalShell>
  );
}
