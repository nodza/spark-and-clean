import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  BOOKING_SIGNATURE_GET_TTL_SECONDS,
  buildBookingSignatureKey,
  isBookingSignatureKey,
} from "@/lib/bookingSignatures";
import { readS3Settings } from "@/lib/s3RugPhotos";
import {
  createLocalBookingSignatureUrl,
  deleteLocalBookingSignature,
  saveLocalBookingSignature,
} from "@/lib/localBookingSignatures";

let client: S3Client | null = null;

function s3Client(): { client: S3Client; bucket: string } {
  const settings = readS3Settings();
  if (!client) {
    client = new S3Client({
      region: settings.region,
      credentials: {
        accessKeyId: settings.accessKeyId,
        secretAccessKey: settings.secretAccessKey,
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  return { client, bucket: settings.bucket };
}

function s3ClientOrDevelopmentFallback():
  | { client: S3Client; bucket: string }
  | null {
  try {
    return s3Client();
  } catch (err) {
    if (
      process.env.NODE_ENV !== "production" &&
      err instanceof Error &&
      err.message === "S3 is not configured"
    ) {
      return null;
    }
    throw err;
  }
}

export async function saveBookingSignature(image: Buffer): Promise<string> {
  const target = s3ClientOrDevelopmentFallback();
  const key = buildBookingSignatureKey();
  if (!target) {
    await saveLocalBookingSignature(key, image);
    return key;
  }
  const { client: s3, bucket } = target;
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: image,
      ContentType: "image/png",
    })
  );
  return key;
}

export async function deleteBookingSignature(key: string): Promise<void> {
  if (!isBookingSignatureKey(key)) {
    throw new Error("Invalid booking signature key");
  }
  const target = s3ClientOrDevelopmentFallback();
  if (!target) {
    await deleteLocalBookingSignature(key);
    return;
  }
  const { client: s3, bucket } = target;
  await s3.send(
    new DeleteObjectCommand({ Bucket: bucket, Key: key.trim() })
  );
}

export async function presignBookingSignatureGet(key: string): Promise<string> {
  if (!isBookingSignatureKey(key)) {
    throw new Error("Invalid booking signature key");
  }
  const target = s3ClientOrDevelopmentFallback();
  if (!target) {
    return createLocalBookingSignatureUrl(key);
  }
  const { client: s3, bucket } = target;
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: bucket, Key: key.trim() }),
    { expiresIn: BOOKING_SIGNATURE_GET_TTL_SECONDS }
  );
}
