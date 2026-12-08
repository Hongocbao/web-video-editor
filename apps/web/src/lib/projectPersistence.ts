"use client";

import {
  ProjectJSONSchema,
  type AssetType,
  type ProjectJSON,
} from "@video-editor/schema";
import { browserMediaCache, isMockMediaSrc } from "@video-editor/engine";

const DB_NAME = "web-video-editor-db";
const DB_VERSION = 1;
const STORE_PROJECTS = "projects";
const STORE_MEDIA = "mediaBlobs";
const AUTOSAVE_KEY = "autosave";

interface StoredProjectRecord {
  key: string;
  project: ProjectJSON;
  savedAt: number;
}

interface StoredMediaRecord {
  assetId: string;
  name: string;
  type: AssetType;
  blob: Blob;
  thumbnailUrl?: string;
}

function isIndexedDBAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: "assetId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Không mở được IndexedDB"));
  });
}

function txPromise(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Lỗi giao dịch IndexedDB"));
    tx.onabort = () => reject(tx.error ?? new Error("Giao dịch IndexedDB bị hủy"));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Lỗi đọc/ghi IndexedDB"));
  });
}

/**
 * Lưu tự động ProjectJSON và các file media cục bộ vào IndexedDB.
 * Đồng thời dọn các media blob mồ côi không còn nằm trong project.assets.
 */
export async function saveDraftToIndexedDB(project: ProjectJSON): Promise<number> {
  if (!isIndexedDBAvailable()) {
    return Date.now();
  }

  const db = await openDatabase();
  const savedAt = Date.now();

  try {
    // 1. Lưu ProjectJSON
    const projectTx = db.transaction(STORE_PROJECTS, "readwrite");
    const projectStore = projectTx.objectStore(STORE_PROJECTS);
    const record: StoredProjectRecord = {
      key: AUTOSAVE_KEY,
      project,
      savedAt,
    };
    projectStore.put(record);
    await txPromise(projectTx);

    // 2. Đồng bộ mediaBlobs cho các asset cục bộ
    const mediaTx = db.transaction(STORE_MEDIA, "readwrite");
    const mediaStore = mediaTx.objectStore(STORE_MEDIA);
    const existingKeys = (await reqPromise(mediaStore.getAllKeys())) as string[];
    const activeAssetIds = new Set(project.assets.map((a) => a.id));

    for (const key of existingKeys) {
      if (!activeAssetIds.has(key)) {
        mediaStore.delete(key);
      }
    }

    for (const asset of project.assets) {
      if (isMockMediaSrc(asset.src)) continue;
      const file = browserMediaCache.getFile(asset.src);
      if (!file) continue;
      const thumbnailUrl = browserMediaCache.getThumbnail(asset.src);
      const mediaRecord: StoredMediaRecord = {
        assetId: asset.id,
        name: asset.name,
        type: asset.type,
        blob: file,
        thumbnailUrl,
      };
      mediaStore.put(mediaRecord);
    }

    await txPromise(mediaTx);
    return savedAt;
  } finally {
    db.close();
  }
}

/**
 * Khôi phục dự án đang dựng từ IndexedDB khi F5 / mở lại trang.
 * Tự động cấp lại URL.createObjectURL mới cho toàn bộ media blob cục bộ và đăng ký vào browserMediaCache.
 */
export async function restoreDraftFromIndexedDB(): Promise<{
  project: ProjectJSON;
  savedAt: number;
} | null> {
  if (!isIndexedDBAvailable()) {
    return null;
  }

  const db = await openDatabase();
  try {
    const readTx = db.transaction([STORE_PROJECTS, STORE_MEDIA], "readonly");
    const projectRecord = (await reqPromise(
      readTx.objectStore(STORE_PROJECTS).get(AUTOSAVE_KEY),
    )) as StoredProjectRecord | undefined;

    if (!projectRecord?.project) {
      return null;
    }

    const mediaRecords = (await reqPromise(
      readTx.objectStore(STORE_MEDIA).getAll(),
    )) as StoredMediaRecord[];

    // Giải phóng các object URL cũ trước khi cấp lại URL mới (tránh rò rỉ khi Strict Mode mount lại)
    browserMediaCache.dispose();

    const blobMap = new Map<string, StoredMediaRecord>();
    for (const item of mediaRecords) {
      blobMap.set(item.assetId, item);
    }

    const assetSrcRemap = new Map<string, string>();
    const remappedAssets = projectRecord.project.assets.map((asset) => {
      const savedMedia = blobMap.get(asset.id);
      if (!savedMedia) {
        return asset;
      }

      const file =
        savedMedia.blob instanceof File
          ? savedMedia.blob
          : new File([savedMedia.blob], savedMedia.name, {
              type: savedMedia.blob.type,
            });
      const freshUrl = URL.createObjectURL(file);
      const restoredAsset = {
        ...asset,
        src: freshUrl,
      };
      const thumb =
        asset.type === "image" ? freshUrl : savedMedia.thumbnailUrl;

      browserMediaCache.registerImportedFile(
        restoredAsset,
        file,
        freshUrl,
        thumb,
      );
      assetSrcRemap.set(asset.id, freshUrl);
      return restoredAsset;
    });

    const remappedTracks = projectRecord.project.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        if (clip.assetId && assetSrcRemap.has(clip.assetId)) {
          return {
            ...clip,
            src: assetSrcRemap.get(clip.assetId),
          };
        }
        return clip;
      }),
    }));

    const parsed = ProjectJSONSchema.safeParse({
      ...projectRecord.project,
      assets: remappedAssets,
      tracks: remappedTracks,
    });

    if (!parsed.success) {
      return null;
    }

    return {
      project: parsed.data,
      savedAt: projectRecord.savedAt,
    };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

/** Xóa sạch bản nháp dự án & media blob trong IndexedDB. */
export async function clearDraftFromIndexedDB(): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDatabase();
  try {
    const tx = db.transaction([STORE_PROJECTS, STORE_MEDIA], "readwrite");
    tx.objectStore(STORE_PROJECTS).clear();
    tx.objectStore(STORE_MEDIA).clear();
    await txPromise(tx);
  } finally {
    db.close();
  }
}
