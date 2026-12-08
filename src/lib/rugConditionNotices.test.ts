import { describe, expect, it } from "vitest";
import { RUG_CONDITION_NOTICES } from "@/lib/rugConditionNotices";

describe("RUG_CONDITION_NOTICES", () => {
  it("keeps the collection-book wording", () => {
    expect(RUG_CONDITION_NOTICES.map((notice) => notice.text)).toEqual([
      "Please note some stains are permanently ingrained on certain surface types and will be communicated to the client.",
      "All rugs will be inspected before cleaning for any damage or wear and tear.",
    ]);
  });
});
