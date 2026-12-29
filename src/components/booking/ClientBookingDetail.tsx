"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Check,
  CircleAlert,
  Coins,
  ImageIcon,
  Layers,
  MapPin,
  MessageCircle,
  NotebookPen,
  Palette,
  Phone,
  Ruler,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BOOKING_STATUS_STEPS } from "@/components/booking/BookingStatusTimeline";
import { SaveBookingAccountCard } from "@/components/booking/SaveBookingAccountCard";
import { RugPhotoGallery } from "@/components/booking/RugPhotoGallery";
import { bookingStatusVariant } from "@/components/admin/bookingBadges";
import { bookingRugs } from "@/lib/bookingRugs";
import { storedCollectionFeeRand } from "@/lib/collectionFee";
import { isDriverCollection, isDriverDelivery } from "@/lib/handover";
import {
  bookingAddOnLabels,
  isDisplayablePhotoUrl,
  OPS_ADD_ON_COPY,
} from "@/lib/techUi";
import { formatClientDeliveryLine } from "@/lib/deliverySchedule";
import { APP_TIMEZONE, formatBookingCollection } from "@/lib/localCalendarDate";
import {
  amountDueCentsForBooking,
  balanceAmountCents,
  depositAmountCents,
  refundOverageCents,
  DEPOSIT_FRACTION,
} from "@/lib/payments/deposit";
import { clientOwnsBooking } from "@/lib/payments/checkoutAccess";
import { telHref, whatsappHref } from "@/lib/phone";
import { PayButton } from "@/components/payments/PayButton";
import type { AuthUser } from "@/lib/authClient";
import type { Booking, BookingRug, BookingStatus } from "@/types/booking";
import { formatServiceAreaLabel } from "@/types/user";
import { formatQuoteRange, formatRandCents } from "@/lib/priceFormat";
import { initialBookingTab } from "@/lib/bookingPageTab";
import { cn } from "@/lib/utils";

type TabId = "tracking" | "items" | "invoice";

const TABS: { id: TabId; label: string }[] = [
  { id: "tracking", label: "Tracking" },
  { id: "items", label: "Items" },
  { id: "invoice", label: "Invoice" },
];

function formatRand(cents: number) {
  return formatRandCents(cents);
}

function formatEstimate(min: number, max: number) {
  return formatQuoteRange(min, max);
}

/** Fee line for the client invoice. Hidden when this booking has no driver fee. */
function invoiceFeeLine(
  booking: Booking
): { label: string; value: string } | null {
  const feeRand = storedCollectionFeeRand(booking.collectionFeeRand);
  if (feeRand <= 0) return null;
  const collect = isDriverCollection(booking);
  const deliver = isDriverDelivery(booking);
  const label =
    collect && deliver
      ? "Collection and delivery fee"
      : collect
        ? "Collection fee"
        : "Delivery fee";
  return { label, value: formatQuoteRange(feeRand, feeRand) };
}

function linePriceLabel(rug: BookingRug) {
  const quote = rug.measuredQuote;
  if (quote) return formatEstimate(quote.estimatedPriceMin, quote.estimatedPriceMax);
  return formatEstimate(rug.estimatedPriceMin, rug.estimatedPriceMax);
}

function paymentStatusPresentation(status: string): {
  variant: "status-overdue" | "status-new" | "status-cleaning" | "outline";
} {
  if (status === "UNPAID") return { variant: "status-overdue" };
  if (status === "DEPOSIT") return { variant: "status-new" };
  if (status === "PAID") return { variant: "status-cleaning" };
  return { variant: "outline" };
}

function slotLabel(slot: Booking["collectionSlot"]) {
  return slot === "MORNING" ? "08:00 – 12:00" : "12:00 – 16:00";
}

function formatDimensions(widthM: number | null, lengthM: number | null) {
  if (
    typeof widthM === "number" &&
    typeof lengthM === "number" &&
    widthM > 0 &&
    lengthM > 0
  ) {
    return `${widthM}m × ${lengthM}m`;
  }
  return "To be measured on collection";
}

function placedLabel(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: APP_TIMEZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  })
    .format(date)
    .toUpperCase();
}

function displayablePhotos(...groups: Array<string[] | undefined>) {
  return groups
    .flatMap((group) => group ?? [])
    .filter((src) => typeof src === "string" && isDisplayablePhotoUrl(src));
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || "—";
}

function stepTone(index: number, currentIndex: number): "done" | "now" | "next" {
  if (index < currentIndex) return "done";
  if (index === currentIndex) return "now";
  return "next";
}

export function ClientBookingDetail({
  booking,
  signedInClient,
  user,
  error,
  onRefresh,
}: {
  booking: Booking;
  signedInClient: boolean;
  user: AuthUser | null;
  error: string | null;
  onRefresh: () => void;
}) {
  const searchParams = useSearchParams();
  const checkout = searchParams.get("checkout");
  const [tab, setTab] = useState<TabId>(
    initialBookingTab(checkout, searchParams.get("tab"))
  );
  const statusMeta = BOOKING_STATUS_STEPS.find((step) => step.id === booking.status);
  const statusLabel =
    booking.status === "CANCELLED" ? "Cancelled" : (statusMeta?.label ?? booking.status);
  const cancelled = booking.status === "CANCELLED";
  const currentIndex = BOOKING_STATUS_STEPS.findIndex(
    (step) => step.id === (booking.status as BookingStatus)
  );
  const rugLines = bookingRugs(booking);
  const dims = formatDimensions(booking.rug.widthM, booking.rug.lengthM);
  const multiRug = rugLines.length > 1;
  const title = multiRug
    ? `${rugLines.length} rugs`
    : dims.startsWith("To be")
      ? booking.rug.type
      : `${booking.rug.type} · ${dims}`;
  const rugTypeNames = multiRug
    ? rugLines.map((line) => line.type?.trim() || "Rug").join(", ")
    : "";
  const placed = placedLabel(booking.createdAt);
  const addOns = bookingAddOnLabels(booking.addOns, OPS_ADD_ON_COPY);
  const estimate = formatEstimate(booking.estimatedPriceMin, booking.estimatedPriceMax);
  const measured = booking.measuredQuote;
  const finalPrice = measured
    ? formatEstimate(measured.estimatedPriceMin, measured.estimatedPriceMax)
    : null;
  const headline = finalPrice ?? estimate;
  const amountDueCents = amountDueCentsForBooking(booking);
  const depositCents = depositAmountCents(amountDueCents);
  const outstandingCents = balanceAmountCents(booking);
  const refundDueCents = refundOverageCents(booking);
  const afterDepositCents = Math.max(0, amountDueCents - depositCents);
  const depositPercent = Math.round(DEPOSIT_FRACTION * 100);
  const payment = paymentStatusPresentation(booking.paymentStatus);
  const paymentLabel =
    booking.paymentStatus === "PAID"
      ? "Paid in full"
      : booking.paymentStatus === "DEPOSIT"
        ? "Deposit received"
        : "Unpaid";
  const technician = booking.technician;
  const technicianName = technician?.name?.trim() || "";
  const technicianPhone = technician?.phone?.trim() || "";
  const collectedIndex = BOOKING_STATUS_STEPS.findIndex((step) => step.id === "COLLECTED");
  const alreadyCollected = currentIndex >= collectedIndex && collectedIndex >= 0;
  const canPay =
    !cancelled &&
    clientOwnsBooking(user, booking) &&
    (booking.paymentStatus === "UNPAID" || booking.paymentStatus === "DEPOSIT");
  const payKind = booking.paymentStatus === "DEPOSIT" ? "BALANCE" : "DEPOSIT";
  const payCents = payKind === "BALANCE" ? outstandingCents : depositCents;
  const couponCode = booking.promotion?.code || booking.couponCode;
  const discountCents = booking.promotion?.discountCents;
  const collectionMeta = `${formatBookingCollection(booking.collectionDate, "d MMM yyyy")} · ${slotLabel(booking.collectionSlot)} · ${booking.suburb}`;
  const deliveryLine = formatClientDeliveryLine(booking);
  const invoiceAddOnRows = multiRug
    ? rugLines.flatMap((rug, index) =>
        bookingAddOnLabels(rug.addOns, OPS_ADD_ON_COPY).map((label) => ({
          key: `${rug.id}-${label}`,
          label: `Rug ${index + 1} · ${label}`,
        }))
      )
    : addOns.map((label) => ({ key: label, label }));
  const feeLine = invoiceFeeLine(booking);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 sm:py-10 pb-16">
      <div className="mb-3.5">
        <Link
          href={signedInClient ? "/portal" : "/"}
          className="inline-flex min-h-11 items-center text-[13px] font-bold text-[#0a7a63] no-underline hover:underline"
        >
          {signedInClient ? "← My Bookings" : "← Home"}
        </Link>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4 sm:gap-5">
        <div className="min-w-0">
          <p className="text-[10.5px] font-extrabold tracking-[0.14em] text-[#9aa0a6]">
            BOOKING {booking.id}
            {placed ? ` · PLACED ${placed}` : ""}
          </p>
          <h1 className="mt-2 break-words text-[26px] font-extrabold tracking-[-0.02em] text-[#000b49] sm:text-[30px]">
            {title}
          </h1>
          {rugTypeNames ? (
            <p className="mt-1 break-words text-[14.5px] leading-snug text-[#6b7280]">
              {rugTypeNames}
            </p>
          ) : null}
          <p className="mt-2 flex items-start gap-2 break-words text-[14.5px] text-[#6b7280]">
            <MapPin className="mt-0.5 size-4 shrink-0 text-[#0a7a63]" aria-hidden />
            <span>
              {[
                booking.addressLine1,
                booking.suburb,
                booking.city ? formatServiceAreaLabel(booking.city) : "",
                booking.postalCode,
              ]
                .map((part) => part?.trim() ?? "")
                .filter(Boolean)
                .join(", ")}
            </span>
          </p>
        </div>
        <Badge
          variant={bookingStatusVariant(booking.status)}
          className="shrink-0 px-[15px] py-[7px] text-[12px] font-extrabold"
        >
          {statusLabel}
        </Badge>
      </div>

      {error ? (
        <p
          className="mt-3 rounded-[12px] border border-[#f3c7c7] bg-[#fdecec] px-3 py-2 text-sm text-[#b33232]"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div id="save-booking-account" className="mt-5">
        <SaveBookingAccountCard
          bookingId={booking.id}
          email={booking.customer.email}
          name={booking.customer.name}
          phone={booking.customer.phone}
          userId={booking.userId}
          user={user}
          onClaimed={onRefresh}
        />
      </div>

      <div
        className="mt-6 flex overflow-x-auto rounded-[12px] border border-[#e3e7ed] bg-white px-1.5"
        role="tablist"
        aria-label="Booking detail"
      >
        {TABS.map((item) => {
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`booking-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={`booking-panel-${item.id}`}
              onClick={() => setTab(item.id)}
              className={cn(
                "min-h-11 shrink-0 whitespace-nowrap px-5 py-[15px] text-[13.5px] font-bold transition-colors",
                selected
                  ? "text-[#000b49] shadow-[inset_0_-3px_0_#6cf3d5]"
                  : "text-[#9aa0a6] hover:text-[#000b49]"
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "tracking" ? (
        <div
          id="booking-panel-tracking"
          role="tabpanel"
          aria-labelledby="booking-tab-tracking"
          className="mt-5 flex flex-col items-stretch gap-5 lg:flex-row"
        >
          <div className="min-w-0 flex-1 rounded-[14px] border border-[#e3e7ed] bg-white px-5 py-6 sm:px-7 sm:py-[26px]">
            {cancelled ? (
              <p className="text-[15px] font-bold text-[#b33232]">This booking was cancelled.</p>
            ) : (
              <ol aria-label="Booking progress">
                {BOOKING_STATUS_STEPS.map((step, index) => {
                  const tone = stepTone(index, currentIndex < 0 ? 0 : currentIndex);
                  const last = index === BOOKING_STATUS_STEPS.length - 1;
                  const deliveryLine = formatClientDeliveryLine(booking);
                  const meta =
                    step.id === "SCHEDULED"
                      ? `${formatBookingCollection(booking.collectionDate, "d MMM yyyy")} · ${slotLabel(booking.collectionSlot)}`
                      : step.id === "READY" && deliveryLine
                        ? deliveryLine
                        : step.id === "COLLECTED" && alreadyCollected && technicianName
                          ? `${step.description} · ${technicianName}`
                          : step.description;
                  return (
                    <li key={step.id} className="flex gap-4">
                      <div className="flex flex-none flex-col items-center">
                        <span
                          className={cn(
                            "flex size-[26px] items-center justify-center rounded-full text-[12px] font-extrabold",
                            tone === "done" && "bg-[#0a7a63] text-white",
                            tone === "now" &&
                              "bg-[#6cf3d5] text-[#000b49] shadow-[0_0_0_4px_rgba(108,243,213,0.28)]",
                            tone === "next" && "bg-[#f0f2f6] text-[#b3b9c2]"
                          )}
                          aria-hidden
                        >
                          {tone === "done" ? (
                            <Check className="size-3.5" strokeWidth={3} />
                          ) : tone === "now" ? (
                            "●"
                          ) : null}
                        </span>
                        {!last ? (
                          <span
                            className={cn(
                              "min-h-[34px] w-0.5 flex-1",
                              tone === "done" ? "bg-[#0a7a63]" : "bg-[#e3e7ed]"
                            )}
                          />
                        ) : null}
                      </div>
                      <div className={cn("min-w-0 flex-1", !last && "pb-[22px]")}>
                        <p
                          className={cn(
                            "text-[15px] font-bold",
                            tone === "next" ? "text-[#9aa0a6]" : "text-[#000b49]"
                          )}
                        >
                          {step.label}
                          {tone === "now" ? <span className="sr-only"> (current)</span> : null}
                        </p>
                        <p className="mt-[5px] text-[13px] text-[#9aa0a6]">{meta}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          <aside className="w-full rounded-[14px] border border-[#e3e7ed] bg-white p-[22px] lg:w-[288px] lg:flex-none">
            <p className="mb-4 text-[10.5px] font-extrabold tracking-[0.14em] text-[#9aa0a6]">
              YOUR TECHNICIAN
            </p>
            <div className="flex items-center gap-[13px]">
              <span
                className="flex size-[46px] flex-none items-center justify-center rounded-full bg-[#000b49] text-[16px] font-extrabold text-[#6cf3d5]"
                aria-hidden
              >
                {technicianName ? initials(technicianName) : "—"}
              </span>
              <div className="min-w-0">
                <p className="break-words text-[15px] font-bold text-[#000b49]">
                  {technicianName ||
                    (booking.assignedDriverId ? "Technician assigned" : "Not assigned yet")}
                </p>
                <p className="mt-[3px] text-[12.5px] text-[#9aa0a6]">
                  {booking.assignedDriverId
                    ? `${formatServiceAreaLabel(booking.city)} collections`
                    : "We'll confirm before collection"}
                </p>
              </div>
            </div>
            {booking.assignedDriverId ? (
              <TechnicianContact
                name={technicianName || "your technician"}
                phone={technicianPhone}
                bookingId={booking.id}
                phoneReady={alreadyCollected || clientOwnsBooking(user, booking)}
              />
            ) : null}
            <p className="mt-[18px] text-[12px] leading-relaxed text-[#9aa0a6]">
              Need to change your delivery window? Message us before 16:00 the day before.
            </p>
          </aside>
        </div>
      ) : null}

      {tab === "items" ? (
        <div
          id="booking-panel-items"
          role="tabpanel"
          aria-labelledby="booking-tab-items"
          className="mt-5"
        >
          <div className="flex flex-col gap-3">
            <div className="rounded-[12px] border border-[#e3e7ed] bg-white px-4 py-3.5 sm:px-5">
              <p className="text-[12.5px] leading-relaxed text-[#6b7280]">
                {collectionMeta}
              </p>
              {deliveryLine ? (
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#2c4fa6]">
                  {deliveryLine}
                </p>
              ) : null}
            </div>

            {rugLines.map((rug, index) => {
              const conditionPhotos = displayablePhotos(rug.photos);
              const labelPhotos = displayablePhotos(rug.labelPhotos);
              const collectionPhotos = displayablePhotos(rug.collectionPhotos);
              const allPhotos = [
                ...conditionPhotos,
                ...labelPhotos,
                ...collectionPhotos,
              ];
              const coverPhoto = allPhotos[0];
              const lineDims = formatDimensions(rug.widthM, rug.lengthM);
              const overlayName = multiRug
                ? `Rug ${index + 1} · ${rug.type || "Rug"}`
                : rug.type || "Rug";
              const lineAddOns = bookingAddOnLabels(rug.addOns, OPS_ADD_ON_COPY);
              const colour = rug.color?.trim() || "";
              const notes = rug.specialNotes?.trim() || "";
              const priceLabel = multiRug ? linePriceLabel(rug) : finalPrice ?? estimate;
              const galleryTitle = multiRug
                ? `Rug ${index + 1}`
                : rug.type || "Rug";
              const hasPhotos = allPhotos.length > 0;
              const priceCaption =
                !multiRug && finalPrice
                  ? "Final price"
                  : multiRug && rug.measuredQuote
                    ? "Measured price"
                    : "Estimate";

              const nameChipClass =
                "rounded-md bg-black/75 px-2.5 py-1.5 text-[15px] font-extrabold leading-none text-white shadow-[0_1px_3px_rgba(0,0,0,0.45)] ring-1 ring-white/40 backdrop-blur-[2px] md:px-2 md:py-1 md:text-[11px]";
              const measureChipClass =
                "rounded-md bg-black/75 px-2 py-1 text-[12px] font-extrabold leading-none text-white shadow-[0_1px_3px_rgba(0,0,0,0.45)] ring-1 ring-white/40 backdrop-blur-[2px] md:text-[10.5px]";

              return (
                <article
                  key={rug.id}
                  className="overflow-hidden rounded-[14px] border border-[#e3e7ed] bg-white shadow-[0_1px_2px_rgba(0,11,73,0.04)]"
                >
                  {/* Mobile: cover → details. Desktop: cover ~30% left + details right */}
                  <div className="flex flex-col md:grid md:grid-cols-[minmax(180px,30%)_minmax(0,1fr)] md:items-stretch">
                    <div className="relative aspect-[16/10] w-full bg-[#eef1f5] md:aspect-auto md:min-h-[200px]">
                      {coverPhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={coverPhoto}
                          alt=""
                          className="absolute inset-0 size-full object-cover"
                        />
                      ) : (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[linear-gradient(160deg,#f4f6f8_0%,#e8ecf2_100%)]">
                          <span className="flex size-10 items-center justify-center rounded-full bg-white/80 text-[#9aa0a6] shadow-sm">
                            <ImageIcon className="size-4" strokeWidth={1.75} aria-hidden />
                          </span>
                          <span className="text-[10.5px] font-bold tracking-[0.08em] text-[#9aa0a6]">
                            NO PHOTO YET
                          </span>
                        </div>
                      )}

                    <span
                      className={cn(
                        "absolute left-2.5 top-2.5 max-w-[58%] truncate",
                        nameChipClass
                      )}
                    >
                      {overlayName}
                    </span>
                    <span
                      className={cn(
                        "absolute right-2.5 top-2.5 max-w-[40%] truncate",
                        measureChipClass
                      )}
                    >
                      {lineDims}
                    </span>

                    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/80 via-black/55 to-transparent px-3 pb-2.5 pt-8">
                        <div className="min-w-0">
                          <p className="text-[11px] font-extrabold tracking-[0.06em] text-white/85 md:text-[10px]">
                            {priceCaption}
                          </p>
                          {!multiRug && finalPrice ? (
                            <p className="mt-0.5 truncate text-[10px] font-semibold text-white/70">
                              Original estimate {estimate}
                            </p>
                          ) : null}
                        </div>
                        <p className="shrink-0 text-right text-[13px] font-extrabold tabular-nums text-white drop-shadow-sm md:text-[12px]">
                          {priceLabel}
                        </p>
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-col justify-center space-y-3 px-4 py-4 sm:px-5 sm:py-[18px]">
                      {lineAddOns.length > 0 ? (
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#eafaf5] text-[#0a7a63]">
                            <Sparkles className="size-3.5" aria-hidden />
                          </span>
                          <p className="min-w-0 pt-1 text-[12.5px] leading-relaxed text-[#0a7a63]">
                            {lineAddOns.join(" · ")}
                          </p>
                        </div>
                      ) : null}

                      {colour || notes ? (
                        <div
                          className={cn(
                            "space-y-2.5",
                            lineAddOns.length > 0 && "border-t border-[#f0f2f6] pt-3"
                          )}
                        >
                          {colour ? (
                            <div className="flex items-start gap-2.5">
                              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#f0f2f6] text-[#000b49]">
                                <Palette className="size-3.5" aria-hidden />
                              </span>
                              <div className="min-w-0 pt-1">
                                <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
                                  COLOUR
                                </p>
                                <p className="mt-0.5 break-words text-[13px] leading-snug text-[#32373c]">
                                  {colour}
                                </p>
                              </div>
                            </div>
                          ) : null}
                          {notes ? (
                            <div className="flex items-start gap-2.5">
                              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#f0f2f6] text-[#000b49]">
                                <NotebookPen className="size-3.5" aria-hidden />
                              </span>
                              <div className="min-w-0 pt-1">
                                <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
                                  NOTES
                                </p>
                                <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[#32373c]">
                                  {notes}
                                </p>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {!lineAddOns.length && !colour && !notes ? (
                        <div className="space-y-2.5">
                          <div className="flex items-start gap-2.5">
                            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#f0f2f6] text-[#000b49]">
                              <Layers className="size-3.5" aria-hidden />
                            </span>
                            <div className="min-w-0 pt-1">
                              <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
                                RUG TYPE
                              </p>
                              <p className="mt-0.5 break-words text-[13px] leading-snug text-[#32373c]">
                                {rug.type || "Rug"}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2.5">
                            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#f0f2f6] text-[#000b49]">
                              <Ruler className="size-3.5" aria-hidden />
                            </span>
                            <div className="min-w-0 pt-1">
                              <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
                                MEASUREMENT
                              </p>
                              <p className="mt-0.5 break-words text-[13px] leading-snug text-[#32373c]">
                                {lineDims}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-start gap-2.5">
                            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#f0f2f6] text-[#000b49]">
                              <Coins className="size-3.5" aria-hidden />
                            </span>
                            <div className="min-w-0 pt-1">
                              <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
                                {priceCaption.toUpperCase()}
                              </p>
                              <p className="mt-0.5 break-words text-[13px] font-extrabold tabular-nums leading-snug text-[#000b49]">
                                {priceLabel}
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {/* Condition / label / collection galleries under the cover + details row */}
                  {hasPhotos ? (
                    <div className="space-y-3 border-t border-[#f0f2f6] px-4 py-4 sm:px-5">
                      {conditionPhotos.length > 0 ? (
                        <RugPhotoGallery
                          title={`${galleryTitle} photos`}
                          label="Condition photos"
                          photos={conditionPhotos}
                          compact
                        />
                      ) : null}
                      {labelPhotos.length > 0 ? (
                        <RugPhotoGallery
                          title={`${galleryTitle} label`}
                          label="Label photos"
                          photos={labelPhotos}
                          compact
                        />
                      ) : null}
                      {collectionPhotos.length > 0 ? (
                        <RugPhotoGallery
                          title={`${galleryTitle} collection`}
                          label="Collection photos"
                          photos={collectionPhotos}
                          compact
                        />
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}

            {multiRug ? (
              <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[#e3e7ed] bg-white px-4 py-3.5 sm:px-5">
                <p className="text-[12px] font-extrabold tracking-[0.04em] text-[#9aa0a6]">
                  {finalPrice ? "Final booking total" : "Booking total"}
                </p>
                <p className="text-[16px] font-extrabold tabular-nums text-[#000b49]">
                  {finalPrice ?? estimate}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === "invoice" ? (
        <div
          id="booking-panel-invoice"
          role="tabpanel"
          aria-labelledby="booking-tab-invoice"
        >
          {booking.refundRequired ? (
            <div
              className="mt-5 rounded-[14px] border border-[#f6c9c9] bg-[#fdecec] px-4 py-4"
              role="status"
            >
              <p className="text-[15px] font-extrabold text-[#b33232]">Refund due</p>
              <p className="mt-1 text-[13px] leading-relaxed text-[#7a2424]">
                The final price is {formatRand(amountDueCents)}. We&apos;ll refund{" "}
                {formatRand(refundDueCents)}, which is still held above that price.
              </p>
            </div>
          ) : null}
          <div className="mt-5 grid grid-cols-1 items-start gap-5 md:grid-cols-2">
          <div className="min-w-0 overflow-hidden rounded-[14px] border border-[#e3e7ed] bg-white">
            {rugLines.length > 1
              ? rugLines.map((rug, index) => (
                  <InvoiceRow
                    key={rug.id}
                    label={`Rug ${index + 1} · ${rug.type || "Rug"} · ${formatDimensions(rug.widthM, rug.lengthM)}`}
                    value={linePriceLabel(rug)}
                  />
                ))
              : null}
            {rugLines.length > 1 ? (
              <InvoiceRow label="Booking total" value={headline} />
            ) : (
              <InvoiceRow label={`${booking.rug.type} · ${dims}`} value={headline} />
            )}
            {finalPrice ? (
              <InvoiceRow label="Original estimate" value={estimate} />
            ) : null}
            {invoiceAddOnRows.map((row) => (
              <InvoiceRow key={row.key} label={row.label} value="Included" tone="teal" />
            ))}
            {feeLine ? (
              <InvoiceRow label={feeLine.label} value={feeLine.value} />
            ) : null}
            {couponCode ? (
              <InvoiceRow
                label={`Coupon ${couponCode}`}
                value={
                  typeof discountCents === "number" && discountCents > 0
                    ? `−${formatRand(discountCents)}`
                    : "Applied"
                }
                tone="teal"
              />
            ) : null}
            <div className="flex items-center justify-between gap-5 border-b border-[#f0f2f6] px-4 py-[15px] sm:px-6">
              <span className="text-[14px] text-[#6b7280]">Payment status</span>
              <Badge variant={payment.variant} className="shrink-0">
                {booking.paymentStatus === "UNPAID" ? (
                  <CircleAlert aria-hidden />
                ) : booking.paymentStatus === "PAID" ? (
                  <ShieldCheck aria-hidden />
                ) : (
                  <Coins aria-hidden />
                )}
                {paymentLabel}
              </Badge>
            </div>
            {booking.paymentStatus !== "PAID" && outstandingCents >= 1 ? (
              <InvoiceRow label="Amount still owed" value={formatRand(outstandingCents)} />
            ) : null}
            {booking.paymentStatus === "UNPAID" && depositCents >= 1 ? (
              <InvoiceRow
                label={`Deposit · ${depositPercent}%`}
                value={formatRand(depositCents)}
              />
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#f7f9fb] px-4 py-5 sm:px-6">
              <div className="min-w-0">
                <p className="text-[13px] font-extrabold tracking-[0.04em] text-[#9aa0a6]">
                  {finalPrice ? "Final price after measurement" : "ESTIMATED TOTAL"}
                </p>
                <p className="mt-1 break-words text-[24px] font-extrabold text-[#000b49]">
                  {headline}
                </p>
                {finalPrice ? (
                  <p className="mt-1 text-[12.5px] text-[#6b7280]">
                    Original estimate {estimate}. Calculated from the size measured at
                    collection.
                  </p>
                ) : null}
              </div>
            </div>
          </div>
          <div className="min-w-0 rounded-[14px] border border-[#e3e7ed] bg-white px-4 py-5 sm:px-5">
            <InvoicePayment
              booking={booking}
              canPay={canPay}
              signedInClient={signedInClient}
              payKind={payKind}
              payCents={payCents}
              depositPercent={depositPercent}
              outstandingCents={outstandingCents}
              afterDepositCents={afterDepositCents}
              checkout={checkout}
              onPaid={onRefresh}
            />
          </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TechnicianContact({
  name,
  phone,
  bookingId,
  phoneReady,
}: {
  name: string;
  phone: string;
  bookingId: string;
  phoneReady: boolean;
}) {
  const whatsappText = `Hi ${name}, I have a question about booking ${bookingId}.`;
  const buttonClass =
    "flex min-h-11 flex-1 flex-col items-center justify-center gap-[7px] rounded-[10px] py-[13px] text-white no-underline";

  if (!phoneReady) {
    return (
      <p className="mt-5 text-[12.5px] leading-relaxed text-[#6b7280]">
        Call and WhatsApp are available after this rug is collected.
      </p>
    );
  }

  if (!phone) {
    return (
      <div className="mt-5">
        <div className="flex gap-2">
          <button
            type="button"
            disabled
            title="No number on profile"
            aria-label="Call: No number on profile"
            className={`${buttonClass} cursor-not-allowed bg-[#000b49]/40`}
          >
            <Phone className="size-[19px]" aria-hidden />
            <span className="text-[11.5px] font-bold">Call</span>
          </button>
          <button
            type="button"
            disabled
            title="No number on profile"
            aria-label="WhatsApp: No number on profile"
            className={`${buttonClass} cursor-not-allowed bg-[#0a7a63]/40`}
          >
            <MessageCircle className="size-[19px]" aria-hidden />
            <span className="text-[11.5px] font-bold">WhatsApp</span>
          </button>
        </div>
        <p className="mt-2 text-[12px] text-[#9aa0a6]">No number on profile</p>
      </div>
    );
  }

  return (
    <div className="mt-5 flex gap-2">
      <a
        href={telHref(phone)}
        className={`${buttonClass} bg-[#000b49] hover:bg-[#0a1a6b]`}
        aria-label={`Call ${name}`}
      >
        <Phone className="size-[19px]" aria-hidden />
        <span className="text-[11.5px] font-bold">Call</span>
      </a>
      <a
        href={whatsappHref(phone, whatsappText)}
        className={`${buttonClass} bg-[#0a7a63] hover:bg-[#086b56]`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`WhatsApp ${name}`}
      >
        <MessageCircle className="size-[19px]" aria-hidden />
        <span className="text-[11.5px] font-bold">WhatsApp</span>
      </a>
    </div>
  );
}

function InvoicePayment({
  booking,
  canPay,
  signedInClient,
  payKind,
  payCents,
  depositPercent,
  outstandingCents,
  afterDepositCents,
  checkout,
  onPaid,
}: {
  booking: Booking;
  canPay: boolean;
  signedInClient: boolean;
  payKind: "DEPOSIT" | "BALANCE";
  payCents: number;
  depositPercent: number;
  outstandingCents: number;
  afterDepositCents: number;
  checkout: string | null;
  onPaid: () => void;
}) {
  const loginHref = `/login?${new URLSearchParams({
    email: booking.customer.email.trim().toLowerCase(),
    next: `/booking/${booking.id}`,
  }).toString()}`;

  if (booking.status === "CANCELLED") {
    return (
      <p className="text-[13px] leading-relaxed text-[#6b7280]">
        This booking was cancelled, so there is nothing to pay.
      </p>
    );
  }

  if (booking.paymentStatus === "PAID") {
    if (booking.refundRequired) {
      return (
        <div
          className="flex items-start gap-3 rounded-[12px] border border-[#f6c9c9] bg-[#fdecec] px-4 py-4"
          role="status"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#b33232] text-white">
            <CircleAlert className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-[15px] font-extrabold text-[#b33232]">Refund due</p>
            <p className="mt-1 text-[13px] leading-relaxed text-[#7a2424]">
              Nothing more is due. The final price is lower than what you&apos;ve paid,
              and the difference will be refunded.
            </p>
          </div>
        </div>
      );
    }
    return (
      <div
        className="flex items-start gap-3 rounded-[12px] border border-[#bfe9dc] bg-[#eafaf5] px-4 py-4"
        role="status"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#0a7a63] text-white">
          <ShieldCheck className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-extrabold text-[#0a7a63]">Paid in full</p>
          <p className="mt-1 text-[13px] leading-relaxed text-[#0a7a63]">
            This booking is settled. Nothing further is due before delivery.
          </p>
        </div>
      </div>
    );
  }

  if (payCents < 1) {
    return (
      <p className="text-[13px] leading-relaxed text-[#6b7280]">
        {booking.paymentStatus === "DEPOSIT"
          ? "There is no remaining balance to collect on this booking."
          : "There is nothing to collect as a deposit on this booking."}
      </p>
    );
  }

  const explanation =
    booking.paymentStatus === "DEPOSIT"
      ? `Deposit received. ${formatRand(outstandingCents)} remains before delivery.`
      : `A ${depositPercent}% deposit holds the collection slot. The remaining ${formatRand(afterDepositCents)} is due before delivery.`;

  return (
    <div className="space-y-3">
      {explanation ? (
        <p className="text-[13px] leading-relaxed text-[#6b7280]">{explanation}</p>
      ) : null}
      {checkout === "cancel" ? (
        <p className="rounded-[10px] border border-[#ffe98a] bg-[#fff7d1] px-3 py-2 text-[13px] text-[#8a6d00]" role="status">
          Payment was not completed. You can try again below.
        </p>
      ) : null}
      {checkout === "success" ? (
        <p className="rounded-[10px] border border-[#bfe9dc] bg-[#eafaf5] px-3 py-2 text-[13px] text-[#0a7a63]" role="status">
          Payment received. This booking will update as soon as the payment is confirmed.
        </p>
      ) : null}
      {canPay ? (
        <PayButton
          key={payKind}
          bookingId={booking.id}
          amountCents={payCents}
          kind={payKind}
          onPaid={onPaid}
        />
      ) : signedInClient ? (
        <p className="text-[13px] leading-relaxed text-[#6b7280]">
          This booking is not linked to this account, so you can&apos;t pay it from here.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-[13px] leading-relaxed text-[#6b7280]">
            You can keep tracking this booking as a guest. To pay by card or Instant EFT,{" "}
            <a href="#save-booking-account" className="font-bold text-[#0a7a63] hover:underline">
              create a password
            </a>{" "}
            on this page, or{" "}
            <Link href={loginHref} className="font-bold text-[#0a7a63] hover:underline">
              log in and attach it
            </Link>
            . The booking ID stays the same.
          </p>
        </div>
      )}
    </div>
  );
}

function InvoiceRow({
  label,
  value,
  tone = "navy",
}: {
  label: string;
  value: string;
  tone?: "navy" | "teal";
}) {
  return (
    <div className="flex items-center justify-between gap-5 border-b border-[#f0f2f6] px-4 py-[15px] sm:px-6">
      <span className="min-w-0 break-words text-[14px] text-[#6b7280]">{label}</span>
      <span
        className={cn(
          "shrink-0 text-right text-[14px] font-bold",
          tone === "teal" ? "text-[#0a7a63]" : "text-[#000b49]"
        )}
      >
        {value}
      </span>
    </div>
  );
}
