import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { config } from "../config";

function createS3Client(endpoint: string): S3Client {
  return new S3Client({
    region: config.S3_REGION,
    endpoint,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
    },
  });
}

// Client nội bộ (API -> MinIO/S3) và client ký URL cho trình duyệt truy cập
const internalS3 = createS3Client(config.S3_ENDPOINT);
const presignS3 = createS3Client(
  config.S3_PUBLIC_ENDPOINT || config.S3_ENDPOINT,
);

export function sanitizeSegment(raw: string): string {
  return (
    raw
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "file"
  );
}

export async function ensureBucketExists(): Promise<void> {
  try {
    await internalS3.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }));
  } catch {
    await internalS3.send(new CreateBucketCommand({ Bucket: config.S3_BUCKET }));
  }
}

export async function createPresignedUploadUrl(params: {
  objectKey: string;
  contentType: string;
  expiresInSec?: number;
}): Promise<{ uploadUrl: string; objectKey: string; expiresIn: number }> {
  const expiresIn = params.expiresInSec ?? 900;
  const command = new PutObjectCommand({
    Bucket: config.S3_BUCKET,
    Key: params.objectKey,
    ContentType: params.contentType,
  });

  const uploadUrl = await getSignedUrl(presignS3, command, { expiresIn });
  return {
    uploadUrl,
    objectKey: params.objectKey,
    expiresIn,
  };
}

export async function createPresignedDownloadUrl(params: {
  objectKey: string;
  downloadFileName?: string;
  expiresInSec?: number;
}): Promise<string> {
  const expiresIn = params.expiresInSec ?? 3600;
  const safeName = params.downloadFileName
    ? sanitizeSegment(params.downloadFileName)
    : undefined;

  const command = new GetObjectCommand({
    Bucket: config.S3_BUCKET,
    Key: params.objectKey,
    ...(safeName
      ? { ResponseContentDisposition: `attachment; filename="${safeName}"` }
      : {}),
  });

  return getSignedUrl(presignS3, command, { expiresIn });
}
