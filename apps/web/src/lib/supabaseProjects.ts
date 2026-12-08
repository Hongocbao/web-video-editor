"use client";

import {
  ProjectJSONSchema,
  type ProjectJSON,
} from "@video-editor/schema";
import { browserMediaCache, isMockMediaSrc } from "@video-editor/engine";
import { getSupabaseClient } from "./supabaseClient";

export const EDITOR_MEDIA_BUCKET = "editor-media";

export interface CloudProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  createdAt: string;
}

export interface CloudSaveProgress {
  stage: "uploading-media" | "saving-project";
  current: number;
  total: number;
  message: string;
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
    msg.includes('relation "public.projects" does not exist')
  ) {
    return "Chưa tạo bảng `public.projects` trên Supabase. Hãy mở Supabase Dashboard -> SQL Editor và chạy file `supabase/schema.sql`.";
  }
  if (msg.toLowerCase().includes("bucket not found")) {
    return `Chưa tạo Storage bucket "${EDITOR_MEDIA_BUCKET}". Hãy vào Supabase Dashboard -> Storage -> New bucket đặt tên "${EDITOR_MEDIA_BUCKET}" (hoặc chạy file supabase/schema.sql).`;
  }
  return msg;
}

/**
 * Tách (bucket, objectPath) từ URL Supabase Storage thật hoặc định dạng cũ `supabase://...`
 * để tải lại file bằng SDK có xác thực (hỗ trợ cả bucket Private lẫn Public).
 */
function parseSupabaseStorageRef(
  src: string,
): { bucket: string; path: string } | null {
  if (src.startsWith("supabase://")) {
    const rest = src.slice("supabase://".length);
    const slash = rest.indexOf("/");
    if (slash > 0) {
      return { bucket: rest.slice(0, slash), path: rest.slice(slash + 1) };
    }
    return null;
  }

  const match = src.match(
    /\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\/(.+?)(?:\?.*)?$/,
  );
  if (match) {
    return {
      bucket: decodeURIComponent(match[1]),
      path: decodeURIComponent(match[2]),
    };
  }

  return null;
}

async function resolveBlobFile(
  src: string,
  fallbackName: string,
): Promise<File | null> {
  const cached = browserMediaCache.getFile(src);
  if (cached) return cached;

  if (src.startsWith("blob:")) {
    try {
      const res = await fetch(src);
      if (!res.ok) return null;
      const blob = await res.blob();
      return new File([blob], fallbackName, {
        type: blob.type || "application/octet-stream",
      });
    } catch {
      return null;
    }
  }

  return null;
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
 * Lưu ProjectJSON lên Supabase Cloud:
 * 1. Quét tất cả asset đang dùng `blob:` cục bộ và upload lên bucket `editor-media` theo `{user_id}/{project_id}/...`.
 * 2. Thay thế `src` trong `ProjectJSON` (cả assets[] và clips[]) bằng URL thật trên Supabase Storage.
 * 3. Lưu bản ghi đã sạch `blob:` vào bảng `public.projects` kèm `user_id`.
 */
export async function saveCloudProject(
  project: ProjectJSON,
  options?: {
    asNewCopy?: boolean;
    onProgress?: (update: CloudSaveProgress) => void;
  },
): Promise<{
  savedProjectId: string;
  uploadedMediaCount: number;
}> {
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
  const targetProjectId = options?.asNewCopy
    ? `proj_${crypto.randomUUID().slice(0, 10)}`
    : validated.id;

  const blobAssets = validated.assets.filter(
    (asset) => !isMockMediaSrc(asset.src) && asset.src.startsWith("blob:"),
  );

  const assetUrlRemap = new Map<string, string>();
  const oldSrcUrlRemap = new Map<string, string>();
  let uploadedMediaCount = 0;

  for (let i = 0; i < blobAssets.length; i += 1) {
    const asset = blobAssets[i];
    options?.onProgress?.({
      stage: "uploading-media",
      current: i + 1,
      total: blobAssets.length,
      message: `Đang upload media lên ${EDITOR_MEDIA_BUCKET} (${i + 1}/${blobAssets.length}): ${asset.name}`,
    });

    const file = await resolveBlobFile(asset.src, asset.name);
    if (!file) {
      throw new Error(
        `Không tìm thấy dữ liệu file cục bộ của "${asset.name}" để upload lên Cloud.`,
      );
    }

    const storagePath = `${user.id}/${targetProjectId}/${asset.id}_${sanitizeFileName(file.name)}`;
    const { error: uploadErr } = await supabase.storage
      .from(EDITOR_MEDIA_BUCKET)
      .upload(storagePath, file, {
        upsert: true,
        contentType: file.type || "application/octet-stream",
      });

    if (uploadErr) {
      throw new Error(formatSupabaseError(uploadErr));
    }

    const { data: urlData } = supabase.storage
      .from(EDITOR_MEDIA_BUCKET)
      .getPublicUrl(storagePath);

    const cloudUrl = urlData.publicUrl;
    assetUrlRemap.set(asset.id, cloudUrl);
    oldSrcUrlRemap.set(asset.src, cloudUrl);
    uploadedMediaCount += 1;
  }

  options?.onProgress?.({
    stage: "saving-project",
    current: blobAssets.length,
    total: blobAssets.length,
    message: "Đang lưu ProjectJSON vào bảng projects trên Supabase...",
  });

  const cloudProject: ProjectJSON = ProjectJSONSchema.parse({
    ...validated,
    id: targetProjectId,
    assets: validated.assets.map((asset) => {
      const cloudUrl =
        assetUrlRemap.get(asset.id) ?? oldSrcUrlRemap.get(asset.src);
      return cloudUrl ? { ...asset, src: cloudUrl } : asset;
    }),
    tracks: validated.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        const cloudUrl =
          (clip.assetId ? assetUrlRemap.get(clip.assetId) : undefined) ??
          (clip.src ? oldSrcUrlRemap.get(clip.src) : undefined);
        return cloudUrl ? { ...clip, src: cloudUrl } : clip;
      }),
    })),
  });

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

  return {
    savedProjectId: cloudProject.id,
    uploadedMediaCount,
  };
}

/**
 * Tải ProjectJSON từ Supabase về trình duyệt và tải các file trong bucket `editor-media`
 * thành Blob cục bộ cùng origin (tương thích hoàn toàn với COOP/COEP, Chroma Key & FFmpeg.wasm).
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
  const resolvedSrcByOldSrc = new Map<string, string>();

  browserMediaCache.dispose();

  for (const asset of rawProject.assets) {
    const ref = parseSupabaseStorageRef(asset.src);
    if (!ref) continue;

    const { data: blobData, error: dlErr } = await supabase.storage
      .from(ref.bucket)
      .download(ref.path);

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
      resolvedSrcByOldSrc.set(asset.src, objectUrl);
    }
  }

  const restoredProject: ProjectJSON = {
    ...rawProject,
    assets: rawProject.assets.map((asset) => {
      const fresh =
        resolvedSrcByAssetId.get(asset.id) ?? resolvedSrcByOldSrc.get(asset.src);
      return fresh ? { ...asset, src: fresh } : asset;
    }),
    tracks: rawProject.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        const fresh =
          (clip.assetId ? resolvedSrcByAssetId.get(clip.assetId) : undefined) ??
          (clip.src ? resolvedSrcByOldSrc.get(clip.src) : undefined);
        return fresh ? { ...clip, src: fresh } : clip;
      }),
    })),
  };

  return ProjectJSONSchema.parse(restoredProject);
}

/** Đổi tên một dự án đã lưu trên Supabase (cập nhật đồng bộ cả cột `name` và `project_json.name`). */
export async function renameCloudProject(
  projectId: string,
  newName: string,
): Promise<CloudProjectSummary> {
  const trimmed = newName.trim();
  if (!trimmed) {
    throw new Error("Tên dự án không được để trống.");
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error("Chưa cấu hình biến môi trường Supabase.");
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("projects")
    .select("project_json, created_at")
    .eq("id", projectId)
    .single();

  if (fetchErr || !existing?.project_json) {
    throw new Error(
      fetchErr
        ? formatSupabaseError(fetchErr)
        : "Không tìm thấy dự án cần đổi tên.",
    );
  }

  const parsed = ProjectJSONSchema.parse(existing.project_json);
  const updatedJson: ProjectJSON = {
    ...parsed,
    name: trimmed,
  };
  const now = new Date().toISOString();

  const { error: updateErr } = await supabase
    .from("projects")
    .update({
      name: trimmed,
      project_json: updatedJson,
      updated_at: now,
    })
    .eq("id", projectId);

  if (updateErr) {
    throw new Error(formatSupabaseError(updateErr));
  }

  return {
    id: projectId,
    name: trimmed,
    createdAt: String(existing.created_at),
    updatedAt: now,
  };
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
