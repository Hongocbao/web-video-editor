"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  CloudUpload,
  CopyPlus,
  FolderOpen,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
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
  EDITOR_MEDIA_BUCKET,
  deleteCloudProject,
  listCloudProjects,
  loadCloudProject,
  renameCloudProject,
  saveCloudProject,
  type CloudProjectSummary,
  type CloudSaveProgress,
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
  const setProjectName = useProjectStore((s) => s.setProjectName);

  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [isSubmittingGoogle, setIsSubmittingGoogle] = useState(false);

  const [cloudProjects, setCloudProjects] = useState<CloudProjectSummary[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<CloudSaveProgress | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [isSubmittingRename, setIsSubmittingRename] = useState(false);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const configured = isSupabaseConfigured();

  const handleClose = useCallback(() => {
    setStatusMessage(null);
    setErrorMessage(null);
    setSaveProgress(null);
    setRenamingId(null);
    onClose();
  }, [onClose]);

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
      if (e.key === "Escape" && !isSaving) handleClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, isSaving, handleClose]);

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
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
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

  const handleGoogleSignIn = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    setIsSubmittingGoogle(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) throw error;
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Không thể khởi chạy đăng nhập Google (hãy bật Google Provider trong Supabase Authentication).",
      );
      setIsSubmittingGoogle(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    setCloudProjects([]);
    setRenamingId(null);
    setStatusMessage("Đã đăng xuất. Bạn vẫn tiếp tục chỉnh sửa & lưu nháp local bình thường.");
    setErrorMessage(null);
  };

  const handleSaveCloud = async (asNewCopy = false) => {
    setIsSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    setSaveProgress(null);

    try {
      const result = await saveCloudProject(project, {
        asNewCopy,
        onProgress: (update) => setSaveProgress(update),
      });

      const mediaNote =
        result.uploadedMediaCount > 0
          ? ` (đã upload ${result.uploadedMediaCount} file media lên bucket "${EDITOR_MEDIA_BUCKET}")`
          : "";
      setStatusMessage(
        `Đã lưu "${project.name}" lên Supabase Cloud${mediaNote}!`,
      );
      await refreshList();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Lưu dự án lên Supabase thất bại.",
      );
    } finally {
      setIsSaving(false);
      setSaveProgress(null);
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
      handleClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Mở dự án từ Supabase thất bại.",
      );
    } finally {
      setOpeningId(null);
    }
  };

  const startRename = (item: CloudProjectSummary) => {
    setRenamingId(item.id);
    setRenameDraft(item.name);
    setErrorMessage(null);
  };

  const commitRename = async (projectId: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }

    setIsSubmittingRename(true);
    setErrorMessage(null);
    try {
      const updated = await renameCloudProject(projectId, trimmed);
      setCloudProjects((prev) =>
        prev.map((item) => (item.id === projectId ? updated : item)),
      );
      if (project.id === projectId) {
        setProjectName(trimmed);
      }
      setRenamingId(null);
      setStatusMessage(`Đã đổi tên dự án thành "${trimmed}".`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Đổi tên dự án thất bại.",
      );
    } finally {
      setIsSubmittingRename(false);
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
      setStatusMessage(`Đã xóa dự án "${item.name}" khỏi Cloud.`);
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
      onClick={() => {
        if (!isSaving) handleClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-[#18181b] p-5 shadow-2xl shadow-black/70"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
              <Cloud className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="supabase-modal-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {user
                  ? "Dự án của tôi trên Cloud"
                  : "Đăng nhập để dùng Supabase Cloud"}
              </h2>
              <p className="text-xs text-zinc-400">
                {user
                  ? `Đồng bộ ProjectJSON & media vào bucket ${EDITOR_MEDIA_BUCKET}`
                  : "Chưa đăng nhập vẫn dựng & lưu nháp local (IndexedDB) bình thường"}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleClose}
            aria-label="Đóng hộp thoại Supabase Cloud"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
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
            /* Form Đăng nhập / Đăng ký (Email + Mật khẩu & Google OAuth) */
            <div className="space-y-4">
              <button
                type="button"
                disabled={isSubmittingGoogle || isSubmittingAuth}
                onClick={() => void handleGoogleSignIn()}
                className="flex h-10 w-full items-center justify-center gap-2.5 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-xs font-medium text-zinc-100 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
              >
                {isSubmittingGoogle ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    aria-hidden="true"
                  >
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                    />
                    <path
                      fill="#34A853"
                      d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                    />
                  </svg>
                )}
                <span>Tiếp tục với Google</span>
              </button>

              <div className="relative flex items-center justify-center">
                <div className="h-px w-full bg-zinc-800" />
                <span className="absolute bg-[#18181b] px-2.5 text-[11px] text-zinc-500">
                  hoặc dùng Email / Mật khẩu
                </span>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-3">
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
                  disabled={isSubmittingAuth || isSubmittingGoogle}
                  className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isSubmittingAuth && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>
                    {authMode === "signin"
                      ? "Đăng nhập bằng Email"
                      : "Tạo tài khoản mới"}
                  </span>
                </button>
              </form>
            </div>
          ) : (
            /* Đã đăng nhập: Lưu dự án + Danh sách "Dự án của tôi trên Cloud" */
            <div className="space-y-4">
              {/* Thanh tài khoản */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#141417] px-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="block text-[10px] text-zinc-500">
                    Tài khoản đang kết nối
                  </span>
                  <span className="block truncate font-medium text-emerald-300">
                    {user.email}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSignOut}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-40"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Đăng xuất</span>
                </button>
              </div>

              {/* Lưu dự án hiện tại lên Cloud */}
              <div className="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 text-xs">
                    <p className="truncate font-semibold text-zinc-100">
                      {project.name}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      ID: <span className="font-mono">{project.id}</span> ·{" "}
                      {project.aspectRatio}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveCloud(true)}
                      title="Lưu thành một dự án mới độc lập trên Cloud"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-zinc-900/80 px-2.5 py-2 text-xs font-medium text-emerald-200 transition-colors hover:bg-zinc-800 disabled:opacity-50"
                    >
                      <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Lưu bản mới</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveCloud(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {isSaving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{isSaving ? "Đang đồng bộ..." : "Lưu lên Cloud"}</span>
                    </button>
                  </div>
                </div>

                {saveProgress && (
                  <div className="flex items-center gap-2 rounded-lg bg-black/35 px-2.5 py-1.5 text-[11px] text-emerald-200">
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
                    <span className="truncate">{saveProgress.message}</span>
                  </div>
                )}
              </div>

              {/* Danh sách "Dự án của tôi trên Cloud" (Mở / Đổi tên / Xóa) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-300">
                    Dự án đã lưu ({cloudProjects.length})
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
                    Chưa có dự án nào trên Cloud. Bấm <strong>Lưu lên Cloud</strong> ở trên để đồng bộ dự án đầu tiên.
                  </div>
                ) : (
                  <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                    {cloudProjects.map((item) => {
                      const isRenamingThis = renamingId === item.id;
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#141417] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            {isRenamingThis ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      void commitRename(item.id);
                                    } else if (e.key === "Escape") {
                                      setRenamingId(null);
                                    }
                                  }}
                                  autoFocus
                                  aria-label="Nhập tên mới cho dự án"
                                  className="h-7 flex-1 rounded-md border border-emerald-500/60 bg-zinc-950 px-2 text-xs text-zinc-100 outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={isSubmittingRename}
                                  onClick={() => void commitRename(item.id)}
                                  aria-label="Lưu tên mới"
                                  className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-500 text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                                >
                                  {isSubmittingRename ? (
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRenamingId(null)}
                                  aria-label="Hủy đổi tên"
                                  className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <p className="truncate font-medium text-zinc-100">
                                  {item.name}
                                </p>
                                <p className="text-[10px] text-zinc-500">
                                  Cập nhật:{" "}
                                  {new Date(item.updatedAt).toLocaleString("vi-VN")}
                                </p>
                              </>
                            )}
                          </div>

                          {!isRenamingThis && (
                            <div className="flex shrink-0 items-center gap-1">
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
                                onClick={() => startRename(item)}
                                title="Đổi tên dự án"
                                aria-label={`Đổi tên dự án ${item.name}`}
                                className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>

                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => void handleDeleteCloudProject(item)}
                                title="Xóa dự án khỏi Cloud"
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
                          )}
                        </div>
                      );
                    })}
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
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                aria-hidden="true"
              />
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
