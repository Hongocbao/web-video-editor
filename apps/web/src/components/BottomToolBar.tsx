"use client";

import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Film,
  Folder,
  Image as ImageIcon,
  Loader2,
  Music,
  Plus,
  RotateCcw,
  Sparkles,
  Type,
  Upload,
} from "lucide-react";
import type { Asset, TextAlign, TransitionType } from "@video-editor/schema";
import {
  browserMediaCache,
  extractMediaMetadata,
  findClipLocation,
  formatTimecode,
  getClipChromaKey,
  getClipFilterValues,
  isMockMediaSrc,
  type BasicFilterType,
} from "@video-editor/engine";
import {
  getProjectHistory,
  useProjectStore,
  type EditorToolTab,
} from "@/stores";

export const ASSET_DRAG_MIME = "application/x-video-editor-asset";

const TOOL_BUTTONS: ReadonlyArray<{
  id: EditorToolTab;
  label: string;
  Icon: typeof Folder;
}> = [
  { id: "library", label: "Thư viện", Icon: Folder },
  { id: "effects", label: "Hiệu ứng", Icon: Sparkles },
  { id: "text", label: "Chữ", Icon: Type },
  { id: "audio", label: "Âm thanh", Icon: Music },
];

const SPEED_PRESETS = [0.5, 1, 1.5, 2] as const;
const TEXT_COLORS = ["#ffffff", "#fde047", "#38bdf8", "#f472b6", "#4ade80"] as const;
const TRANSITION_OPTIONS: ReadonlyArray<{ value: TransitionType; label: string }> = [
  { value: "none", label: "Không" },
  { value: "fade", label: "Mờ dần (Fade)" },
  { value: "slideLeft", label: "Trượt trái (Slide)" },
  { value: "zoomIn", label: "Phóng vào (Zoom)" },
];
const CHROMA_PRESETS = [
  { hex: "#00ff00", label: "Phông xanh lá" },
  { hex: "#00b140", label: "Studio Green" },
  { hex: "#0000ff", label: "Phông xanh dương" },
] as const;

export function BottomToolBar() {
  const project = useProjectStore((s) => s.project);
  const selectedClipId = useProjectStore((s) => s.selectedClipId);
  const activeToolTab = useProjectStore((s) => s.activeToolTab);

  const setActiveToolTab = useProjectStore((s) => s.setActiveToolTab);
  const addAsset = useProjectStore((s) => s.addAsset);
  const addClipFromAsset = useProjectStore((s) => s.addClipFromAsset);
  const addTextClipAtPlayhead = useProjectStore((s) => s.addTextClipAtPlayhead);
  const updateClip = useProjectStore((s) => s.updateClip);
  const setClipVolume = useProjectStore((s) => s.setClipVolume);
  const setClipSpeed = useProjectStore((s) => s.setClipSpeed);
  const setClipFilter = useProjectStore((s) => s.setClipFilter);
  const resetClipFilters = useProjectStore((s) => s.resetClipFilters);
  const setClipChromaKey = useProjectStore((s) => s.setClipChromaKey);
  const setClipTransition = useProjectStore((s) => s.setClipTransition);
  const setClipTextStyle = useProjectStore((s) => s.setClipTextStyle);

  const visualInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const sliderHistoryPausedRef = useRef(false);

  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [effectError, setEffectError] = useState<string | null>(null);
  const [isDropHover, setIsDropHover] = useState(false);

  const [textDraftState, setTextDraftState] = useState<{
    clipId: string;
    value: string;
  } | null>(null);

  const selectedLocation = useMemo(
    () => (selectedClipId ? findClipLocation(project, selectedClipId) : null),
    [project, selectedClipId],
  );

  const visualAssets = useMemo(
    () => project.assets.filter((a) => a.type === "video" || a.type === "image"),
    [project.assets],
  );

  const audioAssets = useMemo(
    () => project.assets.filter((a) => a.type === "audio"),
    [project.assets],
  );

  const activeTextClip =
    selectedLocation?.track.type === "text" ? selectedLocation.clip : null;

  const textInputValue =
    activeTextClip && textDraftState?.clipId === activeTextClip.id
      ? textDraftState.value
      : (activeTextClip?.textContent ?? "");

  const selectedFilterValues = useMemo(
    () =>
      selectedLocation
        ? getClipFilterValues(selectedLocation.clip)
        : { brightness: 1, contrast: 1, saturation: 1 },
    [selectedLocation],
  );

  const selectedChromaKey = useMemo(
    () =>
      selectedLocation
        ? getClipChromaKey(selectedLocation.clip)
        : { enabled: false, color: "#00ff00", similarity: 0.28, smoothness: 0.12 },
    [selectedLocation],
  );

  // Gộp toàn bộ 1 lượt kéo slider thành đúng 1 bước Undo duy nhất trong zundo
  const handleSliderPointerDown = () => {
    sliderHistoryPausedRef.current = false;
  };

  const applyWithGroupedUndo = (applyFn: () => void) => {
    applyFn();
    if (!sliderHistoryPausedRef.current) {
      sliderHistoryPausedRef.current = true;
      getProjectHistory().pause();
    }
  };

  const handleSliderPointerEnd = () => {
    if (sliderHistoryPausedRef.current) {
      sliderHistoryPausedRef.current = false;
      getProjectHistory().resume();
    }
  };

  const handleImportFiles = async (
    files: FileList | File[],
    allowedKinds: ReadonlyArray<"video" | "image" | "audio">,
  ) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    setImportError(null);
    setIsImporting(true);

    try {
      for (const file of fileArray) {
        const result = await extractMediaMetadata(file);
        if (!allowedKinds.includes(result.asset.type)) {
          URL.revokeObjectURL(result.objectUrl);
          setImportError(
            `File "${file.name}" không thuộc nhóm media của mục này.`,
          );
          continue;
        }

        browserMediaCache.registerImportedFile(
          result.asset,
          result.file,
          result.objectUrl,
          result.thumbnailUrl,
        );
        addAsset(result.asset);
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Không thể import file đã chọn.",
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleFileInputChange = (
    e: ChangeEvent<HTMLInputElement>,
    allowedKinds: ReadonlyArray<"video" | "image" | "audio">,
  ) => {
    if (e.target.files) {
      void handleImportFiles(e.target.files, allowedKinds);
    }
    e.target.value = "";
  };

  const handleDropZoneDrop = (
    e: DragEvent<HTMLDivElement>,
    allowedKinds: ReadonlyArray<"video" | "image" | "audio">,
  ) => {
    e.preventDefault();
    setIsDropHover(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleImportFiles(e.dataTransfer.files, allowedKinds);
    }
  };

  const handleAssetDragStart = (
    e: DragEvent<HTMLElement>,
    asset: Asset,
  ) => {
    e.dataTransfer.setData(ASSET_DRAG_MIME, JSON.stringify({ assetId: asset.id }));
    e.dataTransfer.effectAllowed = "copy";
  };

  const commitTextDraft = () => {
    if (!activeTextClip) return;
    const trimmed = textInputValue.trim();
    if (trimmed && trimmed !== activeTextClip.textContent) {
      updateClip(activeTextClip.id, {
        textContent: trimmed,
        name: trimmed,
      });
    }
    setTextDraftState(null);
  };

  const handleFilterChange = (filterType: BasicFilterType, percent: number) => {
    if (!selectedLocation) return;
    applyWithGroupedUndo(() =>
      setClipFilter(selectedLocation.clip.id, filterType, percent / 100),
    );
  };

  return (
    <div className="pt-3">
      {/* 4 nút 2x2 đúng theo mockup */}
      <div className="grid grid-cols-2 gap-2.5">
        {TOOL_BUTTONS.map(({ id, label, Icon }) => {
          const isActive = activeToolTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setImportError(null);
                setActiveToolTab(id);
              }}
              aria-pressed={isActive}
              className={`flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                isActive
                  ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                  : "border-zinc-800 bg-[#1a1a1e] text-zinc-200 hover:border-zinc-700 hover:bg-[#222228]"
              }`}
            >
              <Icon className="h-4 w-4 text-zinc-300" aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Ngăn mở rộng cho từng công cụ */}
      {activeToolTab && (
        <div className="mt-2.5 rounded-xl border border-zinc-800 bg-[#151518] p-3.5 text-xs text-zinc-300">
          {/* 1. NGĂN THƯ VIỆN (Video / Ảnh) */}
          {activeToolTab === "library" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-zinc-100">
                    Thư viện Video &amp; Ảnh ({visualAssets.length})
                  </span>
                  <p className="text-[11px] text-zinc-500">
                    Bấm hoặc kéo thả item lên Timeline để thêm clip mới
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => visualInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-white disabled:opacity-50"
                >
                  {isImporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Import Video / Ảnh</span>
                </button>
                <input
                  ref={visualInputRef}
                  type="file"
                  multiple
                  accept="video/mp4,video/webm,image/png,image/jpeg,image/webp"
                  onChange={(e) => handleFileInputChange(e, ["video", "image"])}
                  className="hidden"
                />
              </div>

              {/* Vùng kéo thả file cục bộ */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDropHover(true);
                }}
                onDragLeave={() => setIsDropHover(false)}
                onDrop={(e) => handleDropZoneDrop(e, ["video", "image"])}
                className={`flex items-center justify-center rounded-lg border border-dashed px-3 py-3 text-[11px] transition-colors ${
                  isDropHover
                    ? "border-indigo-400 bg-indigo-500/10 text-indigo-200"
                    : "border-zinc-700/80 bg-zinc-900/40 text-zinc-400"
                }`}
              >
                Kéo thả file .mp4, .webm, .png, .jpg, .webp từ máy tính vào đây
              </div>

              {importError && (
                <p role="alert" className="text-[11px] text-rose-400">
                  {importError}
                </p>
              )}

              {/* Danh sách asset */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {visualAssets.map((asset) => {
                  const thumb = browserMediaCache.getThumbnail(asset.src);
                  const isMock = isMockMediaSrc(asset.src);
                  return (
                    <div
                      key={asset.id}
                      draggable
                      onDragStart={(e) => handleAssetDragStart(e, asset)}
                      className="group relative overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/75 transition-colors hover:border-indigo-500/60"
                    >
                      <button
                        type="button"
                        onClick={() => addClipFromAsset(asset)}
                        title={`Thêm "${asset.name}" vào track Video`}
                        className="flex w-full flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                      >
                        <div className="relative flex h-16 w-full items-center justify-center overflow-hidden bg-zinc-950">
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumb}
                              alt={asset.name}
                              className="h-full w-full object-cover"
                            />
                          ) : asset.type === "image" ? (
                            <ImageIcon className="h-5 w-5 text-zinc-600" aria-hidden="true" />
                          ) : (
                            <Film className="h-5 w-5 text-zinc-600" aria-hidden="true" />
                          )}
                          <span className="absolute top-1 left-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                            {asset.type === "image" ? "IMG" : "VID"}
                            {isMock ? " · MẪU" : ""}
                          </span>
                          <span className="absolute right-1 bottom-1 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500/90 text-white opacity-0 transition-opacity group-hover:opacity-100">
                            <Plus className="h-3 w-3" aria-hidden="true" />
                          </span>
                        </div>
                        <div className="px-2 py-1.5">
                          <p className="truncate font-medium text-zinc-200">
                            {asset.name}
                          </p>
                          <p className="mt-0.5 font-mono text-[10px] text-zinc-500">
                            {asset.duration
                              ? formatTimecode(asset.duration)
                              : "00:05"}
                            {asset.width && asset.height
                              ? ` · ${asset.width}×${asset.height}`
                              : ""}
                          </p>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. NGĂN HIỆU ỨNG (Speed, Volume, Brightness / Contrast / Saturation) */}
          {activeToolTab === "effects" && (
            <div className="space-y-3.5">
              {selectedLocation ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-100">
                      Hiệu ứng &amp; Thông số ·{" "}
                      <span className="text-indigo-300">
                        {selectedLocation.clip.name ?? selectedLocation.clip.id}
                      </span>
                    </span>
                    {selectedLocation.track.type === "video" && (
                      <button
                        type="button"
                        onClick={() => resetClipFilters(selectedLocation.clip.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 transition-colors hover:bg-zinc-800"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Đặt lại màu</span>
                      </button>
                    )}
                  </div>

                  {/* Tốc độ phát (Speed) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-300">Tốc độ (Speed)</span>
                      <div className="flex items-center gap-1">
                        {SPEED_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setEffectError(null);
                              try {
                                setClipSpeed(selectedLocation.clip.id, preset);
                              } catch {
                                setEffectError(
                                  "Không thể giảm tốc độ vì clip sẽ chồng lên clip kế tiếp. Hãy di chuyển clip kế tiếp ra xa trước.",
                                );
                              }
                            }}
                            className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                              Math.abs(selectedLocation.clip.speed - preset) < 0.01
                                ? "bg-indigo-500 text-white"
                                : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                            }`}
                          >
                            {preset}x
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="range"
                      min={25}
                      max={400}
                      step={5}
                      value={Math.round(selectedLocation.clip.speed * 100)}
                      onPointerDown={handleSliderPointerDown}
                      onPointerUp={handleSliderPointerEnd}
                      onPointerCancel={handleSliderPointerEnd}
                      onBlur={handleSliderPointerEnd}
                      onChange={(e) => {
                        const nextSpeed = Number(e.target.value) / 100;
                        setEffectError(null);
                        try {
                          applyWithGroupedUndo(() =>
                            setClipSpeed(selectedLocation.clip.id, nextSpeed),
                          );
                        } catch {
                          setEffectError(
                            "Không thể giảm tốc độ thêm vì chạm mép clip kế tiếp.",
                          );
                        }
                      }}
                      aria-label="Chỉnh tốc độ clip"
                      className="w-full accent-indigo-400"
                    />
                    {effectError && (
                      <p role="alert" className="text-[11px] text-amber-300">
                        {effectError}
                      </p>
                    )}
                  </div>

                  {/* Âm lượng (cho video / audio) */}
                  {selectedLocation.track.type !== "text" && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-300">Âm lượng (Volume)</span>
                        <span className="font-mono text-zinc-300 tabular-nums">
                          {Math.round(selectedLocation.clip.volume * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(selectedLocation.clip.volume * 100)}
                        onPointerDown={handleSliderPointerDown}
                        onPointerUp={handleSliderPointerEnd}
                        onPointerCancel={handleSliderPointerEnd}
                        onBlur={handleSliderPointerEnd}
                        onChange={(e) =>
                          applyWithGroupedUndo(() =>
                            setClipVolume(
                              selectedLocation.clip.id,
                              Number(e.target.value) / 100,
                            ),
                          )
                        }
                        aria-label="Chỉnh âm lượng clip"
                        className="w-full accent-emerald-400"
                      />
                    </div>
                  )}

                  {/* Bộ lọc cơ bản cho clip hình ảnh / video */}
                  {selectedLocation.track.type === "video" && (
                    <div className="grid gap-3 pt-1 sm:grid-cols-3">
                      {(
                        [
                          {
                            key: "brightness" as const,
                            label: "Độ sáng",
                            min: 50,
                            max: 150,
                            value: selectedFilterValues.brightness,
                          },
                          {
                            key: "contrast" as const,
                            label: "Tương phản",
                            min: 50,
                            max: 150,
                            value: selectedFilterValues.contrast,
                          },
                          {
                            key: "saturation" as const,
                            label: "Độ bão hòa",
                            min: 0,
                            max: 200,
                            value: selectedFilterValues.saturation,
                          },
                        ] as const
                      ).map((filter) => {
                        const pct = Math.round(filter.value * 100);
                        return (
                          <div key={filter.key} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-zinc-300">{filter.label}</span>
                              <span className="font-mono text-zinc-400 tabular-nums">
                                {pct}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={filter.min}
                              max={filter.max}
                              value={pct}
                              onPointerDown={handleSliderPointerDown}
                              onPointerUp={handleSliderPointerEnd}
                              onPointerCancel={handleSliderPointerEnd}
                              onBlur={handleSliderPointerEnd}
                              onChange={(e) =>
                                handleFilterChange(
                                  filter.key,
                                  Number(e.target.value),
                                )
                              }
                              aria-label={filter.label}
                              className="w-full accent-indigo-400"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Chuyển cảnh (Transitions: In / Out) cho video & chữ */}
                  {selectedLocation.track.type !== "audio" && (
                    <div className="grid gap-3 border-t border-zinc-800/80 pt-3 sm:grid-cols-2">
                      {(
                        [
                          {
                            edge: "in" as const,
                            label: "Chuyển cảnh vào (Transition In)",
                            current: selectedLocation.clip.transitionIn ?? {
                              type: "none" as TransitionType,
                              durationMs: 500,
                            },
                          },
                          {
                            edge: "out" as const,
                            label: "Chuyển cảnh ra (Transition Out)",
                            current: selectedLocation.clip.transitionOut ?? {
                              type: "none" as TransitionType,
                              durationMs: 500,
                            },
                          },
                        ] as const
                      ).map(({ edge, label, current }) => (
                        <div
                          key={edge}
                          className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-zinc-200">
                              {label}
                            </span>
                            <select
                              aria-label={label}
                              value={current.type}
                              onChange={(e) => {
                                const nextType = e.target.value as TransitionType;
                                setClipTransition(selectedLocation.clip.id, edge, {
                                  type: nextType,
                                  durationMs:
                                    nextType === "none"
                                      ? 0
                                      : Math.max(300, current.durationMs || 500),
                                });
                              }}
                              className="h-7 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-[11px] text-zinc-200 outline-none focus:border-indigo-400"
                            >
                              {TRANSITION_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          {current.type !== "none" && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-zinc-400">Thời lượng</span>
                                <span className="font-mono text-zinc-300 tabular-nums">
                                  {(current.durationMs / 1000).toFixed(1)}s
                                </span>
                              </div>
                              <input
                                type="range"
                                min={200}
                                max={Math.min(2500, selectedLocation.clip.duration)}
                                step={100}
                                value={current.durationMs}
                                onPointerDown={handleSliderPointerDown}
                                onPointerUp={handleSliderPointerEnd}
                                onPointerCancel={handleSliderPointerEnd}
                                onBlur={handleSliderPointerEnd}
                                onChange={(e) =>
                                  applyWithGroupedUndo(() =>
                                    setClipTransition(
                                      selectedLocation.clip.id,
                                      edge,
                                      {
                                        type: current.type,
                                        durationMs: Number(e.target.value),
                                      },
                                    ),
                                  )
                                }
                                aria-label={`Thời lượng ${label}`}
                                className="w-full accent-indigo-400"
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Xóa phông xanh (Chroma Key) cho clip Video/Ảnh */}
                  {selectedLocation.track.type === "video" && (
                    <div className="space-y-2.5 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-medium text-zinc-200">
                            Xóa phông xanh (Chroma Key)
                          </span>
                          <p className="text-[11px] text-zinc-500">
                            Tách nền thời gian thực trên Canvas &amp; đồng bộ FFmpeg
                          </p>
                        </div>

                        <label className="inline-flex cursor-pointer items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedChromaKey.enabled}
                            onChange={(e) =>
                              setClipChromaKey(selectedLocation.clip.id, {
                                enabled: e.target.checked,
                              })
                            }
                            aria-label="Bật xóa phông xanh"
                            className="h-4 w-4 accent-emerald-500"
                          />
                          <span className="text-[11px] font-medium text-zinc-300">
                            {selectedChromaKey.enabled ? "Đang bật" : "Tắt"}
                          </span>
                        </label>
                      </div>

                      {selectedChromaKey.enabled && (
                        <div className="grid gap-3 pt-1 sm:grid-cols-3">
                          <div className="space-y-1">
                            <span className="block text-[11px] text-zinc-300">
                              Màu cần xóa
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="color"
                                value={selectedChromaKey.color}
                                onChange={(e) =>
                                  setClipChromaKey(selectedLocation.clip.id, {
                                    color: e.target.value,
                                  })
                                }
                                aria-label="Chọn màu phông cần xóa"
                                className="h-6 w-8 cursor-pointer rounded border border-zinc-700 bg-transparent"
                              />
                              {CHROMA_PRESETS.map((preset) => (
                                <button
                                  key={preset.hex}
                                  type="button"
                                  title={preset.label}
                                  aria-label={preset.label}
                                  onClick={() =>
                                    setClipChromaKey(selectedLocation.clip.id, {
                                      color: preset.hex,
                                    })
                                  }
                                  style={{ backgroundColor: preset.hex }}
                                  className={`h-5 w-5 rounded-full border ${
                                    selectedChromaKey.color.toLowerCase() === preset.hex
                                      ? "border-white ring-2 ring-emerald-400"
                                      : "border-zinc-700"
                                  }`}
                                />
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-zinc-300">Độ nhạy (Similarity)</span>
                              <span className="font-mono text-zinc-400 tabular-nums">
                                {Math.round(selectedChromaKey.similarity * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={5}
                              max={80}
                              value={Math.round(selectedChromaKey.similarity * 100)}
                              onPointerDown={handleSliderPointerDown}
                              onPointerUp={handleSliderPointerEnd}
                              onPointerCancel={handleSliderPointerEnd}
                              onBlur={handleSliderPointerEnd}
                              onChange={(e) =>
                                applyWithGroupedUndo(() =>
                                  setClipChromaKey(selectedLocation.clip.id, {
                                    similarity: Number(e.target.value) / 100,
                                  }),
                                )
                              }
                              aria-label="Độ nhạy xóa phông"
                              className="w-full accent-emerald-400"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-zinc-300">Làm mượt viền</span>
                              <span className="font-mono text-zinc-400 tabular-nums">
                                {Math.round(selectedChromaKey.smoothness * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={50}
                              value={Math.round(selectedChromaKey.smoothness * 100)}
                              onPointerDown={handleSliderPointerDown}
                              onPointerUp={handleSliderPointerEnd}
                              onPointerCancel={handleSliderPointerEnd}
                              onBlur={handleSliderPointerEnd}
                              onChange={(e) =>
                                applyWithGroupedUndo(() =>
                                  setClipChromaKey(selectedLocation.clip.id, {
                                    smoothness: Number(e.target.value) / 100,
                                  }),
                                )
                              }
                              aria-label="Làm mượt viền xóa phông"
                              className="w-full accent-emerald-400"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-zinc-400">
                  Chọn một clip bất kỳ trên Timeline để chỉnh tốc độ (speed), âm lượng và bộ lọc màu (độ sáng, tương phản, bão hòa).
                </p>
              )}
            </div>
          )}

          {/* 3. NGĂN CHỮ (Thêm clip chữ mới + sửa nội dung, cỡ chữ, màu, căn lề) */}
          {activeToolTab === "text" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-zinc-100">
                  Chữ &amp; Phụ đề
                </span>
                <button
                  type="button"
                  onClick={() => addTextClipAtPlayhead("Chữ mới")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-500/20 border border-teal-500/40 px-3 py-1.5 text-xs font-medium text-teal-200 transition-colors hover:bg-teal-500/30"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thêm chữ tại playhead</span>
                </button>
              </div>

              {activeTextClip ? (
                <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
                  {/* Sửa nội dung */}
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="selected-text-clip-input"
                      className="text-[11px] font-medium text-zinc-300"
                    >
                      Nội dung hiển thị
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="selected-text-clip-input"
                        type="text"
                        value={textInputValue}
                        onChange={(e) =>
                          setTextDraftState({
                            clipId: activeTextClip.id,
                            value: e.target.value,
                          })
                        }
                        onBlur={commitTextDraft}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            commitTextDraft();
                          } else if (e.key === "Escape") {
                            setTextDraftState(null);
                          }
                        }}
                        className="h-8 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-xs text-zinc-100 outline-none focus:border-teal-400"
                      />
                      <button
                        type="button"
                        onClick={commitTextDraft}
                        className="h-8 rounded-md border border-zinc-700 bg-zinc-800 px-3 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-700"
                      >
                        Áp dụng
                      </button>
                    </div>
                  </div>

                  {/* Cỡ chữ + Màu + Căn lề */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-zinc-300">Cỡ chữ</span>
                        <span className="font-mono text-zinc-400">
                          {activeTextClip.textStyle?.sizePx ?? 48}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={120}
                        step={2}
                        value={activeTextClip.textStyle?.sizePx ?? 48}
                        onPointerDown={handleSliderPointerDown}
                        onPointerUp={handleSliderPointerEnd}
                        onPointerCancel={handleSliderPointerEnd}
                        onBlur={handleSliderPointerEnd}
                        onChange={(e) =>
                          applyWithGroupedUndo(() =>
                            setClipTextStyle(activeTextClip.id, {
                              sizePx: Number(e.target.value),
                            }),
                          )
                        }
                        aria-label="Cỡ chữ"
                        className="w-full accent-teal-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[11px] text-zinc-300">
                        Màu chữ
                      </span>
                      <div className="flex items-center gap-1.5">
                        {TEXT_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              setClipTextStyle(activeTextClip.id, { color: hex })
                            }
                            aria-label={`Chọn màu chữ ${hex}`}
                            style={{ backgroundColor: hex }}
                            className={`h-5 w-5 rounded-full border ${
                              (activeTextClip.textStyle?.color ?? "#ffffff") === hex
                                ? "border-white ring-2 ring-teal-400"
                                : "border-zinc-700"
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[11px] text-zinc-300">
                        Căn lề
                      </span>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { value: "left" as TextAlign, Icon: AlignLeft, label: "Căn trái" },
                            { value: "center" as TextAlign, Icon: AlignCenter, label: "Căn giữa" },
                            { value: "right" as TextAlign, Icon: AlignRight, label: "Căn phải" },
                          ] as const
                        ).map(({ value, Icon, label }) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() =>
                              setClipTextStyle(activeTextClip.id, { align: value })
                            }
                            aria-label={label}
                            className={`flex h-7 w-8 items-center justify-center rounded-md border transition-colors ${
                              (activeTextClip.textStyle?.align ?? "center") === value
                                ? "border-teal-500 bg-teal-500/20 text-teal-200"
                                : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-zinc-400">
                  Bấm <span className="text-teal-300">Thêm chữ tại playhead</span> hoặc chọn một clip trên track{" "}
                  <span className="text-teal-300">Chữ</span> để sửa nội dung và cỡ chữ.
                </p>
              )}
            </div>
          )}

          {/* 4. NGĂN ÂM THANH (Import MP3/WAV + Thêm vào track Nhạc + Chỉnh âm lượng) */}
          {activeToolTab === "audio" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-zinc-100">
                    Thư viện Âm thanh ({audioAssets.length})
                  </span>
                  <p className="text-[11px] text-zinc-500">
                    Bấm hoặc kéo thả vào track Nhạc trên Timeline
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => audioInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-emerald-200 transition-colors hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  {isImporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Import Nhạc (.mp3 / .wav)</span>
                </button>
                <input
                  ref={audioInputRef}
                  type="file"
                  multiple
                  accept="audio/mpeg,audio/wav,audio/mp3,audio/ogg,audio/*"
                  onChange={(e) => handleFileInputChange(e, ["audio"])}
                  className="hidden"
                />
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDropHover(true);
                }}
                onDragLeave={() => setIsDropHover(false)}
                onDrop={(e) => handleDropZoneDrop(e, ["audio"])}
                className={`flex items-center justify-center rounded-lg border border-dashed px-3 py-2.5 text-[11px] transition-colors ${
                  isDropHover
                    ? "border-emerald-400 bg-emerald-500/10 text-emerald-200"
                    : "border-zinc-700/80 bg-zinc-900/40 text-zinc-400"
                }`}
              >
                Kéo thả file âm thanh .mp3, .wav từ máy tính vào đây
              </div>

              {importError && (
                <p role="alert" className="text-[11px] text-rose-400">
                  {importError}
                </p>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {audioAssets.map((asset) => {
                  const isMock = isMockMediaSrc(asset.src);
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      draggable
                      onDragStart={(e) => handleAssetDragStart(e, asset)}
                      onClick={() => addClipFromAsset(asset)}
                      title={`Thêm "${asset.name}" vào track Nhạc`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/75 px-3 py-2 text-left transition-colors hover:border-emerald-500/50"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Music className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-200">
                            {asset.name}
                          </p>
                          <p className="font-mono text-[10px] text-zinc-500">
                            {asset.duration ? formatTimecode(asset.duration) : "00:05"}
                            {isMock ? " · MẪU" : " · CỤC BỘ"}
                          </p>
                        </div>
                      </div>
                      <Plus className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>

              {selectedLocation && selectedLocation.track.type !== "text" && (
                <div className="flex items-center justify-between gap-4 border-t border-zinc-800 pt-2.5">
                  <span className="font-medium text-zinc-200">
                    Âm lượng clip đang chọn (
                    {selectedLocation.clip.name ?? selectedLocation.clip.id})
                  </span>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(selectedLocation.clip.volume * 100)}
                      onPointerDown={handleSliderPointerDown}
                      onPointerUp={handleSliderPointerEnd}
                      onPointerCancel={handleSliderPointerEnd}
                      onBlur={handleSliderPointerEnd}
                      onChange={(e) =>
                        applyWithGroupedUndo(() =>
                          setClipVolume(
                            selectedLocation.clip.id,
                            Number(e.target.value) / 100,
                          ),
                        )
                      }
                      aria-label="Âm lượng clip đang chọn"
                      className="w-36 accent-emerald-400"
                    />
                    <span className="w-9 text-right font-mono text-zinc-300 tabular-nums">
                      {Math.round(selectedLocation.clip.volume * 100)}%
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
