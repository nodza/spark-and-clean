"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Navigation,
  Phone,
  ShieldAlert,
} from "lucide-react";
import { RugConditionNotices } from "@/components/booking/RugConditionNotices";
import { RugPhotoGallery } from "@/components/booking/RugPhotoGallery";
import { TechAppShell } from "@/components/layout/TechAppShell";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/useRequireClientAuth";
import {
  jobStopDate,
  jobStopDriverId,
  jobStopSlot,
} from "@/lib/deliverySchedule";
import {
  bookingAddOnLabels,
  formatBadgeDate,
  isDisplayablePhotoUrl,
  paymentBadgeClass,
  slotTimeLabel,
  slotWindowLabel,
  techStopKind,
  techTagClass,
} from "@/lib/techUi";
import { useBookingStore } from "@/store/useBookingStore";
import { useBookingLiveTracking } from "@/hooks/useBookingLiveTracking";
import type { Booking, BookingRug } from "@/types/booking";
import { formatServiceAreaLabel } from "@/types/user";
import { cn } from "@/lib/utils";
import { telHref } from "@/lib/phone";
import { FieldMessagesPanel } from "@/components/booking/FieldMessagesPanel";
import { bookingRugs } from "@/lib/bookingRugs";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ClientSignaturePad } from "@/components/tech/ClientSignaturePad";
import {
  everyRugTagged,
  isVanCollectStatus,
  isVanDeliverStatus,
} from "@/lib/fieldStatus";
import { DriverMeasurement } from "@/components/tech/DriverMeasurement";
import { RugTagCard } from "@/components/tech/RugTagIntake";
import { Textarea } from "@/components/ui/textarea";
import {
  formatAssignedDriverLine,
  resolveJobVehicles,
} from "@/lib/vehicle";

type LoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; booking: Booking }
  | { kind: "forbidden" }
  | { kind: "not_found" }
  | { kind: "error"; message: string };

type ClientStopConfirmation = {
  signature: string;
  confirmed?: boolean;
  clientName?: string;
  comments?: string;
};

function mapsUrl(booking: Booking): string {
  if (
    booking.coordinates &&
    Number.isFinite(booking.coordinates.lat) &&
    Number.isFinite(booking.coordinates.lng)
  ) {
    const query = `${booking.coordinates.lat},${booking.coordinates.lng}`;
    return `https://www.google.com/maps/search/?api=1&query=${query}`;
  }

  const query = encodeURIComponent(
    [booking.addressLine1, booking.suburb, booking.city, booking.postalCode]
      .filter(Boolean)
      .join(", ")
  );
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

export function TechJobDetailClient() {
  const params = useParams();
  const router = useRouter();
  const rawId = params.id;
  const id = (Array.isArray(rawId) ? rawId[0] : rawId) ?? "";
  const { user, ready } = useRequireAuth(["technician"], "/tech/login");
  const {
    fetchBookingById,
    completeStop,
    saveMeasuredSize,
    savePickupDetails,
  } =
    useBookingStore();
  const storeBooking = useBookingStore((s) =>
    s.bookings.find((b) => b.id === id)
  );

  const [loadState, setLoadState] = useState<LoadState>({ kind: "idle" });
  const [pendingStatus, setPendingStatus] = useState<
    "COLLECTED" | "DELIVERED" | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const fieldUpdateLock = useRef(false);
  const [trackedId, setTrackedId] = useState(id);
  const loadSeq = useRef(0);
  if (id !== trackedId) {
    setTrackedId(id);
    setLoadState({ kind: id ? "loading" : "not_found" });
    setPendingStatus(null);
    setActionError(null);
  }

  useLayoutEffect(() => {
    loadSeq.current += 1;
    fieldUpdateLock.current = false;
  }, [id]);

  // Poll API so status stays live without a hard refresh
  const tracking = useBookingLiveTracking(
    id,
    ready && !!user?.driverProfileId && !!id
  );

  const loadJob = useCallback(async () => {
    if (!ready || !user) return;

    if (!id) {
      setLoadState({ kind: "not_found" });
      return;
    }

    if (!user.driverProfileId) {
      setLoadState({ kind: "forbidden" });
      return;
    }

    const seq = ++loadSeq.current;
    const stillCurrent = () => seq === loadSeq.current;

    setLoadState({ kind: "loading" });
    try {
      const booking = await fetchBookingById(id);
      if (!stillCurrent()) return;
      if (!booking) {
        setLoadState({ kind: "not_found" });
        return;
      }
      if (jobStopDriverId(booking) !== user.driverProfileId) {
        setLoadState({ kind: "forbidden" });
        return;
      }
      setLoadState({ kind: "ready", booking });
    } catch (err) {
      if (!stillCurrent()) return;
      const status =
        err && typeof err === "object" && "status" in err
          ? Number((err as { status: number }).status)
          : 0;
      if (status === 403 || status === 401) {
        setLoadState({ kind: "forbidden" });
        return;
      }
      setLoadState({
        kind: "error",
        message:
          err instanceof Error ? err.message : "Could not load this job",
      });
    }
  }, [fetchBookingById, id, ready, user]);

  useEffect(() => {
    if (tracking.forbidden) return;
    let active = true;
    queueMicrotask(() => {
      if (active) void loadJob();
    });
    return () => {
      active = false;
    };
  }, [loadJob, tracking.forbidden]);

  const confirmedTracking = tracking.booking;
  if (tracking.forbidden) {
    if (loadState.kind !== "forbidden") setLoadState({ kind: "forbidden" });
  } else if (
    confirmedTracking &&
    confirmedTracking.id === id &&
    user?.driverProfileId &&
    jobStopDriverId(confirmedTracking) === user.driverProfileId &&
    loadState.kind === "forbidden"
  ) {
    setLoadState({ kind: "ready", booking: confirmedTracking });
  }

  useLayoutEffect(() => {
    if (!tracking.forbidden) return;
    loadSeq.current += 1;
  }, [tracking.forbidden]);

  // Reflect live store updates (poll / saved PATCH) into the detail UI.
  // Skip while a van update is in flight so a failed save cannot flash a new status.
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active || fieldUpdateLock.current) return;
      if (!storeBooking || !user?.driverProfileId) return;
      if (jobStopDriverId(storeBooking) !== user.driverProfileId) {
        setLoadState((prev) =>
          prev.kind === "ready" && prev.booking.id === storeBooking.id
            ? { kind: "forbidden" }
            : prev
        );
        return;
      }
      setLoadState((prev) => {
        if (prev.kind === "ready" && prev.booking.id === storeBooking.id) {
          if (prev.booking === storeBooking) return prev;
          return { kind: "ready", booking: storeBooking };
        }
        return prev;
      });
    });
    return () => {
      active = false;
    };
  }, [storeBooking, user?.driverProfileId]);

  const handleStatusUpdate = async (
    newStatus: "COLLECTED" | "DELIVERED",
    confirmation: ClientStopConfirmation
  ): Promise<string | null> => {
    if (loadState.kind !== "ready" || pendingStatus || fieldUpdateLock.current) {
      return "This stop is already being saved.";
    }
    const bookingId = loadState.booking.id;
    const previous = loadState.booking;

    fieldUpdateLock.current = true;
    setActionError(null);
    setPendingStatus(newStatus);

    const error = await completeStop(bookingId, {
      status: newStatus,
      ...confirmation,
    });
    const saved = useBookingStore
      .getState()
      .bookings.find((candidate) => candidate.id === bookingId);

    if (error || !saved) {
      fieldUpdateLock.current = false;
      setPendingStatus(null);
      setActionError(error ?? "Could not save this job. Try again.");
      toast.error(error ?? "Could not save this job. Try again.");
      setLoadState({ kind: "ready", booking: previous });
      return error ?? "Could not save this job. Try again.";
    }

    setLoadState({ kind: "ready", booking: saved });
    fieldUpdateLock.current = false;
    setPendingStatus(null);

    toast.success(
      newStatus === "COLLECTED"
        ? "Marked collected — status saved"
        : "Marked delivered — status saved"
    );
    router.push("/tech/dashboard");
    return null;
  };

  const handleSaveMeasurement = async (
    widthM: number,
    lengthM: number,
    rugId?: string
  ) => {
    if (loadState.kind !== "ready" || pendingStatus || fieldUpdateLock.current) {
      return "Could not save this size. Try again.";
    }
    const bookingId = loadState.booking.id;
    const previous = loadState.booking;

    fieldUpdateLock.current = true;
    setActionError(null);

    const error = await saveMeasuredSize(bookingId, { widthM, lengthM, rugId });
    const readSaved = () =>
      useBookingStore
        .getState()
        .bookings.find((candidate) => candidate.id === bookingId);

    let saved = readSaved();
    const priced = (booking: Booking | undefined) => {
      if (!booking?.measuredQuote || typeof booking.billing?.amountDueCents !== "number") {
        return false;
      }
      const line =
        bookingRugs(booking).find((rug) => rug.id === rugId) ??
        bookingRugs(booking)[0];
      return line?.widthM === widthM && line?.lengthM === lengthM;
    };

    if (!error && !priced(saved)) {
      try {
        saved = (await fetchBookingById(bookingId)) ?? readSaved();
      } catch {
        saved = readSaved();
      }
    }

    if (error || !saved) {
      fieldUpdateLock.current = false;
      setLoadState({ kind: "ready", booking: previous });
      return error ?? "Could not save this size. Try again.";
    }

    setLoadState({ kind: "ready", booking: saved });
    fieldUpdateLock.current = false;

    if (!priced(saved)) {
      toast.error(
        "Size saved, but the updated price did not come back. Open the job again in a moment."
      );
      return null;
    }

    toast.success("Size saved.");
    return null;
  };

  const handleSavePickupDetails = async (
    rugColor: string,
    specialNotes: string,
    rugId?: string
  ) => {
    if (loadState.kind !== "ready" || fieldUpdateLock.current) {
      return "Could not save rug details. Try again.";
    }
    const bookingId = loadState.booking.id;
    const previous = loadState.booking;

    fieldUpdateLock.current = true;
    const error = await savePickupDetails(bookingId, {
      rugColor,
      specialNotes,
      rugId,
    });
    const saved = useBookingStore
      .getState()
      .bookings.find((candidate) => candidate.id === bookingId);

    if (error || !saved) {
      fieldUpdateLock.current = false;
      setLoadState({ kind: "ready", booking: previous });
      return error ?? "Could not save rug details. Try again.";
    }

    setLoadState({ kind: "ready", booking: saved });
    fieldUpdateLock.current = false;
    return null;
  };

  const showJob = loadState.kind === "ready";

  if (showJob) {
    return (
      <JobContent
        booking={loadState.booking}
        driverName={user?.name ?? ""}
        pendingStatus={pendingStatus}
        actionError={actionError}
        onStatusUpdate={handleStatusUpdate}
        onSaveMeasurement={handleSaveMeasurement}
        onSavePickupDetails={handleSavePickupDetails}
        onTagged={(booking) => setLoadState({ kind: "ready", booking })}
        onBack={() => router.push("/tech/dashboard")}
      />
    );
  }

  return (
    <TechAppShell activeTab="job">
      <button
        type="button"
        onClick={() => router.push("/tech/dashboard")}
        disabled={pendingStatus !== null}
        className="mb-3.5 inline-flex min-h-11 items-center text-[13px] font-bold text-[#0a7a63] hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:opacity-40"
      >
        ← Today
      </button>

      {loadState.kind === "idle" ||
      loadState.kind === "loading" ||
      !ready ||
      !user ? (
        <JobLoadingState />
      ) : null}

      {loadState.kind === "forbidden" ? (
        <JobBlockedState
          title="Job not assigned to you"
          description="This booking is assigned to another technician. You can only open jobs on your route."
          icon={<ShieldAlert className="size-6 text-destructive" />}
        />
      ) : null}

      {loadState.kind === "not_found" ? (
        <JobBlockedState
          title="Job not found"
          description="We couldn’t find this booking, or it is no longer on your list."
          icon={<AlertCircle className="size-6 text-[#9aa0a6]" />}
        />
      ) : null}

      {loadState.kind === "error" ? (
        <JobBlockedState
          title="Couldn’t load job"
          description={loadState.message}
          icon={<AlertCircle className="size-6 text-[#9aa0a6]" />}
          action={
            <Button type="button" onClick={() => void loadJob()}>
              Try again
            </Button>
          }
        />
      ) : null}

    </TechAppShell>
  );
}

function JobLoadingState() {
  return (
    <div className="space-y-4" role="status" aria-busy="true">
      <div className="h-[220px] animate-pulse rounded-[14px] bg-white" />
      <div className="h-24 animate-pulse rounded-xl bg-white" />
      <span className="sr-only">Loading job details</span>
    </div>
  );
}

function JobBlockedState({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-[14px] border border-[#e3e7ed] bg-white px-6 py-10 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[#f0f2f6]">
        {icon}
      </div>
      <h1 className="text-lg font-extrabold text-navy">{title}</h1>
      <p className="mt-2 max-w-sm text-sm text-[#6b7280]">{description}</p>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {action}
        <Link
          href="/tech/dashboard"
          prefetch={false}
          className="inline-flex h-10 items-center justify-center rounded-md border border-[#e3e7ed] bg-white px-4 text-sm font-medium text-navy hover:bg-[#f5f7fa]"
        >
          Back to Today
        </Link>
      </div>
    </div>
  );
}

function JobPhotos({
  conditionPhotos,
  labelPhotos,
}: {
  conditionPhotos: string[];
  labelPhotos: string[];
}) {
  if (conditionPhotos.length === 0 && labelPhotos.length === 0) {
    return <p className="mt-1 text-xs text-[#9aa0a6]">No photos uploaded</p>;
  }

  return (
    <div className="mt-2 space-y-3">
      {conditionPhotos.length > 0 ? (
        <RugPhotoGallery title="Condition" label="Condition" photos={conditionPhotos} />
      ) : null}
      {labelPhotos.length > 0 ? (
        <RugPhotoGallery title="Label" label="Label" photos={labelPhotos} />
      ) : null}
    </div>
  );
}

function JobContent({
  booking,
  driverName,
  pendingStatus,
  actionError,
  onStatusUpdate,
  onSaveMeasurement,
  onSavePickupDetails,
  onTagged,
  onBack,
}: {
  booking: Booking;
  driverName: string;
  pendingStatus: "COLLECTED" | "DELIVERED" | null;
  actionError: string | null;
  onTagged: (booking: Booking) => void;
  onStatusUpdate: (
    status: "COLLECTED" | "DELIVERED",
    confirmation: ClientStopConfirmation
  ) => Promise<string | null>;
  onSaveMeasurement: (
    widthM: number,
    lengthM: number,
    rugId?: string
  ) => Promise<string | null>;
  onSavePickupDetails: (
    rugColor: string,
    specialNotes: string,
    rugId?: string
  ) => Promise<string | null>;
  onBack: () => void;
}) {
  const [savingPickupDetails, setSavingPickupDetails] = useState(false);
  const [collectNoticeOpen, setCollectNoticeOpen] = useState(false);
  const [confirmationStatus, setConfirmationStatus] = useState<
    "COLLECTED" | "DELIVERED" | null
  >(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [signaturePadKey, setSignaturePadKey] = useState(0);
  const [deliveryConfirmed, setDeliveryConfirmed] = useState(false);
  const [deliveryClientName, setDeliveryClientName] = useState("");
  const [deliveryComments, setDeliveryComments] = useState("");
  const [deliveryCommentsOpen, setDeliveryCommentsOpen] = useState(false);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);

  const phone = booking.customer.phone?.trim() ?? "";
  const phoneHref = phone ? telHref(phone) : null;
  const busy = pendingStatus !== null || savingPickupDetails;
  const kind = techStopKind(booking.status);
  const vehicleLine = formatAssignedDriverLine(
    driverName,
    resolveJobVehicles(booking.dayVehicles, booking.standingVehicle)
  );
  const canCollect =
    isVanCollectStatus(booking.status) || pendingStatus === "COLLECTED";
  const canDeliver =
    isVanDeliverStatus(booking.status) || pendingStatus === "DELIVERED";
  const rugLines = bookingRugs(booking);
  const hasTagCode = everyRugTagged(rugLines);
  const canEditPickupDetails =
    isVanCollectStatus(booking.status) && pendingStatus !== "COLLECTED";

  async function submitPickupDetails(
    rug: BookingRug,
    rugColor: string,
    specialNotes: string
  ) {
    if (busy) return;
    setSavingPickupDetails(true);
    const error = await onSavePickupDetails(rugColor, specialNotes, rug.id);
    setSavingPickupDetails(false);
    if (error) {
      toast.error(error);
      return error;
    }
    toast.success("Rug details saved.");
    return null;
  }

  function openConfirmation(status: "COLLECTED" | "DELIVERED") {
    if (busy) return;
    setConfirmationStatus(status);
    setSignature(null);
    setSignaturePadKey((key) => key + 1);
    setDeliveryConfirmed(false);
    setDeliveryClientName("");
    setDeliveryComments("");
    setDeliveryCommentsOpen(false);
    setConfirmationError(null);
  }

  function acknowledgeCollectNotice() {
    if (busy) return;
    setCollectNoticeOpen(false);
    openConfirmation("COLLECTED");
  }

  async function submitConfirmation() {
    if (!confirmationStatus || busy) return;
    if (!signature) {
      setConfirmationError("Ask the client to sign before continuing.");
      return;
    }
    if (confirmationStatus === "DELIVERED" && !deliveryConfirmed) {
      setConfirmationError("The client must confirm the delivery condition.");
      return;
    }
    if (confirmationStatus === "DELIVERED" && !deliveryClientName.trim()) {
      setConfirmationError("Enter the client's name.");
      return;
    }

    setConfirmationError(null);
    const error = await onStatusUpdate(confirmationStatus, {
      signature,
      ...(confirmationStatus === "DELIVERED"
        ? {
            confirmed: deliveryConfirmed,
            clientName: deliveryClientName,
            comments: deliveryComments,
          }
        : {}),
    });
    if (error) {
      setConfirmationError(error);
      // Punch rollback (and similar) invalidates the stored signature — force a fresh pad.
      setSignature(null);
      setSignaturePadKey((key) => key + 1);
    }
  }

  const needsTag = canCollect && !hasTagCode && !busy;
  const showActionBar = canCollect || canDeliver;

  const actionButtonClass =
    "flex h-[50px] w-full min-w-0 touch-manipulation items-center justify-center gap-2 rounded-full text-[14.5px] font-extrabold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70";

  const actionBar = showActionBar ? (
    <div className="min-w-0">
      {actionError ? (
        <p
          className="mb-2.5 rounded-xl border border-[#f6c9c9] bg-[#fdecec] px-3 py-2 text-sm font-semibold text-[#b33232]"
          role="alert"
        >
          {actionError}
        </p>
      ) : null}
      {needsTag ? (
        <p
          id="collect-tag-hint"
          className="mb-2 text-center text-xs font-semibold text-[#6b7280]"
        >
          {rugLines.length > 1
            ? "Tag every rug before collecting."
            : "Attach a tag code before collecting."}
        </p>
      ) : null}
      {canCollect ? (
        <button
          type="button"
          disabled={busy || !hasTagCode}
          aria-busy={pendingStatus === "COLLECTED"}
          aria-describedby={needsTag ? "collect-tag-hint" : undefined}
          aria-haspopup="dialog"
          onClick={() => {
            if (hasTagCode) setCollectNoticeOpen(true);
          }}
          className={cn(actionButtonClass, "bg-navy hover:bg-[#001a6e] active:bg-[#000833]")}
        >
          {pendingStatus === "COLLECTED" ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : null}
          {pendingStatus === "COLLECTED" ? "Saving…" : "Collect with signature"}
        </button>
      ) : null}
      {canDeliver ? (
        <button
          type="button"
          disabled={busy}
          aria-busy={pendingStatus === "DELIVERED"}
          onClick={() => openConfirmation("DELIVERED")}
          className={cn(
            actionButtonClass,
            "bg-[#0a7a63] hover:bg-[#086b56] active:bg-[#065a48]"
          )}
        >
          {pendingStatus === "DELIVERED" ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <CheckCircle2 className="size-5" aria-hidden />
          )}
          {pendingStatus === "DELIVERED" ? "Saving…" : "Confirm delivery"}
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <TechAppShell activeTab="job" actionBar={actionBar}>
      <Dialog
        open={collectNoticeOpen && canCollect}
        onOpenChange={setCollectNoticeOpen}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[min(100dvh-2rem,36rem)] gap-4 overflow-y-auto rounded-2xl p-5 sm:max-w-md"
        >
          <DialogHeader className="space-y-1.5 text-left">
            <DialogTitle className="text-xl font-extrabold tracking-tight text-navy">
              Before the client signs
            </DialogTitle>
            <DialogDescription className="text-[13.5px] leading-relaxed text-[#6b7280]">
              Hand them the phone. These are the same condition notes they accepted when they booked.
            </DialogDescription>
          </DialogHeader>
          <RugConditionNotices
            id="collection-rug-condition"
            variant="collection"
            showHeading={false}
          />
          <div className="flex flex-col gap-2">
            <DialogClose asChild>
              <button
                type="button"
                className="flex h-11 w-full items-center justify-center rounded-full border border-[#e3e7ed] bg-white text-[14px] font-extrabold text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
              >
                Back
              </button>
            </DialogClose>
            <button
              type="button"
              disabled={busy}
              onClick={acknowledgeCollectNotice}
              className="flex h-[50px] w-full items-center justify-center rounded-full bg-navy text-[14.5px] font-extrabold text-white hover:bg-[#001a6e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
            >
              Continue to signature
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="pb-2">
      <button
        type="button"
        onClick={onBack}
        disabled={busy}
        className="mb-3.5 inline-flex min-h-11 items-center text-[13px] font-bold text-[#0a7a63] hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:opacity-40"
      >
        ← Today
      </button>
      <section className="overflow-hidden rounded-[14px] border border-[#e3e7ed] bg-white">
        <div className="p-[18px]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="break-words text-[10px] font-extrabold tracking-[0.12em] text-[#9aa0a6]">
                {booking.id} ·{" "}
                {booking.status === "READY" ? "DELIVERY" : "COLLECTION"}
              </div>
              <h1 className="mt-1.5 text-xl font-extrabold text-navy">
                {booking.customer.name}
              </h1>
              {vehicleLine ? (
                <p className="mt-1 text-[13px] font-semibold text-[#6b7280]">
                  {vehicleLine}
                </p>
              ) : null}
              {phoneHref ? (
                <a
                  href={phoneHref}
                  className="mt-1 inline-block text-sm font-semibold text-[#0a7a63] underline-offset-2 hover:underline"
                >
                  {phone}
                </a>
              ) : (
                <p className="mt-1 text-sm text-[#9aa0a6]">No phone number</p>
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <span className="text-[11px] font-bold tabular-nums text-[#6b7280]">
                <span className="sr-only">
                  {booking.status === "READY" ? "Delivery date " : "Collection date "}
                </span>
                {formatBadgeDate(
                  jobStopDate(booking) ?? booking.collectionDate
                )}
              </span>
              <span
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[10px] font-extrabold",
                  techTagClass(kind)
                )}
              >
                <span className="sr-only">Slot </span>
                {slotWindowLabel(jobStopSlot(booking))} ·{" "}
                {slotTimeLabel(jobStopSlot(booking))}
              </span>
              <span
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[10px] font-extrabold",
                  paymentBadgeClass(booking.paymentStatus)
                )}
              >
                <span className="sr-only">Payment status </span>
                {booking.paymentStatus}
              </span>
            </div>
          </div>

          <div className="my-4 h-px bg-[#f0f2f6]" />

          <p className="text-sm leading-relaxed text-[#32373c]">
            {booking.addressLine1}
            <br />
            {booking.suburb}
            {booking.city ? `, ${formatServiceAreaLabel(booking.city)}` : null}
            {booking.postalCode ? ` ${booking.postalCode}` : null}
          </p>

          <div className="mt-4 flex gap-2">
            <a
              href={mapsUrl(booking)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-navy text-[12.5px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
            >
              <Navigation className="size-4" aria-hidden />
              Navigate
            </a>
            {phoneHref ? (
              <a
                href={phoneHref}
                className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[#0a7a63] text-[12.5px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
              >
                <Phone className="size-4" aria-hidden />
                Call
              </a>
            ) : (
              <button
                type="button"
                disabled
                className="flex h-11 flex-1 items-center justify-center rounded-[10px] bg-[#e3e7ed] text-[12.5px] font-bold text-[#9aa0a6] disabled:cursor-not-allowed"
              >
                No number
              </button>
            )}
          </div>
        </div>
      </section>

      <p className="mb-2.5 mt-[22px] text-[10.5px] font-extrabold tracking-[0.13em] text-[#9aa0a6]">
        ITEMS TO COLLECT
      </p>
      <div className="flex flex-col gap-3">
        {rugLines.map((rug, index) => {
          const lineAddOns = bookingAddOnLabels(rug.addOns);
          const lineCondition = (rug.photos ?? []).filter(isDisplayablePhotoUrl);
          const lineLabels = (rug.labelPhotos ?? []).filter(isDisplayablePhotoUrl);
          return (
            <div
              key={rug.id}
              className="rounded-xl border border-[#e3e7ed] bg-white px-[15px] py-3.5"
            >
              <div className="text-[10px] font-extrabold tracking-[0.12em] text-[#9aa0a6]">
                Rug {index + 1} / {rugLines.length}
              </div>
              <div className="text-sm font-bold text-navy">{rug.type}</div>
              <DriverMeasurement
                booking={booking}
                rug={rug}
                disabled={busy}
                onSave={onSaveMeasurement}
              />
              <div className="mt-3">
                <div className="text-[10px] font-extrabold tracking-[0.12em] text-[#9aa0a6]">
                  ADD-ONS
                </div>
                {lineAddOns.length > 0 ? (
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {lineAddOns.map((label) => (
                      <li
                        key={label}
                        className="rounded-full border border-[#e3e7ed] bg-[#f5f7fa] px-2.5 py-1 text-[11px] font-bold text-navy"
                      >
                        {label}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-[#9aa0a6]">None</p>
                )}
              </div>
              <div className="mt-3">
                <div className="text-[10px] font-extrabold tracking-[0.12em] text-[#9aa0a6]">
                  PHOTOS
                </div>
                <JobPhotos
                  key={`${booking.id}-${rug.id}`}
                  conditionPhotos={lineCondition}
                  labelPhotos={lineLabels}
                />
              </div>
              <RugLineDetails
                rug={rug}
                canEdit={canEditPickupDetails}
                disabled={busy}
                saving={savingPickupDetails}
                onSave={(color, notes) => submitPickupDetails(rug, color, notes)}
              />
              {canCollect ? (
                <RugTagCard
                  booking={booking}
                  rug={rug}
                  index={index}
                  total={rugLines.length}
                  onTagged={onTagged}
                  disabled={busy}
                  compact
                />
              ) : null}
            </div>
          );
        })}
      </div>
      <p className="mb-2.5 mt-[22px] text-[10.5px] font-extrabold tracking-[0.13em] text-[#9aa0a6]">
        FIELD MESSAGES
      </p>
      <div className="rounded-xl border border-[#e3e7ed] bg-white px-[15px] py-3.5">
        <p className="mb-3 text-xs text-[#9aa0a6]">
          Tell dispatch what happened at the door. Ops replies show here.
        </p>
        <FieldMessagesPanel
          bookingId={booking.id}
          variant="tech"
          placeholder="No one home, gate on the left…"
          emptyLabel="No messages yet."
        />
      </div>

      <div className="mt-[22px]">
        {!pendingStatus && booking.status === "COLLECTED" ? (
          <div className="rounded-full border border-[#e3e7ed] bg-white py-3.5 text-center text-sm font-bold text-[#9aa0a6]">
            Collected
          </div>
        ) : null}

        {!pendingStatus &&
        (booking.status === "CLEANING" || booking.status === "DRYING") ? (
          <div className="rounded-full border border-[#e3e7ed] bg-white py-3.5 text-center text-sm font-bold text-[#9aa0a6]">
            In progress at depot
          </div>
        ) : null}

        {!pendingStatus && booking.status === "DELIVERED" ? (
          <div className="rounded-full border border-[#bfe9dc] bg-[#eafaf5] py-3.5 text-center text-sm font-bold text-[#0a7a63]">
            Job completed
          </div>
        ) : null}
      </div>
      </div>

      <Dialog
        open={confirmationStatus !== null}
        onOpenChange={(open) => {
          if (!open && !pendingStatus) setConfirmationStatus(null);
        }}
      >
        <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
          <div className="space-y-4 overflow-y-auto px-6 pt-6">
            <DialogHeader>
              <DialogTitle>
                {confirmationStatus === "COLLECTED"
                  ? "Client collection signature"
                  : "Confirm rug delivery"}
              </DialogTitle>
              <DialogDescription>
                The client must be present to sign. If they are not home, do not
                complete this stop; return and try again later.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <p className="text-sm font-bold text-navy">Client signature</p>
              <ClientSignaturePad key={signaturePadKey} onChange={setSignature} />
            </div>

            {confirmationStatus === "DELIVERED" ? (
              <div className="space-y-4">
                <label className="flex items-start gap-3 rounded-xl border border-[#d9dee8] p-3 text-sm leading-relaxed text-[#32373c]">
                  <input
                    type="checkbox"
                    checked={deliveryConfirmed}
                    onChange={(event) => setDeliveryConfirmed(event.target.checked)}
                    className="mt-1 size-4 accent-[#0a7a63]"
                  />
                  <span>
                    I can confirm that the above rug(s) have been delivered after
                    cleaning and returned in clean and satisfactory condition.
                  </span>
                </label>
                <label className="block text-sm font-bold text-navy">
                  Client name
                  <input
                    value={deliveryClientName}
                    onChange={(event) => setDeliveryClientName(event.target.value)}
                    maxLength={120}
                    autoComplete="name"
                    className="mt-1.5 h-11 w-full rounded-lg border border-[#d9dee8] px-3 font-normal text-[#32373c] outline-none focus-visible:ring-2 focus-visible:ring-teal"
                  />
                </label>
                {deliveryCommentsOpen ? (
                  <label className="block text-sm font-bold text-navy">
                    Comments (optional)
                    <Textarea
                      value={deliveryComments}
                      onChange={(event) => setDeliveryComments(event.target.value)}
                      maxLength={1000}
                      rows={3}
                      className="mt-1.5 font-normal"
                    />
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDeliveryCommentsOpen(true)}
                    className="text-sm font-semibold text-[#0a7a63] underline-offset-2 hover:underline"
                  >
                    Add comments (optional)
                  </button>
                )}
              </div>
            ) : null}

            {confirmationError ? (
              <p className="text-sm font-semibold text-[#b33232]" role="alert">
                {confirmationError}
              </p>
            ) : null}
          </div>

          <DialogFooter className="sticky bottom-0 border-t border-[#e8ecf2] bg-white px-6 py-4 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmationStatus(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                busy ||
                !signature ||
                (confirmationStatus === "DELIVERED" &&
                  (!deliveryConfirmed || !deliveryClientName.trim()))
              }
              onClick={() => void submitConfirmation()}
            >
              {pendingStatus ? "Saving…" : "Save and complete stop"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TechAppShell>
  );
}

function RugLineDetails({
  rug,
  canEdit,
  disabled,
  saving,
  onSave,
}: {
  rug: BookingRug;
  canEdit: boolean;
  disabled: boolean;
  saving: boolean;
  onSave: (color: string, notes: string) => Promise<string | null | undefined>;
}) {
  const serverColor = rug.color ?? "";
  const serverNotes = rug.specialNotes ?? "";
  const [rugColor, setRugColor] = useState(serverColor);
  const [specialNotes, setSpecialNotes] = useState(serverNotes);
  const [error, setError] = useState<string | null>(null);
  const [appliedRugDetails, setAppliedRugDetails] = useState({
    id: rug.id,
    color: serverColor,
    notes: serverNotes,
  });
  if (
    appliedRugDetails.id !== rug.id ||
    appliedRugDetails.color !== serverColor ||
    appliedRugDetails.notes !== serverNotes
  ) {
    setAppliedRugDetails({
      id: rug.id,
      color: serverColor,
      notes: serverNotes,
    });
    setRugColor(serverColor);
    setSpecialNotes(serverNotes);
  }

  return (
    <div className="mt-3 rounded-lg border border-[#e3e7ed] bg-[#f8fafc] px-3 py-3">
      <div className="text-[10px] font-extrabold tracking-[0.12em] text-[#9aa0a6]">
        COLOUR AND CLIENT NOTES
      </div>
      {canEdit ? (
        <div className="mt-2 space-y-3">
          <label className="block space-y-1 text-xs font-semibold text-[#6b7280]">
            <span>Rug colour</span>
            <input
              value={rugColor}
              maxLength={120}
              onChange={(event) => setRugColor(event.target.value)}
              className="h-10 w-full rounded-md border border-[#d7dce3] bg-white px-3 text-sm font-normal text-[#20252a] outline-none focus:border-[#0a7a63] focus:ring-2 focus:ring-[#0a7a63]/15"
            />
          </label>
          <label className="block space-y-1 text-xs font-semibold text-[#6b7280]">
            <span>Special notes from client</span>
            <Textarea
              value={specialNotes}
              maxLength={1000}
              rows={3}
              onChange={(event) => setSpecialNotes(event.target.value)}
              className="text-sm font-normal"
            />
          </label>
          {error ? (
            <p role="alert" className="text-xs font-semibold text-[#b33232]">
              {error}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={() => {
              void (async () => {
                setError(null);
                const saveError = await onSave(rugColor, specialNotes);
                if (saveError) setError(saveError);
              })();
            }}
          >
            {saving ? "Saving…" : "Save rug details"}
          </Button>
        </div>
      ) : (
        <dl className="mt-2 space-y-2 text-sm text-[#32373c]">
          <div>
            <dt className="text-xs text-[#9aa0a6]">Rug colour</dt>
            <dd>{rug.color?.trim() || "Not provided"}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#9aa0a6]">Special notes</dt>
            <dd className="whitespace-pre-wrap">{rug.specialNotes?.trim() || "None"}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}
