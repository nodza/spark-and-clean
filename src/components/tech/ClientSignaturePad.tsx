"use client";

import { useRef, useState, type PointerEvent } from "react";

type Props = {
  onChange: (signature: string | null) => void;
};

const CANVAS_WIDTH = 720;
const CANVAS_HEIGHT = 240;

export function ClientSignaturePad({ onChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const strokeHasInk = useRef(false);
  const signatureExists = useRef(false);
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

  function startDrawing(event: PointerEvent<HTMLCanvasElement>) {
    event.preventDefault();
    const canvas = canvasRef.current;
    const position = point(event);
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !position) return;
    drawing.current = true;
    strokeHasInk.current = false;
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
    if (!context || !position) return;
    context.lineTo(position.x, position.y);
    context.stroke();
    strokeHasInk.current = true;
    if (!signatureExists.current) {
      signatureExists.current = true;
      setHasSignature(true);
    }
  }

  function finishDrawing() {
    if (!drawing.current) return;
    drawing.current = false;
    const canvas = canvasRef.current;
    if (!canvas || (!strokeHasInk.current && !signatureExists.current)) {
      onChange(null);
      return;
    }
    const signature = canvas.toDataURL("image/png");
    setHasSignature(true);
    onChange(signature);
  }

  function clearSignature() {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    drawing.current = false;
    strokeHasInk.current = false;
    signatureExists.current = false;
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
          className="block h-36 w-full touch-none sm:h-40"
          onPointerDown={startDrawing}
          onPointerMove={continueDrawing}
          onPointerUp={finishDrawing}
          onPointerCancel={finishDrawing}
        />
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-xs text-[#6b7280]">Sign above using a finger or stylus.</p>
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
