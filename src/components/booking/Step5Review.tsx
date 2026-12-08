import type { ReactNode } from "react";
import { Booking } from "@/types/booking";
import { getRugTypeLabel } from "@/data/rugTypes";
import type { WizardRug, WizardRugQuoteLine } from "@/lib/wizardRugs";
import { bookingAddOnLabels, TECH_ADD_ON_COPY } from "@/lib/techUi";
import { RugConditionNotices } from "@/components/booking/RugConditionNotices";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { buildReviewEstimate } from "@/lib/reviewEstimate";
import { estimateQuoteMidpointCents } from "@/lib/promotion/applyCoupon";
import { formatBookingCollection } from "@/lib/localCalendarDate";
import {
  branchForBooking,
  isOfficeCollect,
  isOfficeDropoff,
  needsCustomerAddress,
} from "@/lib/handover";
import { quoteCollectionFee } from "@/lib/collectionFee";
import { cn } from "@/lib/utils";
import { Calendar, Mail, MapPin, Phone, User, type LucideIcon } from "lucide-react";

/** Set this to the Terms of Service route when that page exists. */
const TERMS_OF_SERVICE_HREF = "";

function TermsOfServiceLink() {
  return (
    <a
      href={TERMS_OF_SERVICE_HREF || "#terms-of-service"}
      className="inline rounded-sm font-semibold text-[#0a7a63] underline decoration-[#0a7a63]/40 underline-offset-2 hover:text-navy hover:decoration-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
      onClick={(event) => {
        event.stopPropagation();
        if (!TERMS_OF_SERVICE_HREF) event.preventDefault();
      }}
    >
      Terms of Service
    </a>
  );
}

interface StepProps {
  data: Partial<Booking>;
  termsAccepted: boolean;
  onTermsAcceptedChange: (accepted: boolean) => void;
  rugLines?: WizardRugQuoteLine[];
  rugs?: WizardRug[];
}

function Card({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-[12px] border border-[#eceef1] bg-white",
        className
      )}
    >
      <h3 className="border-b border-[#eceef1] px-3.5 py-3 text-[14px] font-extrabold text-navy">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-[13px] text-[#6b7280]">{label}</dt>
      <dd
        className={cn(
          "min-w-0 text-right text-[13px] font-semibold leading-snug break-words text-navy tabular-nums",
          valueClassName
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function IconRow({
  icon: Icon,
  label,
  value,
  breakAll = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  breakAll?: boolean;
}) {
  return (
    <div className="flex items-start gap-2.5 py-2.5">
      <Icon className="mt-0.5 size-4 shrink-0 text-navy" aria-hidden />
      <div className="flex min-w-0 flex-1 items-start justify-between gap-3">
        <dt className="shrink-0 text-[13px] text-[#6b7280]">{label}</dt>
        <dd
          className={cn(
            "min-w-0 text-right text-[13px] font-semibold leading-snug text-navy",
            breakAll ? "break-all" : "break-words"
          )}
        >
          {value}
        </dd>
      </div>
    </div>
  );
}

function formatRand(rands: number): string {
  return `R${Math.round(rands)}`;
}

function formatRange(min: number, max: number): string {
  if (max > min) return `${formatRand(min)} – ${formatRand(max)}`;
  return formatRand(min);
}

function Block({ label, value }: { label: string; value: string }) {
  return (
    <div className="py-2.5">
      <dt className="text-[13px] text-[#6b7280]">{label}</dt>
      <dd className="mt-1 text-[13px] font-semibold leading-snug break-words whitespace-pre-wrap text-navy">
        {value}
      </dd>
    </div>
  );
}

function rugPriceLabel(line: WizardRugQuoteLine | undefined): string | null {
  if (!line) return null;
  if (line.dimensionsSkipped || line.totalMin <= 0) return "On pickup";
  if (line.totalMax > line.totalMin) return `R${line.totalMin}–R${line.totalMax}`;
  return `R${line.totalMin}`;
}

export function Step5Review({
  data,
  termsAccepted,
  onTermsAcceptedChange,
  rugLines = [],
  rugs = [],
}: StepProps) {
  const street = data.addressLine1?.trim() || "";
  const locality = [data.suburb, data.city, data.postalCode].filter(Boolean).join(", ");
  const address = [street, locality].filter(Boolean).join(", ");

  const collectionDate = data.collectionDate
    ? formatBookingCollection(data.collectionDate, "PPP", "") || null
    : null;
  const dropoff = isOfficeDropoff(data);
  const collect = isOfficeCollect(data);
  const branch = branchForBooking(data);
  const showAddress = needsCustomerAddress(data);
  const collectionFee = quoteCollectionFee({
    handoverIn: data.handoverIn,
    handoverOut: data.handoverOut,
    branchKey: data.branchKey,
    suburb: data.suburb,
    city: data.city,
    coordinates: data.coordinates,
  });
  const feeName =
    collectionFee.trips >= 2
      ? "Collection and delivery fee"
      : collectionFee.feeRand <= 0
        ? "Driver fee"
        : dropoff
          ? "Delivery fee"
          : "Collection fee";
  const quote = buildReviewEstimate({
    lines: rugLines.map((line) => ({
      totalMin: line.totalMin,
      totalMax: line.totalMax,
      dimensionsSkipped: line.dimensionsSkipped,
    })),
    discountedMin:
      typeof data.estimatedPriceMin === "number" ? data.estimatedPriceMin : null,
    discountedMax:
      typeof data.estimatedPriceMax === "number" ? data.estimatedPriceMax : null,
    discountCents:
      typeof data.promotion?.discountCents === "number" ? data.promotion.discountCents : 0,
    couponCode: data.couponCode?.trim() || null,
    feeRand: collectionFee.feeRand,
  });
  const cleaningMiddle = quote.pending
    ? 0
    : Math.round(estimateQuoteMidpointCents(quote.cleaningMin, quote.cleaningMax) / 100);
  const showMiddle = !quote.pending && quote.cleaningMax > quote.cleaningMin;

  const collectionSlot =
    data.collectionSlot === "MORNING"
      ? "Morning, 08:00–12:00"
      : data.collectionSlot === "AFTERNOON"
        ? "Afternoon, 12:00–16:00"
        : null;
  const when = dropoff
    ? collectionDate || "Not chosen"
    : [collectionDate, collectionSlot].filter(Boolean).join(" · ") || "Not chosen";
  const arrival = dropoff
    ? branch
      ? `Drop off at ${branch.name}`
      : "You drop it off"
    : "We collect";
  const returning = collect
    ? branch
      ? `Collect from ${branch.name}`
      : "You collect"
    : "We deliver";

  const contact = [
    data.customer?.name?.trim(),
    data.customer?.phone?.trim(),
    data.customer?.email?.trim(),
  ].filter(Boolean) as string[];

  const reviewRugs =
    rugs.length > 0
      ? rugs
      : data.rug
        ? [
            {
              id: "rug-1",
              type: data.rug.type || "",
              color: data.rug.color || "",
              specialNotes: data.rug.specialNotes || "",
              widthM: data.rug.widthM,
              lengthM: data.rug.lengthM,
              photos: data.rug.photos || [],
              labelPhotos: data.rug.labelPhotos || [],
              addOns: data.addOns || { odourRemoval: false, stainProtection: false },
            },
          ]
        : [];

  return (
    <div className="space-y-3">
      <Card title={reviewRugs.length > 1 ? `Rugs · ${reviewRugs.length}` : "Rug"}>
        {reviewRugs.map((rug, index) => {
          const sized =
            typeof rug.widthM === "number" &&
            typeof rug.lengthM === "number" &&
            rug.widthM > 0 &&
            rug.lengthM > 0;
          const extras =
            bookingAddOnLabels(rug.addOns, TECH_ADD_ON_COPY).join(", ") || "None";
          const photoCount = rug.photos.length + rug.labelPhotos.length;
          const notes = rug.specialNotes?.trim() || "";
          const colour = rug.color?.trim() || "";
          const price = rugPriceLabel(rugLines.find((line) => line.id === rug.id));
          const typeLabel = rug.type ? getRugTypeLabel(rug.type) : "Rug type not chosen";

          return (
            <div
              key={rug.id}
              className={cn(
                "px-3.5 py-3",
                index > 0 && "border-t border-[#eceef1]"
              )}
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 text-[15px] font-extrabold leading-snug break-words text-navy">
                  {reviewRugs.length > 1 ? `${index + 1}. ${typeLabel}` : typeLabel}
                </p>
                {reviewRugs.length > 1 && price ? (
                  <p className="shrink-0 text-[13px] font-extrabold tabular-nums text-navy">
                    {price}
                  </p>
                ) : null}
              </div>
              <dl className="mt-1 divide-y divide-[#f0f2f5]">
                <Row
                  label="Size"
                  value={sized ? `${rug.widthM} × ${rug.lengthM} m` : "Measured on pickup"}
                />
                {colour ? <Row label="Colour" value={colour} /> : null}
                <Row label="Extras" value={extras} />
                <Row
                  label="Photos"
                  value={
                    photoCount
                      ? `${photoCount} photo${photoCount === 1 ? "" : "s"}`
                      : "None"
                  }
                />
                {notes ? <Block label="Notes" value={notes} /> : null}
              </dl>
            </div>
          );
        })}
      </Card>

      <Card title="Collection and return">
        <dl className="divide-y divide-[#f0f2f5] px-3.5">
          <Row label="To us" value={arrival} />
          <Row label="Back to you" value={returning} />
          <IconRow icon={Calendar} label="When" value={when} />
          {branch ? <Row label="Branch" value={branch.address} /> : null}
          {showAddress ? (
            <IconRow icon={MapPin} label="Address" value={address || "Not provided"} />
          ) : null}
        </dl>
      </Card>

      {contact.length > 0 ? (
        <Card title="Contact">
          <dl className="divide-y divide-[#f0f2f5] px-3.5">
            {data.customer?.name?.trim() ? (
              <IconRow icon={User} label="Name" value={data.customer.name.trim()} />
            ) : null}
            {data.customer?.phone?.trim() ? (
              <IconRow icon={Phone} label="Phone" value={data.customer.phone.trim()} />
            ) : null}
            {data.customer?.email?.trim() ? (
              <IconRow
                icon={Mail}
                label="Email"
                value={data.customer.email.trim()}
                breakAll
              />
            ) : null}
          </dl>
        </Card>
      ) : null}

      <section className="rounded-[12px] border border-[#eceef1] bg-[#f7f8fa] px-3.5 py-3.5">
        <p className="text-[12px] font-bold tracking-[0.04em] text-[#9aa0a6] uppercase">
          Estimate
        </p>
        {quote.pending ? (
          <>
            <dl className="mt-1 divide-y divide-[#e6e8ee]">
              <Row label="Cleaning" value="Measured on pickup" />
              <Row label={feeName} value={formatRand(quote.feeRand)} />
            </dl>
            <p className="mt-2 text-[12px] leading-relaxed text-[#6b7280]">
              {quote.feeRand > 0
                ? `The cleaning price is confirmed after the rug is measured. ${feeName} is added then.`
                : "The cleaning price is confirmed after the rug is measured."}
            </p>
          </>
        ) : (
          <>
            <dl className="mt-1 divide-y divide-[#e6e8ee]">
              <Row
                label="Cleaning"
                value={formatRange(quote.cleaningMin, quote.cleaningMax)}
              />
              {showMiddle ? (
                <Row label="Middle of range" value={formatRand(cleaningMiddle)} />
              ) : null}
              {quote.couponCode && quote.discountRand > 0 ? (
                <div className="py-2.5">
                  <div className="flex items-start justify-between gap-4">
                    <dt className="min-w-0 text-[13px] break-words text-[#6b7280]">
                      Offer {quote.couponCode}
                    </dt>
                    <dd className="shrink-0 text-[13px] font-extrabold text-[#0a7a63] tabular-nums">
                      −{formatRand(quote.discountRand)}
                    </dd>
                  </div>
                  <p className="mt-1 text-[12px] leading-snug text-[#6b7280]">
                    Off the middle of the cleaning price.
                  </p>
                </div>
              ) : null}
              <Row label={feeName} value={formatRand(quote.feeRand)} />
            </dl>
            <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-[#d5d8de] pt-3">
              <p className="text-[13px] font-bold text-navy">Amount due</p>
              <p className="text-[26px] font-extrabold leading-none tracking-tight text-navy tabular-nums">
                {formatRand(quote.amountDueRand)}
              </p>
            </div>
            {quote.totalMax > quote.totalMin ? (
              <p className="mt-2 text-[12px] leading-relaxed text-[#6b7280]">
                Estimate {formatRange(quote.totalMin, quote.totalMax)}. Amount due is the
                middle of that range.
              </p>
            ) : null}
            {quote.feeRand === 0 ? (
              <p className="mt-2 text-[12px] leading-relaxed text-[#6b7280]">
                No driver fee. You drop the rug off and collect it from the branch.
              </p>
            ) : null}
            <p className="mt-1 text-[12px] leading-relaxed text-[#6b7280]">
              Final price is confirmed after the driver checks the rug.
            </p>
          </>
        )}
      </section>

      <section className="rounded-[12px] border border-[#f0dc94] bg-[#fff8e1] p-3.5">
        <h3 className="border-b border-[#e6d39a] pb-2.5 text-[14px] font-extrabold text-[#32373c]">
          Rug condition
        </h3>
        <RugConditionNotices id="rug-condition-notices" className="pt-3" />
        <div className="mt-3 flex items-start gap-3 border-t border-[#e6d39a] pt-3">
          <Checkbox
            id="terms-accepted"
            checked={termsAccepted}
            onCheckedChange={(checked) => onTermsAcceptedChange(checked === true)}
            aria-describedby="rug-condition-notices"
            className="mt-0.5 size-5 shrink-0 border-[#c4a35a] bg-white"
          />
          <Label
            htmlFor="terms-accepted"
            className="inline cursor-pointer py-0.5 text-[13px] font-normal leading-relaxed text-[#32373c]"
          >
            I agree to the <TermsOfServiceLink /> and understand pricing is an
            estimate subject to driver verification.
          </Label>
        </div>
      </section>
    </div>
  );
}
