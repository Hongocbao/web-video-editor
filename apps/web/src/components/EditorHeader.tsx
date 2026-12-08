"use client";

import { useState, type KeyboardEvent } from "react";
import {
  Check,
  Cloud,
  Download,
  Film,
  Loader2,
  LogIn,
  Monitor,
  RotateCcw,
  Smartphone,
  Square,
  UserRound,
} from "lucide-react";
import type { AspectRatio } from "@video-editor/schema";
import { useProjectStore } from "@/stores";

const ASPECT_RATIO_OPTIONS: ReadonlyArray<{
  value: AspectRatio;
  label: string;
  title: string;
  Icon: typeof Monitor;
}> = [
  { value: "16:9", label: "16:9", title: "Khung ngang 16:9 (1920x1080)", Icon: Monitor },
  { value: "9:16", label: "9:16", title: "Khung dọc 9:16 (1080x1920)", Icon: Smartphone },
  { value: "1:1", label: "1:1", title: "Khung vuông 1:1 (1080x1080)", Icon: Square },
];

export type AutosaveStatus = "idle" | "saving" | "saved" | "error";

interface EditorHeaderProps {
  autosaveStatus: AutosaveStatus;
  cloudUserEmail: string | null;
  onOpenCloud: () => void;
  onResetDraft: () => void;
  onExportClick: () => void;
}

export function EditorHeader({
  autosaveStatus,
  cloudUserEmail,
  onOpenCloud,
  onResetDraft,
  onExportClick,
}: EditorHeaderProps) {
  const projectName = useProjectStore((s) => s.project.name);
  const aspectRatio = useProjectStore((s) => s.project.aspectRatio);
  const setProjectName = useProjectStore((s) => s.setProjectName);
  const setAspectRatio = useProjectStore((s) => s.setAspectRatio);

  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);

  const startEditing = () => {
    setDraftName(projectName);
    setIsEditingName(true);
  };

  const commitName = () => {
    setIsEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== projectName) {
      setProjectName(trimmed);
    }
  };

  const handleNameKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      commitName();
    } else if (e.key === "Escape") {
      setIsEditingName(false);
      setDraftName(projectName);
    }
  };

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 pb-3">
      {/* Left: Icon + Editable Project Name + Autosave badge */}
      <div className="flex items-center gap-2 min-w-0">
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-300"
          aria-hidden="true"
        >
          <Film className="h-4 w-4" />
        </span>

        {isEditingName ? (
          <input
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={handleNameKeyDown}
            autoFocus
            aria-label="Tên dự án"
            className="h-8 w-48 rounded-md border border-zinc-600 bg-zinc-900 px-2.5 text-sm font-medium text-zinc-100 outline-none focus:border-indigo-400"
          />
        ) : (
          <button
            type="button"
            onClick={startEditing}
            title="Nhấn để đổi tên dự án"
            className="truncate rounded-md px-1.5 py-1 text-left text-[15px] font-semibold text-zinc-100 transition-colors hover:bg-zinc-800/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            {projectName}
          </button>
        )}

        {autosaveStatus !== "idle" && (
          <span
            aria-live="polite"
            className="hidden sm:inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900/70 px-2 py-0.5 text-[11px] text-zinc-400"
          >
            {autosaveStatus === "saving" && (
              <>
                <Loader2 className="h-3 w-3 animate-spin text-indigo-400" aria-hidden="true" />
                <span>Đang lưu...</span>
              </>
            )}
            {autosaveStatus === "saved" && (
              <>
                <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                <span>Đã lưu nháp</span>
              </>
            )}
            {autosaveStatus === "error" && (
              <span className="text-amber-400">Chưa lưu được</span>
            )}
          </span>
        )}
      </div>

      {/* Right: Account/Auth + Cloud + Reset Draft + Aspect Ratio Selector + Export Button */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenCloud}
          title={
            cloudUserEmail
              ? `Tài khoản: ${cloudUserEmail}`
              : "Đăng nhập tài khoản (Email hoặc Google)"
          }
          aria-label={
            cloudUserEmail
              ? `Tài khoản ${cloudUserEmail}`
              : "Đăng nhập tài khoản"
          }
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
            cloudUserEmail
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
              : "border-zinc-800 bg-[#161619] text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
          }`}
        >
          {cloudUserEmail ? (
            <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="max-w-24 truncate">
            {cloudUserEmail ? cloudUserEmail.split("@")[0] : "Đăng nhập"}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenCloud}
          title={
            cloudUserEmail
              ? "Mở danh sách Dự án của tôi trên Cloud & Lưu Supabase"
              : "Lưu / Mở dự án trên Cloud (yêu cầu đăng nhập)"
          }
          aria-label="Mở Dự án của tôi trên Cloud"
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#161619] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Cloud className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span>Cloud</span>
        </button>

        <button
          type="button"
          onClick={onResetDraft}
          title="Dự án mới / Xóa bản nháp lưu trong trình duyệt"
          aria-label="Dự án mới / Xóa bản nháp"
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#161619] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Dự án mới</span>
        </button>

        <div
          role="group"
          aria-label="Chọn tỷ lệ khung hình"
          className="flex items-center rounded-lg border border-zinc-800 bg-[#161619] p-0.5"
        >
          {ASPECT_RATIO_OPTIONS.map(({ value, label, title, Icon }) => {
            const isActive = aspectRatio === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setAspectRatio(value)}
                title={title}
                aria-label={title}
                aria-pressed={isActive}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                  isActive
                    ? "bg-zinc-800 text-zinc-100 shadow-xs"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onExportClick}
          className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-3.5 py-1.5 text-sm font-medium text-zinc-950 transition-colors hover:bg-white active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Xuất video</span>
        </button>
      </div>
    </header>
  );
}
