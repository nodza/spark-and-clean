import { isRugPhotoKey } from "@/lib/rugPhotos";

export const COLLECTION_PHOTO_MAX = 8;

export function collectionPhotoHint(): string {
  return "If you see damage, add extra shots of the top and the bottom.";
}

/** Pull a stored key out of a key or a signed view URL. */
export function rugPhotoKeyFromView(value: string): string | null {
  const trimmed = value.trim();
  if (isRugPhotoKey(trimmed)) return trimmed;
  try {
    const path = decodeURIComponent(
      new URL(trimmed, "http://localhost").pathname
    );
    const match = path.match(
      /rug-photos\/\d{4}\/(0[1-9]|1[0-2])\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)/i
    );
    if (match && isRugPhotoKey(match[0])) return match[0];
  } catch {
    return null;
  }
  return null;
}

export function collectionPhotoKeys(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const keys: string[] = [];
  for (const item of values) {
    if (typeof item !== "string") continue;
    const key = rugPhotoKeyFromView(item);
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}
