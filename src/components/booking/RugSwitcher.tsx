"use client";

import { useState } from "react";
import type { WizardRug } from "@/lib/wizardRugs";
import { getRugTypeLabel } from "@/data/rugTypes";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type RugSwitcherProps = {
  rugs: WizardRug[];
  activeIndex: number;
  rugName: string;
  onSelect: (index: number) => void;
  onRemove: () => void;
  disabled?: boolean;
};

export function RugSwitcher({
  rugs,
  activeIndex,
  rugName,
  onSelect,
  onRemove,
  disabled = false,
}: RugSwitcherProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingName, setPendingName] = useState(rugName);

  if (rugs.length < 2) return null;

  const openConfirm = () => {
    setPendingName(rugName);
    setConfirmOpen(true);
  };

  const confirmRemove = () => {
    setConfirmOpen(false);
    onRemove();
  };

  return (
    <div className="mb-4 rounded-[12px] border border-[#eceef1] bg-[#f7f8fa] p-3">
      <p className="mb-2 text-[13px] font-bold text-navy">
        Rug {activeIndex + 1} of {rugs.length}
      </p>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Rugs in this booking">
        {rugs.map((rug, index) => {
          const selected = index === activeIndex;
          const label = rug.type ? getRugTypeLabel(rug.type) : `Rug ${index + 1}`;
          return (
            <button
              key={rug.id}
              type="button"
              role="tab"
              aria-selected={selected}
              disabled={disabled}
              onClick={() => onSelect(index)}
              className={cn(
                "min-h-9 rounded-full border px-3 text-[12px] font-semibold",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2",
                selected
                  ? "border-navy bg-navy text-white"
                  : "border-[#d5d8de] bg-white text-navy"
              )}
            >
              {index + 1}. {label}
            </button>
          );
        })}
      </div>
      <div className="mt-3 border-t border-[#e3e7ed] pt-3">
        <button
          type="button"
          onClick={openConfirm}
          disabled={disabled}
          className="flex min-h-11 w-full items-center justify-center rounded-[10px] border border-[#f0c2c2] bg-white px-3 text-[13px] font-bold text-[#b3261e] hover:bg-[#fdecec] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64545] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Remove this rug
        </button>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent
          showCloseButton={false}
          className="max-h-[min(100dvh-2rem,36rem)] gap-4 overflow-y-auto rounded-2xl p-5 sm:max-w-md"
        >
          <DialogHeader className="space-y-1.5 text-left">
            <DialogTitle className="text-xl font-extrabold tracking-tight text-navy">
              Remove this rug?
            </DialogTitle>
            <DialogDescription className="text-[13.5px] leading-relaxed text-[#6b7280]">
              {pendingName} will be taken off this booking, including its size, colour,
              notes, and photos.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <DialogClose asChild>
              <button
                type="button"
                className="flex h-11 w-full items-center justify-center rounded-full border border-[#e3e7ed] bg-white text-[14px] font-extrabold text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2"
              >
                Keep this rug
              </button>
            </DialogClose>
            <button
              type="button"
              onClick={confirmRemove}
              className="flex h-[50px] w-full items-center justify-center rounded-full bg-[#d64545] text-[14.5px] font-extrabold text-white hover:bg-[#b33232] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64545] focus-visible:ring-offset-2"
            >
              Remove rug
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
