/**
 * Collection-book notes the client must see before confirming a booking
 * and before signing at collection. This is the owner's wording.
 * Do not paraphrase it.
 */
export const RUG_CONDITION_NOTICES = [
  {
    id: "ingrained-stains",
    text: "Please note some stains are permanently ingrained on certain surface types and will be communicated to the client.",
  },
  {
    id: "pre-clean-inspection",
    text: "All rugs will be inspected before cleaning for any damage or wear and tear.",
  },
] as const;

export type RugConditionNoticeId = (typeof RUG_CONDITION_NOTICES)[number]["id"];
