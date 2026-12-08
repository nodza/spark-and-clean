import { RUG_CONDITION_NOTICES } from "@/lib/rugConditionNotices";
import { cn } from "@/lib/utils";

type RugConditionNoticesProps = {
  id?: string;
  /**
   * `review` sits with the booking terms.
   * `collection` is the client panel shown when the driver is ready to collect.
   */
  variant?: "review" | "collection";
  /** Collection panels repeat a heading when the parent dialog already has one. */
  showHeading?: boolean;
  className?: string;
};

export function RugConditionNotices({
  id,
  variant = "review",
  showHeading = true,
  className,
}: RugConditionNoticesProps) {
  const notes = (
    <div className={variant === "collection" ? "space-y-2.5" : "space-y-3"}>
      {RUG_CONDITION_NOTICES.map((notice, index) => (
        <p
          key={notice.id}
          className={cn(
            "font-medium text-[#32373c]",
            variant === "collection"
              ? "text-[14.5px] leading-snug"
              : "text-sm leading-relaxed",
            index > 0 && "border-t border-[#e6d39a] pt-2.5"
          )}
        >
          {notice.text}
        </p>
      ))}
    </div>
  );

  if (variant === "review") {
    return (
      <div id={id} className={className}>
        {notes}
      </div>
    );
  }

  return (
    <section
      id={id}
      className={cn(
        "min-w-0 rounded-xl border border-[#f0dc94] bg-[#fff8e1] px-3.5 py-3",
        className
      )}
    >
      {showHeading ? (
        <h2 className="mb-2 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-[#6b5200]">
          Before the client signs
        </h2>
      ) : null}
      {notes}
    </section>
  );
}
