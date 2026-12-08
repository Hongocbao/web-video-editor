import {
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type { ProjectJSON } from "@video-editor/schema";

export const projects = pgTable("projects", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  name: text("name").notNull(),
  projectJson: jsonb("project_json").$type<ProjectJSON>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const exportJobs = pgTable("export_jobs", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  projectId: text("project_id").notNull(),
  resolution: text("resolution").notNull(),
  status: text("status").notNull().default("queued"),
  progress: integer("progress").notNull().default(0),
  stage: text("stage").notNull().default("Đang chờ trong hàng đợi..."),
  outputKey: text("output_key"),
  outputFileName: text("output_file_name"),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type ProjectRow = typeof projects.$inferSelect;
export type ExportJobRow = typeof exportJobs.$inferSelect;
