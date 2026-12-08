import Fastify from "fastify";
import cors from "@fastify/cors";
import { config } from "./config";
import { ensureDatabaseTables, pool } from "./db/client";
import { ensureBucketExists } from "./storage/s3";
import { exportQueue, redisConnection } from "./queue/exportQueue";
import { registerProjectRoutes } from "./routes/projects";
import { registerUploadRoutes } from "./routes/uploads";
import { registerExportRoutes } from "./routes/exports";

async function startServer(): Promise<void> {
  const app = Fastify({
    logger: true,
    bodyLimit: 10 * 1024 * 1024, // 10MB cho ProjectJSON lớn
  });

  await app.register(cors, {
    origin: config.CORS_ORIGIN.split(",").map((s) => s.trim()),
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "video-editor-api",
    timestamp: new Date().toISOString(),
  }));

  await registerProjectRoutes(app);
  await registerUploadRoutes(app);
  await registerExportRoutes(app);

  // Khởi tạo bảng PostgreSQL & Bucket MinIO/S3 (không chặn khởi động nếu muốn debug riêng)
  try {
    await ensureDatabaseTables();
    app.log.info("PostgreSQL tables verified");
  } catch (err) {
    app.log.warn({ err }, "Could not initialize PostgreSQL tables at startup");
  }

  try {
    await ensureBucketExists();
    app.log.info({ bucket: config.S3_BUCKET }, "S3/MinIO bucket verified");
  } catch (err) {
    app.log.warn({ err }, "Could not verify S3/MinIO bucket at startup");
  }

  const shutdown = async () => {
    app.log.info("Shutting down API server...");
    await app.close();
    await exportQueue.close().catch(() => {});
    redisConnection.disconnect();
    await pool.end().catch(() => {});
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  await app.listen({ port: config.PORT, host: config.HOST });
}

void startServer();
