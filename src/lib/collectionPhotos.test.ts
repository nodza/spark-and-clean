import { describe, expect, it } from "vitest";
import {
  collectionPhotoHint,
  collectionPhotoKeys,
  rugPhotoKeyFromView,
} from "./collectionPhotos";

const KEY_A = "rug-photos/2026/12/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg";
const KEY_B = "rug-photos/2026/12/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff.jpg";

describe("collection photo helpers", () => {
  it("asks for extra top and bottom shots if the rug is damaged", () => {
    expect(collectionPhotoHint()).toBe(
      "If you see damage, add extra shots of the top and the bottom."
    );
  });

  it("reads a stored key from a signed URL", () => {
    expect(rugPhotoKeyFromView(KEY_A)).toBe(KEY_A);
    expect(
      rugPhotoKeyFromView(
        `https://signed.example/bucket/${KEY_A}?X-Amz-Expires=900`
      )
    ).toBe(KEY_A);
    expect(rugPhotoKeyFromView("https://cdn.example/rug.jpg")).toBeNull();
  });

  it("keeps unique stored keys", () => {
    expect(collectionPhotoKeys([KEY_A, KEY_A, KEY_B])).toEqual([KEY_A, KEY_B]);
    expect(collectionPhotoKeys([])).toEqual([]);
  });
});
