"use client";

import {
  ImageIcon,
  NotebookPen,
  Palette,
  Sparkles,
  Tag,
} from "lucide-react";
import { MeasuredSizeEditor } from "@/components/admin/MeasuredSizeCard";
import { RugPhotoGallery } from "@/components/booking/RugPhotoGallery";
import { RugTagCard } from "@/components/tech/RugTagIntake";
import {
  bookingAddOnLabels,
  isDisplayablePhotoUrl,
  OPS_ADD_ON_COPY,
} from "@/lib/techUi";
import { formatQuoteRange } from "@/lib/priceFormat";
import { cn } from "@/lib/utils";
import type { Booking, BookingRug } from "@/types/booking";

function displayablePhotos(photos?: string[]) {
  return (photos ?? []).filter(isDisplayablePhotoUrl);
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
  return "To be measured";
}

function linePriceLabel(rug: BookingRug) {
  const quote = rug.measuredQuote;
  if (quote) {
    return formatQuoteRange(quote.estimatedPriceMin, quote.estimatedPriceMax);
  }
  return formatQuoteRange(rug.estimatedPriceMin, rug.estimatedPriceMax);
}

const NAME_CHIP =
  "rounded-md bg-black/75 px-2.5 py-1.5 text-[15px] font-extrabold leading-none text-white shadow-[0_1px_3px_rgba(0,0,0,0.45)] ring-1 ring-white/40 backdrop-blur-[2px] md:px-2 md:py-1 md:text-[11px]";
const MEASURE_CHIP =
  "rounded-md bg-black/75 px-1.5 py-1 text-[10.5px] font-extrabold leading-none text-white shadow-[0_1px_3px_rgba(0,0,0,0.45)] ring-1 ring-white/40 backdrop-blur-[2px] md:text-[10px]";

export function AdminJobRugCard({
  booking,
  rug,
  index,
  total,
  onUpdated,
}: {
  booking: Booking;
  rug: BookingRug;
  index: number;
  total: number;
  onUpdated: (booking: Booking) => void;
}) {
  const multiRug = total > 1;
  const conditionPhotos = displayablePhotos(rug.photos);
  const labelPhotos = displayablePhotos(rug.labelPhotos);
  const collectionPhotos = displayablePhotos(rug.collectionPhotos);
  const allPhotos = [...conditionPhotos, ...labelPhotos, ...collectionPhotos];
  const coverPhoto = allPhotos[0];
  const lineDims = formatDimensions(rug.widthM, rug.lengthM);
  const overlayName = multiRug
    ? `Rug ${index + 1} · ${rug.type || "Rug"}`
    : rug.type || "Rug";
  const lineAddOns = bookingAddOnLabels(rug.addOns, OPS_ADD_ON_COPY);
  const colour = rug.color?.trim() || "";
  const notes = rug.specialNotes?.trim() || "";
  const tagCode = rug.tagCode?.trim() || "";
  const galleryTitle = multiRug ? `Rug ${index + 1}` : rug.type || "Rug";
  const hasPhotos = allPhotos.length > 0;

  const bookingFinal = booking.measuredQuote;
  const priceLabel = multiRug
    ? linePriceLabel(rug)
    : bookingFinal
      ? formatQuoteRange(
          bookingFinal.estimatedPriceMin,
          bookingFinal.estimatedPriceMax
        )
      : formatQuoteRange(booking.estimatedPriceMin, booking.estimatedPriceMax);
  const priceCaption =
    !multiRug && bookingFinal
      ? "Final price"
      : multiRug && rug.measuredQuote
        ? "Measured price"
        : "Estimate";

  return (
    <article className="overflow-hidden rounded-[14px] border border-[#e3e7ed] bg-white shadow-[0_1px_2px_rgba(0,11,73,0.04)]">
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

          <span className={cn("absolute left-2.5 top-2.5 max-w-[58%] truncate", NAME_CHIP)}>
            {overlayName}
          </span>
          <span className={cn("absolute right-2.5 top-2.5 max-w-[40%] truncate", MEASURE_CHIP)}>
            {lineDims}
          </span>

          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/80 via-black/55 to-transparent px-3 pb-2 pt-7">
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold tracking-[0.06em] text-white/85">
                {priceCaption}
              </p>
              {!multiRug && bookingFinal ? (
                <p className="mt-0.5 truncate text-[9.5px] font-semibold text-white/70">
                  Original estimate{" "}
                  {formatQuoteRange(
                    booking.estimatedPriceMin,
                    booking.estimatedPriceMax
                  )}
                </p>
              ) : null}
            </div>
            <p className="shrink-0 text-right text-[11.5px] font-extrabold tabular-nums text-white drop-shadow-sm md:text-[11px]">
              {priceLabel}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 flex-col justify-center gap-3 px-4 py-4 sm:px-5 sm:py-[18px]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
                DIMENSIONS
              </p>
              <p className="mt-0.5 text-[14px] font-extrabold text-[#000b49]">
                {lineDims}
              </p>
            </div>
            <MeasuredSizeEditor
              booking={booking}
              line={rug}
              label={
                multiRug
                  ? `Rug ${index + 1} of ${total}`
                  : "Rug measurements"
              }
              onUpdated={onUpdated}
            />
          </div>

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

          {colour || notes || tagCode ? (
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
              {tagCode ? (
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[#eafaf5] text-[#0a7a63]">
                    <Tag className="size-3.5" aria-hidden />
                  </span>
                  <div className="min-w-0 pt-1">
                    <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
                      TAG
                    </p>
                    <p className="mt-0.5 break-all text-[13px] font-semibold leading-snug text-[#000b49]">
                      {tagCode}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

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

      <div className="border-t border-[#f0f2f6] px-4 py-3 sm:px-5">
        <RugTagCard
          booking={booking}
          rug={rug}
          index={index}
          total={total}
          onTagged={onUpdated}
          compact
        />
      </div>
    </article>
  );
}
