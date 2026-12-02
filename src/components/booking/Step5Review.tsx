import type { ReactNode } from "react";
import { Booking } from "@/types/booking";
import { bookingAddOnLabels, OPS_ADD_ON_COPY } from "@/lib/techUi";
import { RugConditionNotices } from "@/components/booking/RugConditionNotices";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Info, MapPin, Ruler, Tag, WalletCards } from "lucide-react";
import { formatBookingCollection } from "@/lib/localCalendarDate";
import {
  branchForBooking,
  isOfficeCollect,
  isOfficeDropoff,
} from "@/lib/handover";
import { collectionFeeSummary, quoteCollectionFee } from "@/lib/collectionFee";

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
}

function Detail({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="text-[15px] font-medium leading-snug text-foreground">
        {children}
      </dd>
    </div>
  );
}

export function Step5Review({ data, termsAccepted, onTermsAcceptedChange }: StepProps) {
  const street = data.addressLine1?.trim() || "";
  const locality = [data.suburb, data.city, data.postalCode]
    .filter(Boolean)
    .join(", ");

  const hasCoordinates =
    typeof data.coordinates?.lat === "number" &&
    typeof data.coordinates?.lng === "number" &&
    Number.isFinite(data.coordinates.lat) &&
    Number.isFinite(data.coordinates.lng);

  const rugLabel = data.rug?.type?.trim() || null;
  const hasSize =
    typeof data.rug?.widthM === "number" &&
    typeof data.rug?.lengthM === "number" &&
    data.rug.widthM > 0 &&
    data.rug.lengthM > 0;

  const collectionDate = data.collectionDate
    ? formatBookingCollection(data.collectionDate, "PPP", "") || null
    : null;
  const dropoff = isOfficeDropoff(data);
  const collect = isOfficeCollect(data);
  const branch = branchForBooking(data);
  const collectionFee = quoteCollectionFee({
    handoverIn: data.handoverIn,
    handoverOut: data.handoverOut,
    branchKey: data.branchKey,
    suburb: data.suburb,
    city: data.city,
    coordinates: data.coordinates,
  });
  const priceMin =
    typeof data.estimatedPriceMin === "number"
      ? data.estimatedPriceMin + collectionFee.feeRand
      : null;
  const priceMax =
    typeof data.estimatedPriceMax === "number"
      ? data.estimatedPriceMax + collectionFee.feeRand
      : null;

  const collectionSlot =
    data.collectionSlot === "MORNING"
      ? "Morning · 08:00 – 12:00"
      : data.collectionSlot === "AFTERNOON"
        ? "Afternoon · 12:00 – 16:00"
        : null;
  const arrival = dropoff
    ? `Drop off at ${branch ? `${branch.name}, ${branch.area}` : "a branch"}`
    : "We collect it";
  const returning = collect
    ? `Collect from ${branch ? `${branch.name}, ${branch.area}` : "the branch"}`
    : "We deliver it";

  const addOns =
    bookingAddOnLabels(data.addOns, OPS_ADD_ON_COPY).join(", ") || "None";

  return (
    <div className="space-y-5">
      <section className="rounded-xl border bg-card p-4 shadow-sm">
        <h3 className="flex items-center gap-2 border-b pb-3 text-base font-semibold">
          <Ruler className="h-4 w-4 text-primary" aria-hidden="true" /> Rug Profile
        </h3>
        <dl className="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-2">
          <Detail label="Rug">
            {rugLabel ? rugLabel : "Not provided"}
          </Detail>
          <Detail label="Dimensions">
            {hasSize ? `${data.rug!.widthM}m × ${data.rug!.lengthM}m` : "Pending (Measured by Driver on Pickup)"}
          </Detail>
          <Detail label="Colour">{data.rug?.color?.trim() || "Not provided"}</Detail>
          <Detail label="Label Photo">{data.rug?.labelPhotos?.length ? "Provided" : "None provided"}</Detail>
          <Detail label="Cleaning Photos">{data.rug?.photos?.length ? `${data.rug.photos.length} provided` : "None provided"}</Detail>
        </dl>
        <div className="mt-4 border-t pt-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Special notes
          </p>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[15px] font-medium leading-snug text-foreground">
            {data.rug?.specialNotes?.trim() || "None"}
          </p>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-4 shadow-sm">
        <h3 className="flex items-center gap-2 border-b pb-3 text-base font-semibold">
          <MapPin className="h-4 w-4 text-primary" aria-hidden="true" /> Pickup and return
        </h3>
        <dl className="grid grid-cols-1 gap-4 pt-4 sm:grid-cols-2">
          <Detail label="To us">{arrival}</Detail>
          <Detail label="Back to you">{returning}</Detail>
          {branch ? (
            <Detail label="Branch">{branch.address}</Detail>
          ) : null}
          {!dropoff || !collect ? (
            <Detail label={dropoff ? "Delivery address" : "Address"}>
              {[street, locality].filter(Boolean).join(", ") || "Not provided"}
            </Detail>
          ) : null}
          <Detail label={dropoff ? "Drop-off day" : "Pickup window"}>
            {dropoff
              ? collectionDate || "Not provided"
              : collectionDate || collectionSlot
                ? `${collectionDate || "Date pending"}${collectionSlot ? ` · ${collectionSlot}` : ""}`
                : "Not provided"}
          </Detail>
          {hasCoordinates ? (
            <Detail label="Map pin">
              {data.coordinates!.lat.toFixed(5)}, {data.coordinates!.lng.toFixed(5)}
            </Detail>
          ) : null}
        </dl>
        {!hasCoordinates ? (
          <p className="pt-3 text-xs leading-relaxed text-muted-foreground">
            No street pin yet. The driver map uses the{" "}
            {data.suburb?.trim() || "area"} centre, and Navigate searches this
            address.
          </p>
        ) : null}
      </section>

      <section className="rounded-xl border bg-card p-4 shadow-sm">
        <h3 className="flex items-center gap-2 border-b pb-3 text-base font-semibold">
          <Tag className="h-4 w-4 text-primary" aria-hidden="true" /> Upsell Add-ons
        </h3>
        <p className="pt-4 text-sm font-medium">{addOns}</p>
      </section>

      <section className="rounded-xl border bg-primary/5 p-4 shadow-sm">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          <WalletCards className="h-4 w-4 text-primary" aria-hidden="true" /> Est. Total Price
        </h3>
        <p className="mt-3 text-2xl font-bold text-primary">
          {priceMin != null && priceMax != null ? `R${priceMin} – R${priceMax}` : "Pending"}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">{collectionFeeSummary(collectionFee)}</p>
        <p className="mt-1 text-xs text-muted-foreground">Final pricing is confirmed after driver verification.</p>
      </section>

      <section className="rounded-xl border border-[#f0dc94] bg-[#fff8e1] p-4 shadow-sm">
        <h3 className="flex items-center gap-2 border-b border-[#e6d39a] pb-3 text-base font-semibold text-[#32373c]">
          <Info className="h-4 w-4 text-[#8a6b00]" aria-hidden="true" /> Rug condition
        </h3>
        <RugConditionNotices id="rug-condition-notices" className="pt-4" />
        <div className="mt-4 flex items-start gap-3 border-t border-[#e6d39a] pt-4">
          <Checkbox
            id="terms-accepted"
            checked={termsAccepted}
            onCheckedChange={(checked) => onTermsAcceptedChange(checked === true)}
            aria-describedby="rug-condition-notices"
            className="mt-0.5 size-5 border-[#c4a35a] bg-white"
          />
          <Label
            htmlFor="terms-accepted"
            className="inline cursor-pointer py-0.5 text-sm font-normal leading-relaxed text-[#32373c]"
          >
            I agree to the <TermsOfServiceLink /> and understand pricing is an
            estimate subject to driver verification.
          </Label>
        </div>
      </section>
    </div>
  );
}
