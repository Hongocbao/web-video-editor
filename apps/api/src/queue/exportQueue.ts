import { Queue } from "bullmq";
import IORedis from "ioredis";
import type { ProjectJSON } from "@video-editor/schema";
import type { ExportResolution } from "@video-editor/engine";
import { config } from "../config";

export const EXPORT_QUEUE_NAME = "video-export";

export interface ExportJobPayload {
  jobId: string;
  project: ProjectJSON;
  resolution: ExportResolution;
  /** Map từ assetId (hoặc clip.src) sang objectKey trên S3/MinIO */
  assetKeys: Record<string, string>;
  /** Danh sách lớp chữ PNG đã render sẵn tải lên S3/MinIO */
  textOverlayKeys: Record<string, string>;
  outputFileName: string;
}

export interface ExportJobProgressData {
  percent: number;
  stage: string;
}

export const redisConnection = new IORedis(config.REDIS_URL, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

export const exportQueue = new Queue<ExportJobPayload>(EXPORT_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 3000,
    },
    removeOnComplete: 100,
    removeOnFail: 100,
  },
});

export async function enqueueExportJob(payload: ExportJobPayload): Promise<void> {
  await exportQueue.add("render-mp4", payload, {
    jobId: payload.jobId,
  });
}

export async function getQueueJobSnapshot(jobId: string): Promise<{
  state: string;
  progress: ExportJobProgressData | null;
  failedReason?: string;
} | null> {
  const job = await exportQueue.getJob(jobId);
  if (!job) return null;

  const state = await job.getState();
  const rawProgress = job.progress;
  let progress: ExportJobProgressData | null = null;

  if (typeof rawProgress === "number") {
    progress = { percent: rawProgress, stage: "Đang xử lý..." };
  } else if (
    rawProgress &&
    typeof rawProgress === "object" &&
    "percent" in rawProgress
  ) {
    const obj = rawProgress as Partial<ExportJobProgressData>;
    progress = {
      percent: typeof obj.percent === "number" ? obj.percent : 0,
      stage: typeof obj.stage === "string" ? obj.stage : "Đang render...",
    };
  }

  return {
    state,
    progress,
    failedReason: job.failedReason,
  };
}
