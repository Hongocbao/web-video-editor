import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  createPresignedUploadUrl,
  sanitizeSegment,
} from "../storage/s3";

const PresignUploadRequestSchema = z.object({
  projectId: z.string().min(1),
  assetId: z.string().min(1),
  fileName: z.string().min(1),
  contentType: z.string().min(1).default("application/octet-stream"),
  scope: z.enum(["upload", "overlay"]).default("upload"),
  sizeBytes: z.number().int().positive().max(2 * 1024 * 1024 * 1024).optional(),
});

export async function registerUploadRoutes(app: FastifyInstance): Promise<void> {
  // POST /api/uploads/presign — Cấp Presigned PUT URL tải file trực tiếp lên S3/MinIO
  app.post("/api/uploads/presign", async (req, reply) => {
    const parsed = PresignUploadRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Thông tin yêu cầu Presigned URL không hợp lệ",
        details: parsed.error.issues,
      });
    }

    const { projectId, assetId, fileName, contentType, scope } = parsed.data;
    const safeProject = sanitizeSegment(projectId);
    const safeAsset = sanitizeSegment(assetId);
    const safeFile = sanitizeSegment(fileName);

    const objectKey =
      scope === "overlay"
        ? `overlays/${safeProject}/${safeAsset}_${safeFile}`
        : `uploads/${safeProject}/${safeAsset}/${safeFile}`;

    const signed = await createPresignedUploadUrl({
      objectKey,
      contentType,
      expiresInSec: 900,
    });

    return reply.status(200).send(signed);
  });
}
