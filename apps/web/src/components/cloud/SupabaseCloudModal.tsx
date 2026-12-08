"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudUpload,
  FolderOpen,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { browserMediaCache } from "@video-editor/engine";
import { useProjectStore } from "@/stores";
import {
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabaseClient";
import {
  deleteCloudProject,
  listCloudProjects,
  loadCloudProject,
  saveCloudProject,
  type CloudProjectSummary,
} from "@/lib/supabaseProjects";

interface SupabaseCloudModalProps {
  open: boolean;
  user: User | null;
  onClose: () => void;
}

export function SupabaseCloudModal({
  open,
  user,
  onClose,
}: SupabaseCloudModalProps) {
  const project = useProjectStore((s) => s.project);
  const loadProject = useProjectStore((s) => s.loadProject);

  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

  const [cloudProjects, setCloudProjects] = useState<CloudProjectSummary[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const configured = isSupabaseConfigured();

  const refreshList = useCallback(async () => {
    if (!user) return;
    setIsLoadingList(true);
    setErrorMessage(null);
    try {
      const items = await listCloudProjects();
      setCloudProjects(items);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Không tải được danh sách dự án.",
      );
    } finally {
      setIsLoadingList(false);
    }
  }, [user]);

  const handleClose = useCallback(() => {
    setStatusMessage(null);
    setErrorMessage(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;

    void listCloudProjects()
      .then((items) => {
        if (!cancelled) {
          setCloudProjects(items);
          setErrorMessage(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "Không tải được danh sách dự án.",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, handleClose]);

  if (!open) return null;

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setIsSubmittingAuth(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (authMode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (data.session) {
          setStatusMessage("Đăng ký và đăng nhập thành công!");
        } else {
          setStatusMessage(
            "Đăng ký thành công! Vui lòng kiểm tra email để xác nhận tài khoản rồi đăng nhập.",
          );
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        setStatusMessage("Đăng nhập Supabase thành công!");
      }
      setPassword("");
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Xác thực Supabase thất bại.",
      );
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    setCloudProjects([]);
    setStatusMessage("Đã đăng xuất khỏi Supabase.");
    setErrorMessage(null);
  };

  const handleSaveCurrent = async () => {
    setIsSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await saveCloudProject(project);
      const mediaNote =
        result.uploadedMediaCount > 0
          ? ` (đã đồng bộ ${result.uploadedMediaCount} file media lên Storage)`
          : "";
      setStatusMessage(
        result.storageWarning ?? `Đã lưu "${project.name}" lên Supabase Cloud${mediaNote}!`,
      );
      await refreshList();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Lưu dự án lên Supabase thất bại.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenCloudProject = async (projectId: string) => {
    setOpeningId(projectId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      useProjectStore.getState().setIsPlaying(false);
      browserMediaCache.pauseAll();
      const loaded = await loadCloudProject(projectId);
      loadProject(loaded);
      setStatusMessage(`Đã mở dự án "${loaded.name}" từ Supabase Cloud!`);
      handleClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Mở dự án từ Supabase thất bại.",
      );
    } finally {
      setOpeningId(null);
    }
  };

  const handleDeleteCloudProject = async (item: CloudProjectSummary) => {
    const ok = window.confirm(`Xóa dự án "${item.name}" trên Supabase Cloud?`);
    if (!ok) return;

    setDeletingId(item.id);
    setErrorMessage(null);
    try {
      await deleteCloudProject(item.id);
      setCloudProjects((prev) => prev.filter((p) => p.id !== item.id));
      setStatusMessage(`Đã xóa dự án "${item.name}" trên Cloud.`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Xóa dự án thất bại.",
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="supabase-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-[#18181b] p-5 shadow-2xl shadow-black/70"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              <Cloud className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="supabase-modal-title"
                className="text-sm font-semibold text-zinc-100"
              >
                Supabase Cloud &amp; Tài khoản
              </h2>
              <p className="text-xs text-zinc-400">
                Đồng bộ dự án và media giữa các thiết bị
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Đóng hộp thoại Supabase Cloud"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="mt-4 space-y-4">
          {!configured ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
              Chưa cấu hình{" "}
              <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> và{" "}
              <code className="font-mono">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>{" "}
              trong <code className="font-mono">apps/web/.env.local</code>.
            </div>
          ) : !user ? (
            /* Form Đăng nhập / Đăng ký */
            <form onSubmit={handleAuthSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-800 bg-[#141417] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signin");
                    setErrorMessage(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors ${
                    authMode === "signin"
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Đăng nhập</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    setErrorMessage(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors ${
                    authMode === "signup"
                      ? "bg-zinc-800 text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Đăng ký</span>
                </button>
              </div>

              <div className="space-y-2.5">
                <label className="block space-y-1 text-xs">
                  <span className="text-zinc-300">Email</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs text-zinc-100 outline-none focus:border-emerald-400"
                  />
                </label>

                <label className="block space-y-1 text-xs">
                  <span className="text-zinc-300">Mật khẩu</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tối thiểu 6 ký tự"
                    className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs text-zinc-100 outline-none focus:border-emerald-400"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={isSubmittingAuth}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
              >
                {isSubmittingAuth && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                )}
                <span>
                  {authMode === "signin" ? "Đăng nhập Supabase" : "Tạo tài khoản mới"}
                </span>
              </button>
            </form>
          ) : (
            /* Đã đăng nhập: Lưu & Quản lý dự án trên Cloud */
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#141417] px-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="block text-[10px] text-zinc-500">
                    Đang đăng nhập
                  </span>
                  <span className="block truncate font-medium text-emerald-300">
                    {user.email}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Đăng xuất</span>
                </button>
              </div>

              {/* Lưu dự án hiện tại */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <div className="min-w-0 text-xs">
                  <p className="truncate font-semibold text-zinc-100">
                    {project.name}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    ID: <span className="font-mono">{project.id}</span> ·{" "}
                    {project.aspectRatio}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveCurrent}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isSaving ? "Đang lưu..." : "Lưu lên Cloud"}</span>
                </button>
              </div>

              {/* Danh sách dự án đã lưu trên Supabase */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-300">
                    Dự án của bạn trên Supabase ({cloudProjects.length})
                  </span>
                  <button
                    type="button"
                    disabled={isLoadingList}
                    onClick={() => void refreshList()}
                    aria-label="Làm mới danh sách dự án"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isLoadingList ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>Làm mới</span>
                  </button>
                </div>

                {isLoadingList && cloudProjects.length === 0 ? (
                  <div className="flex items-center justify-center py-6 text-xs text-zinc-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    Đang tải danh sách...
                  </div>
                ) : cloudProjects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-800 py-5 text-center text-xs text-zinc-500">
                    Chưa có dự án nào trên Supabase. Bấm <strong>Lưu lên Cloud</strong> ở trên để đồng bộ.
                  </div>
                ) : (
                  <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                    {cloudProjects.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#141417] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-100">
                            {item.name}
                          </p>
                          <p className="text-[10px] text-zinc-500">
                            Cập nhật:{" "}
                            {new Date(item.updatedAt).toLocaleString("vi-VN")}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={openingId === item.id}
                            onClick={() => void handleOpenCloudProject(item.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
                          >
                            {openingId === item.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <FolderOpen className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>Mở</span>
                          </button>

                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => void handleDeleteCloudProject(item)}
                            aria-label={`Xóa dự án ${item.name}`}
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-800 text-zinc-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50"
                          >
                            {deletingId === item.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
