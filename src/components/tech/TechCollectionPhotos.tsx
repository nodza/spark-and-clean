"use client";

import { useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, X } from "lucide-react";
import { RugPhotoGallery } from "@/components/booking/RugPhotoGallery";
import { TechCameraCapture } from "@/components/tech/TechCameraCapture";
import {
  COLLECTION_PHOTO_MAX,
  collectionPhotoHint,
  collectionPhotoKeys,
  rugPhotoKeyFromView,
} from "@/lib/collectionPhotos";
import {
  isRugPhotoKey,
  RUG_PHOTO_MAX_BYTES,
  RUG_PHOTO_MAX_LABEL,
} from "@/lib/rugPhotos";
import { isDisplayablePhotoUrl } from "@/lib/techUi";
import type { BookingRug } from "@/types/booking";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

type PhotoStatus = "uploading" | "ready" | "error";

type PendingPhoto = {
  id: string;
  previewUrl: string;
  file: File;
  status: PhotoStatus;
  error: string | null;
};

async function uploadFile(file: File): Promise<string> {
  const res = await fetch("/api/uploads/rug-photos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: file.type, size: file.size }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data.error === "string"
        ? data.error
        : "Could not upload this photo. Try again."
    );
  }
  const put = await fetch(String(data.uploadUrl || ""), {
    method: "PUT",
    headers: { "Content-Type": String(data.contentType || file.type) },
    body: file,
  });
  if (!put.ok) throw new Error("Could not upload this photo. Try again.");
  const key = String(data.key || "");
  if (!isRugPhotoKey(key)) {
    throw new Error("Could not upload this photo. Try again.");
  }
  return key;
}

function fileListFrom(files: File[]): FileList | null {
  if (files.length === 0) return null;
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  return transfer.files;
}

export function TechCollectionPhotos({
  rug,
  title,
  canEdit,
  disabled,
  onSave,
}: {
  rug: BookingRug;
  title: string;
  canEdit: boolean;
  disabled: boolean;
  onSave: (photos: string[]) => Promise<string | null | undefined>;
}) {
  const browseRef = useRef<HTMLInputElement>(null);
  const cameraFallbackRef = useRef<HTMLInputElement>(null);
  const savedViews = (rug.collectionPhotos ?? []).filter(isDisplayablePhotoUrl);
  const savedKeys = collectionPhotoKeys(rug.collectionPhotos);
  const [pending, setPending] = useState<PendingPhoto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  const remainingSlots = Math.max(
    0,
    COLLECTION_PHOTO_MAX - savedKeys.length - pending.length
  );
  const readyCount = savedKeys.length;
  const busy =
    disabled || saving || pending.some((item) => item.status === "uploading");

  async function persist(nextKeys: string[]) {
    setSaving(true);
    setError(null);
    const saveError = await onSave(nextKeys);
    setSaving(false);
    if (saveError) setError(saveError);
    return !saveError;
  }

  async function onPick(list: FileList | null) {
    if (!list?.length || !canEdit || busy) return;
    const accepted: PendingPhoto[] = [];
    const errors: string[] = [];
    for (const file of Array.from(list)) {
      if (accepted.length >= remainingSlots) {
        errors.push(`Keep collection photos to ${COLLECTION_PHOTO_MAX} per rug.`);
        break;
      }
      if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
        errors.push(`${file.name} is not a JPG, PNG, or WebP image.`);
        continue;
      }
      if (file.size > RUG_PHOTO_MAX_BYTES) {
        errors.push(`${file.name} is larger than ${RUG_PHOTO_MAX_LABEL}.`);
        continue;
      }
      accepted.push({
        id: crypto.randomUUID(),
        previewUrl: URL.createObjectURL(file),
        file,
        status: "uploading",
        error: null,
      });
    }
    setError(errors.length ? errors.join(" ") : null);
    if (!accepted.length) return;
    setPending((prev) => [...prev, ...accepted]);

    const uploaded: string[] = [];
    for (const item of accepted) {
      try {
        const key = await uploadFile(item.file);
        uploaded.push(key);
        setPending((prev) => prev.filter((row) => row.id !== item.id));
        URL.revokeObjectURL(item.previewUrl);
      } catch (err) {
        setPending((prev) =>
          prev.map((row) =>
            row.id === item.id
              ? {
                  ...row,
                  status: "error",
                  error:
                    err instanceof Error
                      ? err.message
                      : "Could not upload this photo. Try again.",
                }
              : row
          )
        );
      }
    }
    if (uploaded.length > 0) {
      await persist([...savedKeys, ...uploaded]);
    }
  }

  async function removeSaved(viewUrl: string) {
    if (!canEdit || busy) return;
    const key = rugPhotoKeyFromView(viewUrl);
    if (!key) return;
    await persist(savedKeys.filter((item) => item !== key));
  }

  function removePending(id: string) {
    setPending((prev) => {
      const item = prev.find((row) => row.id === id);
      if (item) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((row) => row.id !== id);
    });
  }

  function openCamera() {
    setChooserOpen(false);
    if (typeof navigator.mediaDevices?.getUserMedia === "function") {
      setCameraOpen(true);
      return;
    }
    cameraFallbackRef.current?.click();
  }

  return (
    <div className="rounded-[12px] border border-[#e3e7ed] bg-[#fafbfc] px-3.5 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10.5px] font-extrabold tracking-[0.1em] text-[#9aa0a6]">
            COLLECTION PHOTOS
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#6b7280]">
            {collectionPhotoHint()}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-[#f0f2f6] px-2 py-0.5 text-[10.5px] font-extrabold text-navy">
          {readyCount} {readyCount === 1 ? "photo" : "photos"}
        </span>
      </div>

      {savedViews.length > 0 ? (
        <div className="mt-3">
          <RugPhotoGallery
            title={`${title} collection`}
            label="Taken at collection"
            photos={savedViews}
            compact
          />
          {canEdit ? (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {savedViews.map((url, index) => (
                <li key={`${url}-${index}`}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void removeSaved(url)}
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-[#e3e7ed] bg-white px-2.5 text-[11px] font-bold text-[#6b7280] disabled:opacity-50"
                  >
                    <X className="size-3" aria-hidden />
                    Remove {index + 1}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {pending.length > 0 ? (
        <ul className="mt-3 grid grid-cols-3 gap-2">
          {pending.map((item) => (
            <li
              key={item.id}
              className="relative overflow-hidden rounded-[8px] border border-[#e3e7ed] bg-white"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.previewUrl}
                alt=""
                className="aspect-square w-full object-cover"
              />
              {item.status === "uploading" ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-white">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => removePending(item.id)}
                  className="absolute right-1 top-1 flex size-7 items-center justify-center rounded-full bg-black/60 text-white"
                  aria-label="Remove failed photo"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {error ? (
        <p className="mt-2 text-[12px] font-semibold text-[#b33232]" role="alert">
          {error}
        </p>
      ) : null}

      {canEdit ? (
        <>
          <input
            ref={cameraFallbackRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              void onPick(event.target.files);
              event.currentTarget.value = "";
            }}
          />
          <input
            ref={browseRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={(event) => {
              void onPick(event.target.files);
              event.currentTarget.value = "";
            }}
          />
          <button
            type="button"
            disabled={busy || remainingSlots === 0}
            onClick={() => setChooserOpen(true)}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-[12px] bg-navy text-[13px] font-extrabold text-white hover:bg-[#001a6e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Camera className="size-4" aria-hidden />
            )}
            {saving
              ? "Saving…"
              : remainingSlots === 0
                ? "Photo limit reached"
                : readyCount > 0
                  ? "Add more photos"
                  : "Add collection photos"}
          </button>
        </>
      ) : null}

      <Dialog open={chooserOpen} onOpenChange={setChooserOpen}>
        <DialogContent className="max-w-[calc(100%-1.5rem)] gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-sm">
          <DialogHeader className="space-y-1.5 px-5 pb-3 pt-5 text-left">
            <DialogTitle className="text-[18px] font-extrabold tracking-tight text-navy">
              Add collection photos
            </DialogTitle>
            <DialogDescription className="text-[13px] leading-relaxed text-[#6b7280]">
              Photograph the rug on site, or choose shots already on this phone.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 px-5 pb-5">
            <button
              type="button"
              disabled={busy}
              onClick={openCamera}
              className="flex h-12 items-center justify-center gap-2 rounded-[12px] bg-navy text-[14px] font-extrabold text-white hover:bg-[#001a6e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:opacity-50"
            >
              <Camera className="size-4" aria-hidden />
              Take photo
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setChooserOpen(false);
                browseRef.current?.click();
              }}
              className="flex h-12 items-center justify-center gap-2 rounded-[12px] border border-[#d7dce3] bg-white text-[14px] font-extrabold text-navy hover:bg-[#f7f9fb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:opacity-50"
            >
              <ImagePlus className="size-4" aria-hidden />
              Choose from gallery
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <TechCameraCapture
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        onCapture={(file) => {
          void onPick(fileListFrom([file]));
        }}
      />
    </div>
  );
}
