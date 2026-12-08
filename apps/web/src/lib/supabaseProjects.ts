"use client";

import {
  ProjectJSONSchema,
  type ProjectJSON,
} from "@video-editor/schema";
import { browserMediaCache, isMockMediaSrc } from "@video-editor/engine";
import { getSupabaseClient } from "./supabaseClient";

const MEDIA_BUCKET = "video-media";
const STORAGE_PREFIX = "supabase://video-media/";

export interface CloudProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  createdAt: string;
}

function sanitizeFileName(raw: string): string {
  return (
    raw
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "media"
  );
}

function formatSupabaseError(error: { code?: string; message?: string }): string {
  const msg = error.message || "Lỗi Supabase không xác định";
  if (
    error.code === "42P01" ||
    msg.includes("Could not find the table") ||
    msg.includes("relation \"public.projects\" does not exist")
  ) {
    return "Chưa tạo bảng `public.projects` trên Supabase. Hãy mở Supabase Dashboard -> SQL Editor và chạy file `supabase/schema.sql`.";
  }
  return msg;
}

/**
 * Lấy danh sách dự án của người dùng đang đăng nhập trên Supabase.
 */
export async function listCloudProjects(): Promise<CloudProjectSummary[]> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Chưa cấu hình biến môi trường Supabase.");
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    throw new Error("Vui lòng đăng nhập để xem dự án trên Cloud.");
  }

  const { data, error } = await supabase
    .from("projects")
    .select("id, name, created_at, updated_at")
    .eq("user_id", userData.user.id)
    .order("updated_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(formatSupabaseError(error));
  }

  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

/**
 * Lưu ProjectJSON lên Supabase Database (kèm tự động upload media cục bộ lên Storage bucket nếu có).
 */
export async function saveCloudProject(
  project: ProjectJSON,
): Promise<{ uploadedMediaCount: number; storageWarning: string | null }> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Chưa cấu hình biến môi trường Supabase.");
  }

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) {
    throw new Error("Vui lòng đăng nhập Supabase trước khi lưu lên Cloud.");
  }

  const validated = ProjectJSONSchema.parse(project);
  const srcRemap = new Map<string, string>();
  let uploadedMediaCount = 0;
  let storageWarning: string | null = null;

  // Đồng bộ file cục bộ lên Supabase Storage (best-effort — không làm hỏng lưu JSON nếu chưa tạo bucket)
  for (const asset of validated.assets) {
    if (isMockMediaSrc(asset.src) || asset.src.startsWith(STORAGE_PREFIX)) {
      continue;
    }
    const localFile = browserMediaCache.getFile(asset.src);
    if (!localFile) continue;

    const storagePath = `${user.id}/${validated.id}/${asset.id}_${sanitizeFileName(localFile.name)}`;
    const { error: uploadErr } = await supabase.storage
      .from(MEDIA_BUCKET)
      .upload(storagePath, localFile, {
        upsert: true,
        contentType: localFile.type || "application/octet-stream",
      });

    if (uploadErr) {
      storageWarning =
        "Đã lưu cấu trúc dự án (ProjectJSON), nhưng chưa upload được file media lên Storage (kiểm tra bucket `video-media` trong supabase/schema.sql).";
    } else {
      uploadedMediaCount += 1;
      srcRemap.set(asset.id, `${STORAGE_PREFIX}${storagePath}`);
    }
  }

  const cloudProject: ProjectJSON = {
    ...validated,
    assets: validated.assets.map((asset) => {
      const cloudSrc = srcRemap.get(asset.id);
      return cloudSrc ? { ...asset, src: cloudSrc } : asset;
    }),
    tracks: validated.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        const cloudSrc = clip.assetId ? srcRemap.get(clip.assetId) : undefined;
        return cloudSrc ? { ...clip, src: cloudSrc } : clip;
      }),
    })),
  };

  const now = new Date().toISOString();
  const { error } = await supabase.from("projects").upsert(
    {
      id: cloudProject.id,
      user_id: user.id,
      name: cloudProject.name,
      project_json: cloudProject,
      updated_at: now,
    },
    { onConflict: "id" },
  );

  if (error) {
    throw new Error(formatSupabaseError(error));
  }

  return { uploadedMediaCount, storageWarning };
}

/**
 * Tải ProjectJSON từ Supabase về trình duyệt và cấp lại Signed URL / Blob cục bộ cho các file trên Storage.
 */
export async function loadCloudProject(projectId: string): Promise<ProjectJSON> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Chưa cấu hình biến môi trường Supabase.");
  }

  const { data, error } = await supabase
    .from("projects")
    .select("project_json")
    .eq("id", projectId)
    .single();

  if (error || !data?.project_json) {
    throw new Error(
      error ? formatSupabaseError(error) : "Không tìm thấy dữ liệu dự án.",
    );
  }

  const rawProject = ProjectJSONSchema.parse(data.project_json);
  const resolvedSrcByAssetId = new Map<string, string>();

  // Tải về dạng Blob cục bộ để tương thích tuyệt đối với COOP/COEP + Canvas + FFmpeg.wasm
  for (const asset of rawProject.assets) {
    if (!asset.src.startsWith(STORAGE_PREFIX)) continue;
    const storagePath = asset.src.slice(STORAGE_PREFIX.length);
    const { data: blobData, error: dlErr } = await supabase.storage
      .from(MEDIA_BUCKET)
      .download(storagePath);

    if (!dlErr && blobData) {
      const file = new File([blobData], asset.name, {
        type: blobData.type || "application/octet-stream",
      });
      const objectUrl = URL.createObjectURL(file);
      const restoredAsset = { ...asset, src: objectUrl };
      browserMediaCache.registerImportedFile(
        restoredAsset,
        file,
        objectUrl,
        asset.type === "image" ? objectUrl : undefined,
      );
      resolvedSrcByAssetId.set(asset.id, objectUrl);
    }
  }

  const restoredProject: ProjectJSON = {
    ...rawProject,
    assets: rawProject.assets.map((asset) => {
      const fresh = resolvedSrcByAssetId.get(asset.id);
      return fresh ? { ...asset, src: fresh } : asset;
    }),
    tracks: rawProject.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        const fresh = clip.assetId
          ? resolvedSrcByAssetId.get(clip.assetId)
          : undefined;
        return fresh ? { ...clip, src: fresh } : clip;
      }),
    })),
  };

  return ProjectJSONSchema.parse(restoredProject);
}

/** Xóa một dự án đã lưu trên Supabase Cloud. */
export async function deleteCloudProject(projectId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Chưa cấu hình biến môi trường Supabase.");
  }

  const { error } = await supabase
    .from("projects")
    .delete()
    .eq("id", projectId);

  if (error) {
    throw new Error(formatSupabaseError(error));
  }
}
