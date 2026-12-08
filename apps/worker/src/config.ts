import path from "node:path";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();
loadEnv({ path: path.resolve(process.cwd(), "../../.env") });

const WorkerEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default("postgresql://postgres:postgres@localhost:5432/video_editor"),
  DATABASE_SSL: z.enum(["true", "false", "auto"]).default("auto"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("video-editor"),
  S3_ACCESS_KEY_ID: z.string().default("minioadmin"),
  S3_SECRET_ACCESS_KEY: z.string().default("minioadmin"),
  S3_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  FFMPEG_BIN: z.string().default("ffmpeg"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
});

export type WorkerConfig = z.infer<typeof WorkerEnvSchema>;

export const config: WorkerConfig = WorkerEnvSchema.parse(process.env);

export function resolveDatabaseSsl(
  databaseUrl: string,
  mode: "true" | "false" | "auto",
): false | { rejectUnauthorized: false } {
  if (mode === "true") return { rejectUnauthorized: false };
  if (mode === "false") return false;

  const lower = databaseUrl.toLowerCase();
  const isRemoteManagedPg =
    lower.includes("supabase.co") ||
    lower.includes("supabase.com") ||
    lower.includes("sslmode=require") ||
    lower.includes("neon.tech");

  return isRemoteManagedPg ? { rejectUnauthorized: false } : false;
}
