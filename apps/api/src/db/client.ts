import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { config, resolveDatabaseSsl } from "../config";
import * as schema from "./schema";

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  ssl: resolveDatabaseSsl(config.DATABASE_URL, config.DATABASE_SSL),
  max: 10,
});

export const db = drizzle(pool, { schema });

export async function ensureDatabaseTables(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id UUID,
      name TEXT NOT NULL,
      project_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS export_jobs (
      id TEXT PRIMARY KEY,
      user_id UUID,
      project_id TEXT NOT NULL,
      resolution TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      stage TEXT NOT NULL DEFAULT 'Đang chờ trong hàng đợi...',
      output_key TEXT,
      output_file_name TEXT,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}
