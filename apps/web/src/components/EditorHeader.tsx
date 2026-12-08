"use client";

import { useState, type KeyboardEvent } from "react";
import { Download, Film, Monitor, Smartphone, Square } from "lucide-react";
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

interface EditorHeaderProps {
  onExportClick: () => void;
}

export function EditorHeader({ onExportClick }: EditorHeaderProps) {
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
      {/* Left: Icon + Editable Project Name */}
      <div className="flex items-center gap-2.5 min-w-0">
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
            className="h-8 w-52 rounded-md border border-zinc-600 bg-zinc-900 px-2.5 text-sm font-medium text-zinc-100 outline-none focus:border-indigo-400"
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
      </div>

      {/* Right: Aspect Ratio Selector + Export Button */}
      <div className="flex items-center gap-2.5">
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
