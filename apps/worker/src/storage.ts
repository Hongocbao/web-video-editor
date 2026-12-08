import fs from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { config } from "./config";

export const s3Client = new S3Client({
  region: config.S3_REGION,
  endpoint: config.S3_ENDPOINT,
  forcePathStyle: config.S3_FORCE_PATH_STYLE,
  credentials: {
    accessKeyId: config.S3_ACCESS_KEY_ID,
    secretAccessKey: config.S3_SECRET_ACCESS_KEY,
  },
});

export async function downloadObjectToFile(
  objectKey: string,
  destPath: string,
): Promise<void> {
  const response = await s3Client.send(
    new GetObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: objectKey,
    }),
  );

  if (!response.Body) {
    throw new Error(`Object "${objectKey}" không có nội dung`);
  }

  const writeStream = fs.createWriteStream(destPath);
  if (response.Body instanceof Readable) {
    await pipeline(response.Body, writeStream);
    return;
  }

  const bytes = await response.Body.transformToByteArray();
  await fs.promises.writeFile(destPath, bytes);
}

export async function uploadFileToObject(
  filePath: string,
  objectKey: string,
  contentType = "video/mp4",
): Promise<void> {
  const fileStream = fs.createReadStream(filePath);
  await s3Client.send(
    new PutObjectCommand({
      Bucket: config.S3_BUCKET,
      Key: objectKey,
      Body: fileStream,
      ContentType: contentType,
    }),
  );
}
