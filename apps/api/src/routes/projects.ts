import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { ProjectJSONSchema } from "@video-editor/schema";
import { db } from "../db/client";
import { projects } from "../db/schema";

export async function registerProjectRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/projects — Danh sách project đã lưu trên PostgreSQL
  app.get("/api/projects", async () => {
    const rows = await db
      .select({
        id: projects.id,
        name: projects.name,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .orderBy(desc(projects.updatedAt))
      .limit(50);

    return { projects: rows };
  });

  // GET /api/projects/:id — Lấy chi tiết ProjectJSON
  app.get<{ Params: { id: string } }>("/api/projects/:id", async (req, reply) => {
    const [row] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, req.params.id))
      .limit(1);

    if (!row) {
      return reply.status(404).send({ error: "Không tìm thấy dự án" });
    }

    return {
      id: row.id,
      name: row.name,
      project: row.projectJson,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });

  // POST /api/projects — Tạo mới hoặc lưu ProjectJSON
  app.post("/api/projects", async (req, reply) => {
    const parsed = ProjectJSONSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "ProjectJSON không hợp lệ",
        details: parsed.error.issues,
      });
    }

    const project = parsed.data;
    const now = new Date();

    await db
      .insert(projects)
      .values({
        id: project.id,
        name: project.name,
        projectJson: project,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: projects.id,
        set: {
          name: project.name,
          projectJson: project,
          updatedAt: now,
        },
      });

    return reply.status(201).send({
      id: project.id,
      name: project.name,
      project,
      updatedAt: now,
    });
  });

  // PUT /api/projects/:id — Cập nhật ProjectJSON theo id
  app.put<{ Params: { id: string } }>("/api/projects/:id", async (req, reply) => {
    const bodyObj =
      req.body && typeof req.body === "object"
        ? { ...(req.body as Record<string, unknown>), id: req.params.id }
        : req.body;

    const parsed = ProjectJSONSchema.safeParse(bodyObj);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "ProjectJSON không hợp lệ",
        details: parsed.error.issues,
      });
    }

    const project = parsed.data;
    const now = new Date();

    const updated = await db
      .update(projects)
      .set({
        name: project.name,
        projectJson: project,
        updatedAt: now,
      })
      .where(eq(projects.id, req.params.id))
      .returning({ id: projects.id });

    if (updated.length === 0) {
      await db.insert(projects).values({
        id: project.id,
        name: project.name,
        projectJson: project,
        createdAt: now,
        updatedAt: now,
      });
    }

    return reply.status(200).send({
      id: project.id,
      name: project.name,
      project,
      updatedAt: now,
    });
  });
}
