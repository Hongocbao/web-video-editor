import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import { Pool } from "pg";
import { ProjectJSONSchema, type ProjectJSON } from "@video-editor/schema";
import {
  buildFFmpegExportPlan,
  type ExportResolution,
} from "@video-editor/engine";
import { config, resolveDatabaseSsl } from "./config";
import { downloadObjectToFile, uploadFileToObject } from "./storage";
import { probeHasAudioStream, runNativeFFmpeg } from "./ffmpeg-runner";

const EXPORT_QUEUE_NAME = "video-export";

interface ExportJobPayload {
  jobId: string;
  project: ProjectJSON;
  resolution: ExportResolution;
  assetKeys: Record<string, string>;
  textOverlayKeys: Record<string, string>;
  outputFileName: string;
}

const pool = new Pool({
  connectionString: config.DATABASE_URL,
  ssl: resolveDatabaseSsl(config.DATABASE_URL, config.DATABASE_SSL),
  max: 5,
});

const redisConnection = new IORedis(config.REDIS_URL, {
  maxRetriesPerRequest: null,
});

async function updateJobRecord(params: {
  jobId: string;
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;
  stage: string;
  outputKey?: string | null;
  errorMessage?: string | null;
}): Promise<void> {
  await pool.query(
    `UPDATE export_jobs
     SET status = $2,
         progress = $3,
         stage = $4,
         output_key = COALESCE($5, output_key),
         error_message = $6,
         updated_at = NOW()
     WHERE id = $1`,
    [
      params.jobId,
      params.status,
      params.progress,
      params.stage,
      params.outputKey ?? null,
      params.errorMessage ?? null,
    ],
  );
}

/**
 * Chuẩn hóa project trước khi đưa vào buildFFmpegExportPlan ở worker:
 * - Gán src bằng objectKey S3 tương ứng (theo assetId hoặc src cũ) để xác định nguồn thật.
 * - Chỉ giữ các clip text đã có file overlay PNG tải lên S3/MinIO.
 */
function prepareProjectForServerRender(
  project: ProjectJSON,
  assetKeys: Record<string, string>,
  textOverlayKeys: Record<string, string>,
): ProjectJSON {
  return {
    ...project,
    tracks: project.tracks.map((track) => {
      if (track.type === "text") {
        return {
          ...track,
          clips: track.clips.filter((clip) => Boolean(textOverlayKeys[clip.id])),
        };
      }
      return {
        ...track,
        clips: track.clips.map((clip) => {
          const mappedKey =
            (clip.assetId ? assetKeys[clip.assetId] : undefined) ??
            (clip.src ? assetKeys[clip.src] : undefined);
          return mappedKey ? { ...clip, src: mappedKey } : clip;
        }),
      };
    }),
  };
}

async function processExportJob(job: Job<ExportJobPayload>): Promise<{
  outputKey: string;
  outputFileName: string;
}> {
  const { jobId, resolution, assetKeys, textOverlayKeys, outputFileName } =
    job.data;
  const parsedProject = ProjectJSONSchema.parse(job.data.project);
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), `video-export-${jobId}-`));

  const reportProgress = async (percent: number, stage: string) => {
    await job.updateProgress({ percent, stage });
    await updateJobRecord({
      jobId,
      status: "processing",
      progress: percent,
      stage,
    });
  };

  try {
    await reportProgress(8, "Đang tải các file gốc từ S3/MinIO về worker...");

    const preparedProject = prepareProjectForServerRender(
      parsedProject,
      assetKeys,
      textOverlayKeys,
    );

    const uploadedKeySet = new Set(Object.values(assetKeys));
    const hasRealSource = (src: string) => uploadedKeySet.has(src);

    // 1. Lập kế hoạch sơ bộ để biết danh sách media cần tải về workDir
    const prelimPlan = buildFFmpegExportPlan(
      preparedProject,
      { resolution, outputFileName: "output.mp4" },
      { hasRealSource },
    );

    const audioStreamMap = new Map<string, boolean>();
    for (let i = 0; i < prelimPlan.mediaFiles.length; i += 1) {
      const spec = prelimPlan.mediaFiles[i];
      const localPath = path.join(workDir, spec.virtualName);
      await downloadObjectToFile(spec.src, localPath);

      if (spec.kind === "video") {
        const hasAudio = await probeHasAudioStream(config.FFMPEG_BIN, localPath);
        audioStreamMap.set(spec.src, hasAudio);
      } else if (spec.kind === "audio") {
        audioStreamMap.set(spec.src, true);
      } else {
        audioStreamMap.set(spec.src, false);
      }

      const pct =
        8 + Math.round(((i + 1) / Math.max(1, prelimPlan.mediaFiles.length)) * 18);
      await reportProgress(
        pct,
        `Đang tải media nguồn (${i + 1}/${prelimPlan.mediaFiles.length})...`,
      );
    }

    // 2. Lập kế hoạch FFmpeg chính thức dùng lại hoàn toàn @video-editor/engine
    const finalPlan = buildFFmpegExportPlan(
      preparedProject,
      { resolution, outputFileName: "output.mp4" },
      {
        hasRealSource,
        hasAudioStream: (src) => audioStreamMap.get(src) ?? false,
      },
    );

    // 3. Tải các lớp chữ PNG overlay (nếu có)
    for (const overlaySpec of finalPlan.textOverlayFiles) {
      const key = textOverlayKeys[overlaySpec.clip.id];
      if (!key) continue;
      const localPng = path.join(workDir, overlaySpec.virtualName);
      await downloadObjectToFile(key, localPng);
    }

    await reportProgress(35, "Đang render video trên server bằng FFmpeg native...");

    // 4. Thực thi FFmpeg native
    await runNativeFFmpeg({
      ffmpegBin: config.FFMPEG_BIN,
      args: finalPlan.args,
      workDir,
      totalDurationMs: finalPlan.totalDurationMs,
      onProgress: (pct) => {
        void reportProgress(pct, `Đang render trên server (${pct}%)...`);
      },
    });

    await reportProgress(94, "Đang tải file MP4 hoàn chỉnh lên S3/MinIO...");

    const localOutputPath = path.join(workDir, finalPlan.outputFileName);
    const outputKey = `exports/${jobId}/${outputFileName}`;
    await uploadFileToObject(localOutputPath, outputKey, "video/mp4");

    await job.updateProgress({ percent: 100, stage: "Hoàn tất!" });
    await updateJobRecord({
      jobId,
      status: "completed",
      progress: 100,
      stage: "Xuất video trên server hoàn tất!",
      outputKey,
      errorMessage: null,
    });

    return { outputKey, outputFileName };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi worker không xác định";
    const maxAttempts = job.opts.attempts ?? 1;
    const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

    await updateJobRecord({
      jobId,
      status: isFinalAttempt ? "failed" : "queued",
      progress: isFinalAttempt ? 0 : 10,
      stage: isFinalAttempt
        ? "Render thất bại sau khi đã thử lại."
        : `Đang thử lại lần ${job.attemptsMade + 1}/${maxAttempts}...`,
      errorMessage: message,
    });

    throw err;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

const worker = new Worker<ExportJobPayload>(EXPORT_QUEUE_NAME, processExportJob, {
  connection: redisConnection,
  concurrency: config.WORKER_CONCURRENCY,
});

worker.on("ready", () => {
  console.log(
    `[video-editor-worker] Listening on queue "${EXPORT_QUEUE_NAME}" (concurrency=${config.WORKER_CONCURRENCY})`,
  );
});

worker.on("completed", (job) => {
  console.log(`[video-editor-worker] Completed job ${job.id}`);
});

worker.on("failed", (job, err) => {
  console.error(`[video-editor-worker] Failed job ${job?.id}:`, err.message);
});

const shutdown = async () => {
  console.log("[video-editor-worker] Shutting down...");
  await worker.close();
  redisConnection.disconnect();
  await pool.end().catch(() => {});
  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
