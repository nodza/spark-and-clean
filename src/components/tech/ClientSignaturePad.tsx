"use client";

import { useRef, useState, type PointerEvent } from "react";

type Props = {
  onChange: (signature: string | null) => void;
};

const CANVAS_WIDTH = 720;
const CANVAS_HEIGHT = 240;
/** Keep in sync with BOOKING_SIGNATURE_MIN_STROKE in bookingSignatures.ts */
const MIN_STROKE_LENGTH = 48;

export function ClientSignaturePad({ onChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const strokeLength = useRef(0);
  const [hasSignature, setHasSignature] = useState(false);

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * CANVAS_WIDTH,
      y: ((event.clientY - bounds.top) / bounds.height) * CANVAS_HEIGHT,
    };
  }

  function publishSignature(canvas: HTMLCanvasElement) {
    if (strokeLength.current < MIN_STROKE_LENGTH) {
      setHasSignature(false);
      onChange(null);
      return;
    }
    setHasSignature(true);
    onChange(canvas.toDataURL("image/png"));
  }

  function startDrawing(event: PointerEvent<HTMLCanvasElement>) {
    event.preventDefault();
    const canvas = canvasRef.current;
    const position = point(event);
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !position) return;
    drawing.current = true;
    lastPoint.current = position;
    canvas.setPointerCapture(event.pointerId);
    context.beginPath();
    context.moveTo(position.x, position.y);
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#111827";
  }

  function continueDrawing(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    event.preventDefault();
    const context = canvasRef.current?.getContext("2d");
    const position = point(event);
    const previous = lastPoint.current;
    if (!context || !position || !previous) return;
    const dx = position.x - previous.x;
    const dy = position.y - previous.y;
    strokeLength.current += Math.hypot(dx, dy);
    lastPoint.current = position;
    context.lineTo(position.x, position.y);
    context.stroke();
  }

  function finishDrawing() {
    if (!drawing.current) return;
    drawing.current = false;
    lastPoint.current = null;
    const canvas = canvasRef.current;
    if (!canvas) {
      onChange(null);
      return;
    }
    publishSignature(canvas);
  }

  function clearSignature() {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    drawing.current = false;
    lastPoint.current = null;
    strokeLength.current = 0;
    setHasSignature(false);
    onChange(null);
  }

  return (
    <div>
      <div className="overflow-hidden rounded-xl border border-[#d9dee8] bg-white">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          aria-label="Client signature area"
          aria-describedby="client-signature-hint"
          className="block h-36 w-full touch-none sm:h-40"
          onPointerDown={startDrawing}
          onPointerMove={continueDrawing}
          onPointerUp={finishDrawing}
          onPointerCancel={finishDrawing}
        />
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p id="client-signature-hint" className="text-xs text-[#6b7280]">
          {hasSignature
            ? "Signature captured."
            : "Sign above using a finger or stylus."}
        </p>
        <button
          type="button"
          onClick={clearSignature}
          disabled={!hasSignature}
          className="text-xs font-bold text-[#0a7a63] underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-[#9aa0a6]"
        >
          Clear signature
        </button>
      </div>
    </div>
  );
}
