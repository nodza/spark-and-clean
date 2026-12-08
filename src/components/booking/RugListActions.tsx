"use client";

import { Plus } from "lucide-react";
import { MAX_RUGS_PER_BOOKING } from "@/lib/bookingRugs";

type RugListActionsProps = {
  rugCount: number;
  disabled?: boolean;
  onAdd: () => void;
};

export function RugListActions({
  rugCount,
  disabled = false,
  onAdd,
}: RugListActionsProps) {
  const atCap = rugCount >= MAX_RUGS_PER_BOOKING;

  return (
    <div className="mt-6 border-t border-[#eceef1] pt-4">
      <button
        type="button"
        onClick={onAdd}
        disabled={disabled || atCap}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[12px] border-[1.5px] border-navy bg-white px-4 text-[14px] font-extrabold text-navy hover:bg-[#f4f6fb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-[#d5d8de] disabled:bg-[#f7f8fa] disabled:text-[#9aa0a6]"
      >
        <Plus className="size-4" aria-hidden />
        {atCap ? `Up to ${MAX_RUGS_PER_BOOKING} rugs per booking` : "Add another rug"}
      </button>
    </div>
  );
}
