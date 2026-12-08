import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ProjectJSONSchema } from "@video-editor/schema";
import { db } from "../db/client";
import { exportJobs } from "../db/schema";
import {
  enqueueExportJob,
  getQueueJobSnapshot,
} from "../queue/exportQueue";
import {
  createPresignedDownloadUrl,
  sanitizeSegment,
} from "../storage/s3";

const CreateExportRequestSchema = z.object({
  project: ProjectJSONSchema,
  resolution: z.enum(["720p", "1080p", "4k"]).default("1080p"),
  assetKeys: z.record(z.string(), z.string()).default({}),
  textOverlayKeys: z.record(z.string(), z.string()).default({}),
});

export async function registerExportRoutes(app: FastifyInstance): Promise<void> {
  // POST /api/exports — Lưu bản ghi job vào PostgreSQL & đẩy job vào hàng đợi BullMQ
  app.post("/api/exports", async (req, reply) => {
    const parsed = CreateExportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Dữ liệu yêu cầu xuất video không hợp lệ",
        details: parsed.error.issues,
      });
    }

    const { project, resolution, assetKeys, textOverlayKeys } = parsed.data;
    const jobId = `exp_${crypto.randomUUID().slice(0, 12)}`;
    const safeName = sanitizeSegment(project.name).toLowerCase() || "video-export";
    const outputFileName = `${safeName}-${resolution}.mp4`;

    await db.insert(exportJobs).values({
      id: jobId,
      projectId: project.id,
      resolution,
      status: "queued",
      progress: 0,
      stage: "Đã đưa vào hàng đợi render trên server...",
      outputFileName,
    });

    await enqueueExportJob({
      jobId,
      project,
      resolution,
      assetKeys,
      textOverlayKeys,
      outputFileName,
    });

    return reply.status(202).send({
      jobId,
      status: "queued",
      progress: 0,
      stage: "Đã đưa vào hàng đợi render trên server...",
    });
  });

  // GET /api/exports/:jobId — Trả trạng thái, % tiến trình và link tải MP4 khi hoàn tất
  app.get<{ Params: { jobId: string } }>(
    "/api/exports/:jobId",
    async (req, reply) => {
      const { jobId } = req.params;
      const [row] = await db
        .select()
        .from(exportJobs)
        .where(eq(exportJobs.id, jobId))
        .limit(1);

      if (!row) {
        return reply.status(404).send({ error: "Không tìm thấy tiến trình export" });
      }

      let status = row.status;
      let progress = row.progress;
      let stage = row.stage;
      let errorMessage = row.errorMessage;

      if (status === "queued" || status === "processing") {
        const snapshot = await getQueueJobSnapshot(jobId).catch(() => null);
        if (snapshot) {
          if (snapshot.state === "active") status = "processing";
          else if (snapshot.state === "failed") {
            status = "failed";
            errorMessage = snapshot.failedReason ?? errorMessage;
          }
          if (snapshot.progress) {
            progress = Math.max(progress, snapshot.progress.percent);
            stage = snapshot.progress.stage || stage;
          }
        }
      }

      let downloadUrl: string | null = null;
      if (status === "completed" && row.outputKey) {
        downloadUrl = await createPresignedDownloadUrl({
          objectKey: row.outputKey,
          downloadFileName: row.outputFileName ?? `${jobId}.mp4`,
          expiresInSec: 3600,
        });
      }

      return reply.status(200).send({
        jobId: row.id,
        projectId: row.projectId,
        resolution: row.resolution,
        status,
        progress,
        stage,
        downloadUrl,
        outputFileName: row.outputFileName,
        error: errorMessage,
        updatedAt: row.updatedAt,
      });
    },
  );
}
