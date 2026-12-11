"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Step1Details } from "@/components/booking/Step1Details";
import { Step2Photos } from "@/components/booking/Step2Photos";
import {
  Step3Location,
  type Step3LocationHandle,
} from "@/components/booking/Step3Location";
import { Step4Price } from "@/components/booking/Step4Price";
import { Step5Review } from "@/components/booking/Step5Review";
import { RugListActions } from "@/components/booking/RugListActions";
import { RugSwitcher } from "@/components/booking/RugSwitcher";
import { BookingSuccessPanel } from "@/components/booking/BookingSuccessPanel";
import {
  BookingWizardShell,
  CLIENT_STEP_TITLES,
} from "@/components/booking/BookingWizardShell";
import { generateBookingReference } from "@/lib/bookingReference";
import { MAX_RUGS_PER_BOOKING } from "@/lib/bookingRugs";
import { quoteCollectionFee } from "@/lib/collectionFee";
import {
  emptyWizardRug,
  patchWizardRug,
  quoteWizardRugs,
  wizardRugDetails,
  type WizardRug,
} from "@/lib/wizardRugs";
import { localCalendarDate } from "@/lib/localCalendarDate";
import { estimateQuoteMidpointCents } from "@/lib/promotion/applyCoupon";
import {
  hasFieldErrors,
  validateStep1Dimensions,
  validateStep3Contact,
  type FieldErrors,
} from "@/lib/bookingValidation";
import { getRugTypeLabel } from "@/data/rugTypes";
import { useAuth } from "@/components/auth/AuthProvider";
import { useBookingStore } from "@/store/useBookingStore";
import { Booking, BookingRug, Customer } from "@/types/booking";
import { isPersistedClient } from "@/types/user";
import { branchByKey } from "@/lib/handover";

function latestBookingForEmail(bookings: Booking[], email: string): Booking | undefined {
  const needle = email.toLowerCase();
  return bookings
    .filter((b) => b.customer.email.toLowerCase() === needle)
    .slice()
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )[0];
}

function submittedPhotoKeys(values: string[]): string[] {
  return values.filter(
    (value) => typeof value === "string" && !value.startsWith("blob:")
  );
}

function submittedRugs(rugs: WizardRug[]): BookingRug[] {
  const quote = quoteWizardRugs(rugs);
  return rugs.map((rug, index) => ({
    id: rug.id,
    type: rug.type,
    ...(rug.color.trim() ? { color: rug.color.trim() } : {}),
    ...(rug.specialNotes.trim()
      ? { specialNotes: rug.specialNotes.trim() }
      : {}),
    widthM: rug.widthM,
    lengthM: rug.lengthM,
    areaSqM: rug.areaSqM,
    photos: submittedPhotoKeys(rug.photos),
    labelPhotos: submittedPhotoKeys(rug.labelPhotos),
    addOns: rug.addOns,
    estimatedPriceMin: quote.lines[index]?.totalMin ?? 0,
    estimatedPriceMax: quote.lines[index]?.totalMax ?? 0,
  }));
}

function buildSubmittedBooking(
  formData: Partial<Booking>,
  bookingId: string,
  rugs: WizardRug[]
): Booking {
  const customer = formData.customer || {
    id: "",
    name: "",
    email: "",
    phone: "",
  };

  const inbound = formData.handoverIn === "dropoff" ? "dropoff" : "collection";
  const outbound = formData.handoverOut === "collect" ? "collect" : "delivery";
  const branch =
    inbound === "dropoff" || outbound === "collect"
      ? branchByKey(formData.branchKey)
      : null;
  const officeOnly = inbound === "dropoff" && outbound === "collect" && branch;

  return {
    id: bookingId,
    customer: {
      ...customer,
      id: customer.id || `guest-${Date.now()}`,
    },
    handoverIn: inbound,
    handoverOut: outbound,
    ...(branch ? { branchKey: branch.id } : {}),
    suburb: officeOnly ? branch.area : formData.suburb || "",
    addressLine1: officeOnly ? branch.address : formData.addressLine1 || "",
    city: officeOnly ? branch.serviceCity : formData.city || "",
    ...(formData.postalCode?.trim()
      ? { postalCode: formData.postalCode.trim() }
      : {}),
    coordinates: formData.coordinates,
    collectionDate: formData.collectionDate || localCalendarDate(),
    ...(inbound === "collection"
      ? { collectionSlot: formData.collectionSlot || "MORNING" }
      : {}),
    rugs: submittedRugs(rugs),
    rug: rugs[0]
      ? wizardRugDetails(rugs[0])
      : formData.rug || {
      type: "",
      widthM: null,
      lengthM: null,
      areaSqM: 0,
      photos: [],
    },
    addOns: rugs[0]?.addOns || formData.addOns || {
      odourRemoval: false,
      stainProtection: false,
    },
    estimatedPriceMin: formData.estimatedPriceMin ?? 0,
    estimatedPriceMax: formData.estimatedPriceMax ?? 0,
    couponCode: formData.couponCode,
    promotion: formData.promotion,
    status: "BOOKED",
    paymentStatus: "UNPAID",
    createdAt: new Date().toISOString(),
  };
}

export default function BookingWizard() {
  const router = useRouter();
  const { user, ready } = useAuth();
  // Guests / leftover guest JWTs must not count as logged-in customers
  const sessionEmail = isPersistedClient(user) ? user!.email.trim() : null;
  const isLoggedInCustomer = Boolean(sessionEmail);

  const addBooking = useBookingStore((s) => s.addBooking);
  const fetchBookings = useBookingStore((s) => s.fetchBookings);
  const bookings = useBookingStore((s) => s.bookings);

  const [step, setStep] = useState(1);
  const [submittedBookingId, setSubmittedBookingId] = useState<string | null>(null);
  const [showTypeError, setShowTypeError] = useState(false);
  const [step1Errors, setStep1Errors] = useState<FieldErrors>({});
  const [step3Errors, setStep3Errors] = useState<FieldErrors>({});
  const [sizeSkipped, setSizeSkipped] = useState(false);
  const [wizardRugs, setWizardRugs] = useState<WizardRug[]>(() => [emptyWizardRug()]);
  const [activeRugIndex, setActiveRugIndex] = useState(0);
  const [skippedSizeIds, setSkippedSizeIds] = useState<Record<string, boolean>>({});
  const activeRugIndexRef = useRef(0);
  const activeRugIdRef = useRef(wizardRugs[0]?.id ?? "");
  useEffect(() => {
    activeRugIndexRef.current = activeRugIndex;
    const id = wizardRugs[activeRugIndex]?.id;
    if (id) activeRugIdRef.current = id;
  }, [activeRugIndex, wizardRugs]);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [locatingAddress, setLocatingAddress] = useState(false);
  const locatingRef = useRef(false);
  const step3Ref = useRef<Step3LocationHandle>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [photoGate, setPhotoGate] = useState({ busy: false, failed: false });
  const onPhotoGate = useCallback(
    (gate: { busy: boolean; failed: boolean }) => {
      setPhotoGate((prev) =>
        prev.busy === gate.busy && prev.failed === gate.failed ? prev : gate
      );
    },
    []
  );
  const [formData, setFormData] = useState<Partial<Booking>>({
    rug: { type: "", widthM: null, lengthM: null, areaSqM: 0, photos: [] },
    addOns: {
      odourRemoval: false,
      stainProtection: false,
    },
    customer: { id: "", name: "", email: "", phone: "" },
    handoverIn: "collection",
    handoverOut: "delivery",
  });

  useEffect(() => {
    if (!ready || !sessionEmail) return;
    void fetchBookings({ silent: true });
  }, [ready, sessionEmail, fetchBookings]);

  const [customerInputs, setCustomerInputs] = useState<{
    ready: boolean;
    sessionEmail: string | null;
    bookings: typeof bookings;
    user: typeof user;
  } | null>(null);
  if (
    !customerInputs ||
    customerInputs.ready !== ready ||
    customerInputs.sessionEmail !== sessionEmail ||
    customerInputs.bookings !== bookings ||
    customerInputs.user !== user
  ) {
    setCustomerInputs({ ready, sessionEmail, bookings, user });
    if (ready && sessionEmail) {
      const prior = latestBookingForEmail(bookings, sessionEmail);
      const sessionName = user?.name?.trim() || "";
      const sessionPhone = user?.phone?.trim() || "";

      setFormData((prev) => {
        const customer: Customer = prev.customer || {
          id: "",
          name: "",
          email: "",
          phone: "",
        };

        const looksAutoName =
          !customer.name || customer.name === sessionName;
        const looksAutoPhone =
          !customer.phone || customer.phone === sessionPhone;

        const next: Customer = {
          id: customer.id || prior?.customer.id || user?.id || "",
          email: sessionEmail,
          name: looksAutoName
            ? prior?.customer.name || sessionName
            : customer.name,
          phone: looksAutoPhone
            ? prior?.customer.phone || sessionPhone
            : customer.phone,
        };

        if (
          next.email === customer.email &&
          next.name === customer.name &&
          next.phone === customer.phone &&
          next.id === customer.id
        ) {
          return prev;
        }

        return { ...prev, customer: next };
      });
    }
  }

  const totalSteps = 5;
  const bookingQuote = useMemo(() => quoteWizardRugs(wizardRugs), [wizardRugs]);
  const estimate = {
    totalMin: bookingQuote.totalMin,
    totalMax: bookingQuote.totalMax,
    dimensionsSkipped: bookingQuote.dimensionsSkipped,
  };
  const priceSyncKey = formData.couponCode
    ? `coupon:${formData.couponCode}`
    : `${estimate.totalMin}:${estimate.totalMax}:${formData.estimatedPriceMin ?? ""}:${formData.estimatedPriceMax ?? ""}:${formData.promotion ? "1" : "0"}`;
  const [appliedPriceSync, setAppliedPriceSync] = useState<string | null>(null);
  if (priceSyncKey !== appliedPriceSync) {
    setAppliedPriceSync(priceSyncKey);
    if (
      !formData.couponCode &&
      (formData.estimatedPriceMin !== estimate.totalMin ||
        formData.estimatedPriceMax !== estimate.totalMax ||
        formData.promotion)
    ) {
      setFormData((prev) => {
        if (prev.couponCode) return prev;
        if (
          prev.estimatedPriceMin === estimate.totalMin &&
          prev.estimatedPriceMax === estimate.totalMax &&
          !prev.promotion
        ) {
          return prev;
        }
        const rest = { ...prev };
        delete rest.promotion;
        return {
          ...rest,
          estimatedPriceMin: estimate.totalMin,
          estimatedPriceMax: estimate.totalMax,
        };
      });
    }
  }

  const persistActiveRugFromForm = () => {
    const rugId = activeRugIdRef.current;
    setWizardRugs((prev) => {
      const index = prev.findIndex((rug) => rug.id === rugId);
      if (index < 0) return prev;
      const next = [...prev];
      next[index] = patchWizardRug(prev[index], {
        rug: formData.rug,
        addOns: formData.addOns,
      });
      return next;
    });
  };

  const nextStep = async () => {
    if (locatingRef.current) return;
    if (step === 1 || step === 2) {
      persistActiveRugFromForm();
    }
    if (step === 1) {
      const invalid = wizardRugs.findIndex((rug) => {
        if (!rug.type.trim()) return true;
        return hasFieldErrors(validateStep1Dimensions(rug));
      });
      if (invalid >= 0) {
        const rug = wizardRugs[invalid];
        showRug(invalid);
        setShowTypeError(!rug.type.trim());
        setStep1Errors(validateStep1Dimensions(rug));
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
    }

    if (step === 2 && (photoGate.busy || photoGate.failed)) {
      setSubmitError(
        photoGate.busy
          ? "Wait for photos to finish uploading."
          : "Retry or remove photos that failed to upload."
      );
      return;
    }
    if (step === 2) setSubmitError(null);

    if (step === 3) {
      locatingRef.current = true;
      setLocatingAddress(true);
      let patch: Partial<Booking> = {};
      try {
        patch = (await step3Ref.current?.prepareAddress()) ?? {};
      } catch {
        patch = {};
      } finally {
        locatingRef.current = false;
        setLocatingAddress(false);
      }
      const draft = { ...formData, ...patch };
      const contactErrors = validateStep3Contact(draft);
      setFormData((prev) => ({ ...prev, ...patch }));
      setStep3Errors(contactErrors);
      if (hasFieldErrors(contactErrors)) {
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
    }

    setStep((s) => Math.min(s + 1, totalSteps));
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const prevStep = () => {
    if (step === 1 || step === 2 || step === 4) {
      persistActiveRugFromForm();
    }
    setStep((s) => Math.max(s - 1, 1));
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  const clearStep1Error = (field: string) =>
    setStep1Errors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });

  const clearStep3Error = (field: string) =>
    setStep3Errors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });

  const showRug = (index: number) => {
    const target = wizardRugs[index];
    if (!target) return;
    const from = activeRugIndexRef.current;

    // Persist the rug we're leaving from the live form (photos included) before
    // Step2Photos remounts — its mount effect must not write to the old index.
    if (from !== index) {
      setWizardRugs((prev) => {
        const next = [...prev];
        if (next[from]) {
          next[from] = patchWizardRug(next[from], {
            rug: formData.rug,
            addOns: formData.addOns,
          });
        }
        return next;
      });
    }

    // Sync refs before React re-renders children so photo sync hits this rug.
    activeRugIndexRef.current = index;
    activeRugIdRef.current = target.id;
    setActiveRugIndex(index);
    setSizeSkipped(Boolean(skippedSizeIds[target.id]));
    setFormData((prev) => ({
      ...prev,
      rug: wizardRugDetails(target),
      addOns: target.addOns,
    }));
  };

  const updateFormData = (data: Partial<Booking>) => {
    const rugId = activeRugIdRef.current;
    setWizardRugs((prev) => {
      const index = prev.findIndex((rug) => rug.id === rugId);
      const fallback = activeRugIndexRef.current;
      const i = index >= 0 ? index : fallback;
      if (i < 0 || i >= prev.length) return prev;
      const next = [...prev];
      next[i] = patchWizardRug(next[i], {
        rug: data.rug,
        addOns: data.addOns,
      });
      return next;
    });
    setFormData((prev) => ({ ...prev, ...data }));
  };

  const scrollBookingToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const addRug = () => {
    if (
      photoGate.busy ||
      photoGate.failed ||
      wizardRugs.length >= MAX_RUGS_PER_BOOKING
    ) {
      return;
    }
    const current = wizardRugs[activeRugIndex];
    if (!current?.type) {
      setShowTypeError(true);
      setStep(1);
      scrollBookingToTop();
      return;
    }
    const dimErrors = validateStep1Dimensions(current);
    setStep1Errors(dimErrors);
    if (hasFieldErrors(dimErrors)) {
      setStep(1);
      document.getElementById("rug-dimensions")?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }
    const created = emptyWizardRug();
    // Flush the current rug (incl. photos) before focusing the new empty one.
    setWizardRugs((prev) => {
      const next = [...prev];
      const from = activeRugIndexRef.current;
      if (next[from]) {
        next[from] = patchWizardRug(next[from], {
          rug: formData.rug,
          addOns: formData.addOns,
        });
      }
      return [...next, created];
    });
    const nextIndex = wizardRugs.length;
    activeRugIndexRef.current = nextIndex;
    activeRugIdRef.current = created.id;
    setActiveRugIndex(nextIndex);
    setSizeSkipped(false);
    setShowTypeError(false);
    setStep1Errors({});
    setFormData((prev) => ({
      ...prev,
      rug: wizardRugDetails(created),
      addOns: created.addOns,
    }));
    setStep(1);
    requestAnimationFrame(scrollBookingToTop);
  };

  const removeRug = () => {
    if (wizardRugs.length < 2 || photoGate.busy) return;
    const removed = wizardRugs[activeRugIndex];
    const next = wizardRugs.filter((_, index) => index !== activeRugIndex);
    const index = Math.min(activeRugIndex, next.length - 1);
    activeRugIndexRef.current = index;
    activeRugIdRef.current = next[index].id;
    setWizardRugs(next);
    setActiveRugIndex(index);
    setSkippedSizeIds((prev) => {
      if (!removed) return prev;
      const copy = { ...prev };
      delete copy[removed.id];
      return copy;
    });
    setSizeSkipped(Boolean(skippedSizeIds[next[index].id]));
    setFormData((prev) => ({
      ...prev,
      rug: wizardRugDetails(next[index]),
      addOns: next[index].addOns,
    }));
  };

  const confirmBooking = async () => {
    if (!termsAccepted || isSubmitting) return;

    if (photoGate.busy || photoGate.failed) {
      setStep(2);
      setSubmitError(
        photoGate.busy
          ? "Wait for photos to finish uploading."
          : "Retry or remove photos that failed to upload."
      );
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const contactErrors = validateStep3Contact({
      ...formData,
      customer: {
        name: formData.customer?.name || "",
        phone: formData.customer?.phone || "",
        email: sessionEmail || formData.customer?.email || "",
      },
    });
    const invalidRug = wizardRugs.findIndex((rug) => {
      if (!rug.type.trim()) return true;
      return hasFieldErrors(validateStep1Dimensions(rug));
    });
    if (hasFieldErrors(contactErrors) || invalidRug >= 0) {
      setStep3Errors(contactErrors);
      if (invalidRug >= 0) {
        const rug = wizardRugs[invalidRug];
        showRug(invalidRug);
        setStep1Errors(validateStep1Dimensions(rug));
        setShowTypeError(!rug.type.trim());
        setStep(1);
      } else if (hasFieldErrors(contactErrors)) {
        setStep(3);
      }
      setSubmitError("Please fix the highlighted fields before confirming.");
      return;
    }
    if (formData.couponCode && bookingQuote.dimensionsSkipped) {
      setSubmitError("Rug width and length are required to apply a coupon");
      setStep(4);
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    const contact: Customer = {
      id: formData.customer?.id || user?.id || "",
      name: formData.customer?.name || "",
      phone: formData.customer?.phone || "",
      email: sessionEmail || formData.customer?.email || "",
    };

    const branchForRef =
      formData.handoverIn === "dropoff" || formData.handoverOut === "collect"
        ? branchByKey(formData.branchKey)
        : null;
    const bookingId = generateBookingReference(
      formData.city || branchForRef?.serviceCity
    );
    const booking = buildSubmittedBooking(
      {
        ...formData,
        customer: contact,
      },
      bookingId,
      wizardRugs
    );

    const created = await addBooking(booking);
    if (!created) {
      setSubmitError(
        useBookingStore.getState().error ||
          "Could not save your booking. Please try again."
      );
      setIsSubmitting(false);
      return;
    }

    setIsSubmitting(false);

    if (isLoggedInCustomer) {
      router.push(`/booking/${created.id}`);
      return;
    }

    setSubmittedBookingId(created.id);
  };

  if (submittedBookingId) {
    return (
      <BookingSuccessPanel
        bookingId={submittedBookingId}
        email={formData.customer?.email || ""}
        name={formData.customer?.name || ""}
        phone={formData.customer?.phone || ""}
      />
    );
  }

  const addOnCount = wizardRugs.reduce(
    (count, rug) =>
      count +
      (rug.addOns.odourRemoval ? 1 : 0) +
      (rug.addOns.stainProtection ? 1 : 0),
    0
  );
  const rugSummaryLabel =
    wizardRugs.length > 1
      ? `${wizardRugs.length} rugs`
      : getRugTypeLabel(wizardRugs[0]?.type);

  const hasCoupon = Boolean(formData.couponCode?.trim());
  const collectionFee = quoteCollectionFee({
    handoverIn: formData.handoverIn,
    handoverOut: formData.handoverOut,
    branchKey: formData.branchKey,
    suburb: formData.suburb,
    city: formData.city,
    coordinates: formData.coordinates,
  });
  const cleaningMin =
    hasCoupon && typeof formData.estimatedPriceMin === "number"
      ? formData.estimatedPriceMin
      : estimate.totalMin;
  const cleaningMax =
    hasCoupon && typeof formData.estimatedPriceMax === "number"
      ? formData.estimatedPriceMax
      : estimate.totalMax;
  const quotedMin = cleaningMin + collectionFee.feeRand;
  const quotedMax = cleaningMax + collectionFee.feeRand;
  const priceKnown = !estimate.dimensionsSkipped && estimate.totalMin > 0;
  const formatRand = (rands: number) => `R${Math.round(rands)}`;
  const formatCents = (cents: number) => `R${Math.round(cents / 100)}`;

  const estimateWithFeeMin = estimate.totalMin + collectionFee.feeRand;
  const estimateWithFeeMax = estimate.totalMax + collectionFee.feeRand;
  const estimatePrimary = priceKnown ? formatRand(estimateWithFeeMin) : "TBC";
  const estimateHint = !priceKnown
    ? "Measured on pickup"
    : estimateWithFeeMax > estimateWithFeeMin
      ? `up to ${formatRand(estimateWithFeeMax)}`
      : undefined;

  const discountCents =
    hasCoupon &&
    typeof formData.promotion?.discountCents === "number" &&
    formData.promotion.discountCents > 0
      ? formData.promotion.discountCents
      : hasCoupon && priceKnown
        ? Math.max(
            0,
            estimateQuoteMidpointCents(estimate.totalMin, estimate.totalMax) -
              estimateQuoteMidpointCents(cleaningMin, cleaningMax)
          )
        : 0;
  const amountDueCents =
    (hasCoupon &&
    typeof formData.promotion?.amountDueCents === "number" &&
    formData.promotion.amountDueCents >= 0
      ? formData.promotion.amountDueCents
      : estimateQuoteMidpointCents(cleaningMin, cleaningMax)) +
    collectionFee.feeRand * 100;

  const activeRug = wizardRugs[activeRugIndex];
  const activeRugName = activeRug?.type
    ? `Rug ${activeRugIndex + 1}, ${getRugTypeLabel(activeRug.type)}`
    : `Rug ${activeRugIndex + 1}`;

  const isLastStep = step === totalSteps;
  const photosBlocking = step === 2 && (photoGate.busy || photoGate.failed);
  const continueDisabled =
    photosBlocking || (isLastStep && (!termsAccepted || isSubmitting));

  return (
    <BookingWizardShell
      step={step}
      totalSteps={totalSteps}
      title={CLIENT_STEP_TITLES[step - 1]}
      summary={{
        rugLabel: rugSummaryLabel,
        cityLabel: formData.city?.trim() || "—",
        addOnsLabel: addOnCount ? `${addOnCount} selected` : "none",
        estimatePrimary,
        estimateHint,
        ...(hasCoupon && priceKnown
          ? {
              couponCode: formData.couponCode!.trim(),
              discountLabel: `−${formatCents(discountCents)}`,
              totalPrimary: formatCents(amountDueCents),
              totalHint:
                quotedMax > quotedMin
                  ? `${formatRand(quotedMin)} – ${formatRand(quotedMax)}`
                  : undefined,
            }
          : step === 5 && priceKnown
            ? { totalPrimary: formatCents(amountDueCents) }
            : {}),
      }}
      showBack={step > 1}
      onBack={prevStep}
      onContinue={isLastStep ? confirmBooking : nextStep}
      continueLabel={
        locatingAddress ? (
          "Finding address…"
        ) : isLastStep ? (
          isSubmitting ? (
            "Confirming..."
          ) : (
            <>
              <span className="sm:hidden">Confirm →</span>
              <span className="hidden sm:inline">Confirm booking →</span>
            </>
          )
        ) : (
          "Continue →"
        )
      }
      continueDisabled={continueDisabled || locatingAddress}
      backDisabled={locatingAddress}
      continueHint={
        step === 2 && photoGate.busy
          ? "Uploading photos."
          : step === 2 && photoGate.failed
            ? "Retry or remove photos that failed to upload."
            : isLastStep && !termsAccepted
              ? "Accept the terms below to confirm your booking."
              : isSubmitting
                ? "Saving your booking."
                : undefined
      }
    >
      {(step === 1 || step === 2 || step === 4) && (
        <RugSwitcher
          rugs={wizardRugs}
          activeIndex={activeRugIndex}
          rugName={activeRugName}
          onSelect={showRug}
          onRemove={removeRug}
          disabled={photoGate.busy || photoGate.failed}
        />
      )}
      {step === 1 && (
        <>
          <Step1Details
            data={formData}
            update={updateFormData}
            showTypeError={showTypeError}
            onTypeSelected={() => setShowTypeError(false)}
            errors={step1Errors}
            onClearError={clearStep1Error}
            sizeSkipped={sizeSkipped}
            onSizeSkippedChange={(skipped) => {
              setSizeSkipped(skipped);
              const id = wizardRugs[activeRugIndex]?.id;
              if (!id) return;
              setSkippedSizeIds((prev) => ({ ...prev, [id]: skipped }));
            }}
          />
          <RugListActions
            rugCount={wizardRugs.length}
            disabled={photoGate.busy || photoGate.failed}
            onAdd={addRug}
          />
        </>
      )}
      {step === 2 && (
        <Step2Photos
          key={wizardRugs[activeRugIndex]?.id}
          rugId={wizardRugs[activeRugIndex]?.id}
          data={formData}
          update={updateFormData}
          onUploadGateChange={onPhotoGate}
        />
      )}
      {step === 3 && (
        <Step3Location
          ref={step3Ref}
          data={formData}
          update={updateFormData}
          emailReadOnly={isLoggedInCustomer}
          errors={step3Errors}
          onClearError={clearStep3Error}
          locating={locatingAddress}
        />
      )}
      {step === 4 && (
        <Step4Price
          data={formData}
          update={updateFormData}
          bookingQuote={bookingQuote}
        />
      )}
      {step === 5 && (
        <Step5Review
          data={formData}
          rugs={wizardRugs}
          rugLines={bookingQuote.lines}
          termsAccepted={termsAccepted}
          onTermsAcceptedChange={setTermsAccepted}
        />
      )}
      {submitError && (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {submitError}
        </p>
      )}
    </BookingWizardShell>
  );
}
