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
import { BookingSuccessPanel } from "@/components/booking/BookingSuccessPanel";
import {
  BookingWizardShell,
  CLIENT_STEP_TITLES,
} from "@/components/booking/BookingWizardShell";
import { generateBookingReference } from "@/lib/bookingReference";
import { estimateBookingPrice } from "@/lib/bookingEstimate";
import { quoteCollectionFee } from "@/lib/collectionFee";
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
import { Booking, Customer } from "@/types/booking";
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

function buildSubmittedBooking(
  formData: Partial<Booking>,
  bookingId: string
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
    rug: formData.rug || {
      type: "",
      widthM: null,
      lengthM: null,
      areaSqM: 0,
      photos: [],
    },
    addOns: formData.addOns || {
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
  const estimateRug = formData.rug;
  const estimateAddOns = formData.addOns;
  const estimate = useMemo(
    () => estimateBookingPrice({ rug: estimateRug, addOns: estimateAddOns }),
    [estimateRug, estimateAddOns]
  );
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

  const nextStep = async () => {
    if (locatingRef.current) return;
    if (step === 1) {
      if (!formData.rug?.type) {
        setShowTypeError(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      const dimErrors = validateStep1Dimensions(formData.rug);
      setStep1Errors(dimErrors);
      if (hasFieldErrors(dimErrors)) {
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

  const updateFormData = (data: Partial<Booking>) => {
    setFormData((prev) => ({ ...prev, ...data }));
  };

  const confirmBooking = async () => {
    if (!termsAccepted || isSubmitting) return;

    const contactErrors = validateStep3Contact({
      ...formData,
      customer: {
        name: formData.customer?.name || "",
        phone: formData.customer?.phone || "",
        email: sessionEmail || formData.customer?.email || "",
      },
    });
    const dimErrors = validateStep1Dimensions(formData.rug);
    if (hasFieldErrors(contactErrors) || hasFieldErrors(dimErrors)) {
      setStep3Errors(contactErrors);
      setStep1Errors(dimErrors);
      if (hasFieldErrors(dimErrors)) setStep(1);
      else if (hasFieldErrors(contactErrors)) setStep(3);
      setSubmitError("Please fix the highlighted fields before confirming.");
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
      bookingId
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

  const addOnCount = [
    formData.addOns?.odourRemoval,
    formData.addOns?.stainProtection,
  ].filter(Boolean).length;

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
        rugLabel: getRugTypeLabel(formData.rug?.type),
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
      {step === 1 && (
        <Step1Details
          data={formData}
          update={updateFormData}
          showTypeError={showTypeError}
          onTypeSelected={() => setShowTypeError(false)}
          errors={step1Errors}
          onClearError={clearStep1Error}
          sizeSkipped={sizeSkipped}
          onSizeSkippedChange={setSizeSkipped}
        />
      )}
      {step === 2 && (
        <Step2Photos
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
      {step === 4 && <Step4Price data={formData} update={updateFormData} />}
      {step === 5 && (
        <Step5Review
          data={formData}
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
