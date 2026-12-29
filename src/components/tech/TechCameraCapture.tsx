"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

async function startRearCamera(): Promise<MediaStream> {
  if (typeof navigator.mediaDevices?.getUserMedia !== "function") {
    throw new Error("This device cannot open the camera from the browser.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
  } catch {
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: true,
    });
  }
}

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

async function frameToJpeg(video: HTMLVideoElement): Promise<File> {
  const width = video.videoWidth || 1280;
  const height = video.videoHeight || 720;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not capture this photo.");
  ctx.drawImage(video, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.92)
  );
  if (!blob) throw new Error("Could not capture this photo.");
  return new File([blob], `collection-${Date.now()}.jpg`, {
    type: "image/jpeg",
  });
}

function TechCameraBody({
  onClose,
  onCapture,
}: {
  onClose: () => void;
  onCapture: (file: File) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [starting, setStarting] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void startRearCamera()
      .then((stream) => {
        if (cancelled) {
          stopStream(stream);
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          void video.play().catch(() => undefined);
        }
        setStarting(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStarting(false);
        setError(
          err instanceof Error
            ? err.message
            : "Could not open the camera. Allow camera access and try again."
        );
      });

    return () => {
      cancelled = true;
      stopStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  async function shutter() {
    const video = videoRef.current;
    if (!video || capturing || starting) return;
    setCapturing(true);
    setError(null);
    try {
      const file = await frameToJpeg(video);
      onCapture(file);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not capture this photo."
      );
    } finally {
      setCapturing(false);
    }
  }

  return (
    <>
      <div className="flex items-center justify-between px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <p className="text-[13px] font-extrabold tracking-wide text-white/90">
          Collection photo
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close camera"
          className="flex size-10 items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
        <video
          ref={videoRef}
          className="absolute inset-0 size-full object-cover"
          playsInline
          muted
          autoPlay
        />
        {starting ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70">
            <Loader2 className="size-7 animate-spin" aria-hidden />
            <p className="text-[13px] font-semibold">Opening camera…</p>
          </div>
        ) : null}
        {error ? (
          <div className="absolute inset-x-4 top-4 rounded-xl bg-[#fdecec] px-3 py-2.5 text-[13px] font-semibold text-[#b33232]">
            {error}
          </div>
        ) : null}
      </div>

      <div className="flex items-center justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
        <button
          type="button"
          disabled={starting || capturing || Boolean(error)}
          onClick={() => void shutter()}
          aria-label="Capture photo"
          className="flex size-[72px] items-center justify-center rounded-full border-[4px] border-white bg-white/15 text-white disabled:opacity-40"
        >
          {capturing ? (
            <Loader2 className="size-6 animate-spin" aria-hidden />
          ) : (
            <Camera className="size-7" aria-hidden />
          )}
        </button>
      </div>
    </>
  );
}

export function TechCameraCapture({
  open,
  onOpenChange,
  onCapture,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCapture: (file: File) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="fixed inset-0 top-0 left-0 flex h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-black p-0 text-white shadow-none sm:max-w-none"
      >
        <DialogTitle className="sr-only">Take a collection photo</DialogTitle>
        <DialogDescription className="sr-only">
          Use the rear camera to photograph this rug, then capture the shot.
        </DialogDescription>
        {open ? (
          <TechCameraBody
            onClose={() => onOpenChange(false)}
            onCapture={onCapture}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
