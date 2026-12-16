"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import {
  Camera,
  CheckCircle2,
  ImageIcon,
  Loader2,
  NotebookPen,
  Palette,
  Ruler,
  Sparkles,
  SquarePen,
  Tag,
} from "lucide-react";
import { RugPhotoGallery } from "@/components/booking/RugPhotoGallery";
import { TechCollectionPhotos } from "@/components/tech/TechCollectionPhotos";
import { RugTagCard } from "@/components/tech/RugTagIntake";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { hasRugDimensions } from "@/lib/bookingEstimate";
import { canTechnicianEditSize } from "@/lib/fieldStatus";
import { readMeasuredMeters } from "@/lib/measuredSize";
import {
  bookingAddOnLabels,
  isDisplayablePhotoUrl,
  rugDimensionLabel,
} from "@/lib/techUi";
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
  return "Measure on site";
}

function meterText(value: number | null | undefined) {
  return typeof value === "number" && value > 0 ? String(value) : "";
}

const CHIP =
  "rounded-md bg-black/75 px-2 py-1 text-[12px] font-extrabold leading-none text-white shadow-[0_1px_3px_rgba(0,0,0,0.45)] ring-1 ring-white/40 backdrop-blur-[2px]";

function DetailRow({
  icon,
  label,
  value,
  muted = false,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-[#f0f2f6] text-[#000b49]">
        {icon}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
          {label}
        </p>
        <p
          className={cn(
            "mt-0.5 break-words text-[14px] leading-snug",
            muted ? "text-[#9aa0a6]" : "text-[#32373c]"
          )}
        >
          {value}
        </p>
      </div>
    </div>
  );
}

function TechRugEditForm({
  rug,
  index,
  total,
  canEditSize,
  canEditDetails,
  disabled,
  onClose,
  onSaveMeasurement,
  onSavePickupDetails,
}: {
  rug: BookingRug;
  index: number;
  total: number;
  canEditSize: boolean;
  canEditDetails: boolean;
  disabled: boolean;
  onClose: () => void;
  onSaveMeasurement: (
    widthM: number,
    lengthM: number,
    rugId?: string
  ) => Promise<string | null>;
  onSavePickupDetails: (
    color: string,
    notes: string
  ) => Promise<string | null | undefined>;
}) {
  const formId = useId();
  const widthId = `${formId}-width`;
  const lengthId = `${formId}-length`;
  const colorId = `${formId}-color`;
  const notesId = `${formId}-notes`;

  const [widthRaw, setWidthRaw] = useState(() => meterText(rug.widthM));
  const [lengthRaw, setLengthRaw] = useState(() => meterText(rug.lengthM));
  const [rugColor, setRugColor] = useState(() => rug.color ?? "");
  const [specialNotes, setSpecialNotes] = useState(() => rug.specialNotes ?? "");
  const [widthError, setWidthError] = useState<string | null>(null);
  const [lengthError, setLengthError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving || disabled) return;
    setFormError(null);

    let nextWidth = rug.widthM;
    let nextLength = rug.lengthM;

    if (canEditSize) {
      const parsed = readMeasuredMeters(widthRaw, lengthRaw);
      if (!parsed.ok) {
        const mentionsLength = parsed.error.toLowerCase().includes("length");
        const mentionsWidth = parsed.error.toLowerCase().includes("width");
        setWidthError(mentionsWidth || !mentionsLength ? parsed.error : null);
        setLengthError(mentionsLength ? parsed.error : null);
        return;
      }
      setWidthError(null);
      setLengthError(null);
      nextWidth = parsed.widthM;
      nextLength = parsed.lengthM;
    }

    const sizeChanged =
      canEditSize &&
      (nextWidth !== rug.widthM || nextLength !== rug.lengthM);
    const detailsChanged =
      canEditDetails &&
      (rugColor.trim() !== (rug.color ?? "").trim() ||
        specialNotes.trim() !== (rug.specialNotes ?? "").trim());

    if (!sizeChanged && !detailsChanged) {
      onClose();
      return;
    }

    setSaving(true);
    try {
      if (sizeChanged && typeof nextWidth === "number" && typeof nextLength === "number") {
        const sizeError = await onSaveMeasurement(nextWidth, nextLength, rug.id);
        if (sizeError) {
          setFormError(sizeError);
          return;
        }
      }
      if (detailsChanged) {
        const detailsError = await onSavePickupDetails(rugColor, specialNotes);
        if (detailsError) {
          setFormError(detailsError);
          return;
        }
      }
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const title =
    total > 1 ? `Edit rug ${index + 1}` : "Edit rug details";

  return (
    <>
      <div className="border-b border-[#eef1f5] px-5 pb-4 pt-5">
        <DialogHeader className="space-y-1.5 text-left">
          <DialogTitle className="text-[18px] font-extrabold tracking-tight text-navy">
            {title}
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed text-[#6b7280]">
            Update size, colour, and notes for{" "}
            <span className="font-semibold text-[#32373c]">
              {rug.type || "this rug"}.
            </span>
          </DialogDescription>
        </DialogHeader>
      </div>

      <form
        id={formId}
        onSubmit={(event) => void onSubmit(event)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="space-y-5 overflow-y-auto px-5 py-4">
          {formError ? (
            <p
              className="rounded-xl border border-[#f6c9c9] bg-[#fdecec] px-3 py-2.5 text-[13px] font-semibold text-[#b33232]"
              role="alert"
            >
              {formError}
            </p>
          ) : null}

          {canEditSize ? (
            <section className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={widthId} className="text-[12px] font-bold text-navy">
                    Width{" "}
                    <span className="font-medium text-[#9aa0a6]">(metres)</span>
                  </Label>
                  <Input
                    id={widthId}
                    inputMode="decimal"
                    autoComplete="off"
                    autoFocus
                    value={widthRaw}
                    disabled={saving || disabled}
                    aria-invalid={widthError ? true : undefined}
                    placeholder="e.g. 2"
                    className="h-11 rounded-[10px] text-[16px]"
                    onChange={(event) => {
                      setWidthRaw(event.target.value);
                      setWidthError(null);
                    }}
                  />
                  {widthError ? (
                    <p
                      className="text-[11px] font-semibold text-[#b33232]"
                      role="alert"
                    >
                      {widthError}
                    </p>
                  ) : null}
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={lengthId} className="text-[12px] font-bold text-navy">
                    Length{" "}
                    <span className="font-medium text-[#9aa0a6]">(metres)</span>
                  </Label>
                  <Input
                    id={lengthId}
                    inputMode="decimal"
                    autoComplete="off"
                    value={lengthRaw}
                    disabled={saving || disabled}
                    aria-invalid={lengthError ? true : undefined}
                    placeholder="e.g. 3"
                    className="h-11 rounded-[10px] text-[16px]"
                    onChange={(event) => {
                      setLengthRaw(event.target.value);
                      setLengthError(null);
                    }}
                  />
                  {lengthError ? (
                    <p
                      className="text-[11px] font-semibold text-[#b33232]"
                      role="alert"
                    >
                      {lengthError}
                    </p>
                  ) : null}
                </div>
              </div>
            </section>
          ) : (
            <section className="rounded-[12px] border border-[#eef1f5] bg-[#f8fafc] px-3.5 py-3">
              <p className="text-[10.5px] font-extrabold tracking-[0.08em] text-[#9aa0a6]">
                MEASUREMENTS
              </p>
              <p className="mt-1 text-[14px] font-semibold text-navy">
                {rugDimensionLabel(rug)}
              </p>
              <p className="mt-1 text-[11.5px] text-[#9aa0a6]">
                Size is locked after collection.
              </p>
            </section>
          )}

          {canEditDetails ? (
            <section className="space-y-3 border-t border-[#eef1f5] pt-5">
              <div className="space-y-1.5">
                <Label htmlFor={colorId} className="text-[12px] font-bold text-navy">
                  Rug colour
                </Label>
                <Input
                  id={colorId}
                  value={rugColor}
                  maxLength={120}
                  disabled={saving || disabled}
                  placeholder="e.g. Navy blue"
                  className="h-11 rounded-[10px] text-[16px]"
                  onChange={(event) => setRugColor(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={notesId} className="text-[12px] font-bold text-navy">
                  Special notes
                </Label>
                <Textarea
                  id={notesId}
                  value={specialNotes}
                  maxLength={1000}
                  rows={4}
                  disabled={saving || disabled}
                  placeholder="Stains, fringe damage, client requests…"
                  className="min-h-[110px] rounded-[10px] text-[15px] font-normal leading-relaxed"
                  onChange={(event) => setSpecialNotes(event.target.value)}
                />
              </div>
            </section>
          ) : null}

          {!canEditSize && !canEditDetails ? (
            <p className="text-[13px] text-[#6b7280]">
              This rug can no longer be edited from the field.
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2 border-t border-[#eef1f5] bg-[#fafbfc] px-5 py-4 sm:space-x-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="inline-flex h-11 w-full items-center justify-center rounded-full border border-[#e3e7ed] bg-white px-4 text-[14px] font-bold text-navy hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:opacity-40 sm:w-auto"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || disabled || (!canEditSize && !canEditDetails)}
            aria-busy={saving}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-navy px-5 text-[14px] font-extrabold text-white hover:bg-[#001a6e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto"
          >
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {saving ? "Saving…" : "Save details"}
          </button>
        </DialogFooter>
      </form>
    </>
  );
}

function TechRugEditModal({
  open,
  onOpenChange,
  rug,
  index,
  total,
  canEditSize,
  canEditDetails,
  disabled,
  onSaveMeasurement,
  onSavePickupDetails,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rug: BookingRug;
  index: number;
  total: number;
  canEditSize: boolean;
  canEditDetails: boolean;
  disabled: boolean;
  onSaveMeasurement: (
    widthM: number,
    lengthM: number,
    rugId?: string
  ) => Promise<string | null>;
  onSavePickupDetails: (
    color: string,
    notes: string
  ) => Promise<string | null | undefined>;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onOpenChange(false);
      }}
    >
      <DialogContent
        className="flex max-h-[min(92dvh,720px)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-md"
        onPointerDownOutside={(event) => {
          if (disabled) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (disabled) event.preventDefault();
        }}
      >
        {open ? (
          <TechRugEditForm
            key={rug.id}
            rug={rug}
            index={index}
            total={total}
            canEditSize={canEditSize}
            canEditDetails={canEditDetails}
            disabled={disabled}
            onClose={() => onOpenChange(false)}
            onSaveMeasurement={onSaveMeasurement}
            onSavePickupDetails={onSavePickupDetails}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function TechJobRugCard({
  booking,
  rug,
  index,
  total,
  busy,
  canCollect,
  canEditPickupDetails,
  onSaveMeasurement,
  onSavePickupDetails,
  onSaveCollectionPhotos,
  onTagged,
}: {
  booking: Booking;
  rug: BookingRug;
  index: number;
  total: number;
  busy: boolean;
  canCollect: boolean;
  canEditPickupDetails: boolean;
  savingPickupDetails?: boolean;
  onSaveMeasurement: (
    widthM: number,
    lengthM: number,
    rugId?: string
  ) => Promise<string | null>;
  onSavePickupDetails: (
    color: string,
    notes: string
  ) => Promise<string | null | undefined>;
  onSaveCollectionPhotos: (
    photos: string[]
  ) => Promise<string | null | undefined>;
  onTagged: (booking: Booking) => void;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const canEditSize = canTechnicianEditSize(booking.status);
  const canEdit = canEditSize || canEditPickupDetails;

  const conditionPhotos = displayablePhotos(rug.photos);
  const labelPhotos = displayablePhotos(rug.labelPhotos);
  const collectionPhotos = displayablePhotos(rug.collectionPhotos);
  const allPhotos = [...conditionPhotos, ...labelPhotos];
  const coverPhoto = allPhotos[0] ?? collectionPhotos[0];
  const lineDims = formatDimensions(rug.widthM, rug.lengthM);
  const hasSize = hasRugDimensions(rug.widthM, rug.lengthM);
  const lineAddOns = bookingAddOnLabels(rug.addOns);
  const colour = rug.color?.trim() || "";
  const notes = rug.specialNotes?.trim() || "";
  const tagCode = rug.tagCode?.trim() || "";
  const photoCount = allPhotos.length;
  const overlayName =
    total > 1
      ? `Rug ${index + 1} · ${rug.type || "Rug"}`
      : rug.type || "Rug";
  const galleryTitle =
    total > 1 ? `Rug ${index + 1}` : rug.type || "Rug";

  return (
    <article className="overflow-hidden rounded-[16px] border border-[#e3e7ed] bg-white shadow-[0_1px_3px_rgba(0,11,73,0.06)]">
      <div className="relative aspect-[16/10] w-full bg-[#eef1f5]">
        {coverPhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverPhoto}
            alt=""
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[linear-gradient(160deg,#f4f6f8_0%,#e8ecf2_100%)]">
            <span className="flex size-11 items-center justify-center rounded-full bg-white/85 text-[#9aa0a6] shadow-sm">
              <ImageIcon className="size-5" strokeWidth={1.75} aria-hidden />
            </span>
            <span className="text-[11px] font-bold tracking-[0.08em] text-[#9aa0a6]">
              NO PHOTO YET
            </span>
          </div>
        )}

        <span className={cn("absolute left-2.5 top-2.5 max-w-[62%] truncate", CHIP)}>
          {overlayName}
        </span>
        <span className={cn("absolute right-2.5 top-2.5 max-w-[36%] truncate", CHIP)}>
          {lineDims}
        </span>

        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/75 via-black/45 to-transparent px-3 pb-2.5 pt-8">
          <div className="flex min-w-0 items-center gap-1.5 text-white/90">
            <Camera className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate text-[11px] font-bold">
              {photoCount > 0
                ? `${photoCount} photo${photoCount === 1 ? "" : "s"}`
                : "No photos"}
            </span>
          </div>
          {canCollect ? (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-extrabold",
                tagCode
                  ? "bg-[#0a7a63]/90 text-white"
                  : "bg-amber-500/95 text-white"
              )}
            >
              {tagCode ? (
                <CheckCircle2 className="size-3" aria-hidden />
              ) : (
                <Tag className="size-3" aria-hidden />
              )}
              {tagCode ? "Tagged" : "Needs tag"}
            </span>
          ) : null}
        </div>
      </div>

      <div className="px-3.5 py-4">
        <div className="space-y-3">
          <DetailRow
            icon={<Ruler className="size-3.5" aria-hidden />}
            label="MEASUREMENT"
            value={rugDimensionLabel(rug)}
            muted={!hasSize}
          />
          <DetailRow
            icon={<Palette className="size-3.5" aria-hidden />}
            label="COLOUR"
            value={colour || "Not provided"}
            muted={!colour}
          />
          <DetailRow
            icon={<NotebookPen className="size-3.5" aria-hidden />}
            label="NOTES"
            value={notes || "None"}
            muted={!notes}
          />
        </div>

        {lineAddOns.length > 0 ? (
          <div className="mt-3.5 border-t border-[#f0f2f6] pt-3.5">
            <div className="mb-1.5 flex items-center gap-1.5 text-[10.5px] font-extrabold tracking-[0.1em] text-[#9aa0a6]">
              <Sparkles className="size-3.5 text-[#0a7a63]" aria-hidden />
              ADD-ONS
            </div>
            <ul className="flex flex-wrap gap-1.5">
              {lineAddOns.map((label) => (
                <li
                  key={label}
                  className="rounded-full border border-[#cfe9e0] bg-[#eafaf5] px-2.5 py-1 text-[12px] font-bold text-[#0a7a63]"
                >
                  {label}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {canEdit ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setEditOpen(true)}
            className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-[12px] border border-[#d7dce3] bg-white text-[13.5px] font-extrabold text-navy shadow-[0_1px_2px_rgba(0,11,73,0.04)] transition-colors hover:bg-[#f7f9fb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <SquarePen className="size-4" strokeWidth={2} aria-hidden />
            Edit size, colour & notes
          </button>
        ) : null}

        {canCollect || (rug.collectionPhotos?.length ?? 0) > 0 ? (
          <div className="mt-4">
            <TechCollectionPhotos
              rug={rug}
              title={galleryTitle}
              canEdit={canCollect}
              disabled={busy}
              onSave={onSaveCollectionPhotos}
            />
          </div>
        ) : null}

        {photoCount > 0 ? (
          <div className="mt-4 space-y-3 border-t border-[#f0f2f6] pt-3.5">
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
          </div>
        ) : null}

        {canCollect ? (
          <div className="mt-4 border-t border-[#f0f2f6] pt-3.5">
            <RugTagCard
              booking={booking}
              rug={rug}
              index={index}
              total={total}
              onTagged={onTagged}
              disabled={busy}
              compact
            />
          </div>
        ) : null}
      </div>

      <TechRugEditModal
        open={editOpen}
        onOpenChange={setEditOpen}
        rug={rug}
        index={index}
        total={total}
        canEditSize={canEditSize}
        canEditDetails={canEditPickupDetails}
        disabled={busy}
        onSaveMeasurement={onSaveMeasurement}
        onSavePickupDetails={onSavePickupDetails}
      />
    </article>
  );
}
