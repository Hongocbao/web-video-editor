import path from "node:path";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

// Nạp biến môi trường từ .env cục bộ hoặc .env ở root monorepo (nếu có)
loadEnv();
loadEnv({ path: path.resolve(process.cwd(), "../../.env") });

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default("0.0.0.0"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  DATABASE_URL: z
    .string()
    .default("postgresql://postgres:postgres@localhost:5432/video_editor"),
  DATABASE_SSL: z.enum(["true", "false", "auto"]).default("auto"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  S3_PUBLIC_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().default("video-editor"),
  S3_ACCESS_KEY_ID: z.string().default("minioadmin"),
  S3_SECRET_ACCESS_KEY: z.string().default("minioadmin"),
  S3_FORCE_PATH_STYLE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
});

export type ApiConfig = z.infer<typeof EnvSchema>;

export const config: ApiConfig = EnvSchema.parse(process.env);

/**
 * Tự động bật SSL khi kết nối Supabase PostgreSQL (*.supabase.co / *.supabase.com / sslmode=require).
 */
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
