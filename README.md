# Web Video Editor

> Browser-first **Web Video Editor** built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Zustand**, **Canvas 2D**, and **FFmpeg.wasm**.  
> Edit multi-track timelines, preview in real time with synced audio, and export MP4 videos directly in the browser — zero backend upload required in Phase 1.

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Zustand](https://img.shields.io/badge/Zustand-5-443E38)
![FFmpeg.wasm](https://img.shields.io/badge/FFmpeg.wasm-0.12-007808?logo=ffmpeg&logoColor=white)

---

## Highlights & Features (Phase 1 MVP)

- **Multi-Track Timeline Editor (`Video`, `Audio`, `Text`)**
  - Smooth drag-and-drop clip movement with magnetic **< 8px snapping** (to `0s`, playhead, and clip edges) and automatic non-overlapping collision clamping.
  - Interactive red playhead scrubbing, clip splitting at playhead (`S`), clip deletion (`Delete`), track mute/lock, and dynamic timeline zoom (`+` / `-` / `Ctrl + Wheel`).
  - Full **Undo / Redo** history powered by `zundo`, isolating project mutations from transient UI state and grouping drag/slider gestures into single undo steps.
- **Local Media Import & Asset Library**
  - Drag-and-drop or browse local video (`.mp4`, `.webm`), image (`.png`, `.jpg`, `.webp`), and audio (`.mp3`, `.wav`) files via `URL.createObjectURL`.
  - Automatic client-side metadata extraction (`duration`, `width`, `height`, video thumbnails) with click-to-add and drag-to-timeline placement.
- **Real-Time Canvas 2D Preview & Audio Sync**
  - Dynamic aspect ratio switching: **16:9** (YouTube), **9:16** (TikTok / Reels / Shorts), and **1:1** (Square).
  - Authoritative playback clock anchored to `AudioContext.currentTime` with coalesced seeking, real-time speed (`0.25x–4x`), per-clip volume mixing, CSS/Canvas color filters (`brightness`, `contrast`, `saturation`), clip transforms, and live Vietnamese-ready text/subtitle rendering.
- **Client-Side MP4 Export (`FFmpeg.wasm`)**
  - Runs inside a Web Worker with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` configured for multi-threaded `SharedArrayBuffer` (with automatic single-threaded fallback).
  - Converts `ProjectJSON` into a complete `filter_complex` pipeline: `trim`/`atrim`, `setpts`/`atempo` speed chains, aspect-ratio `scale`/`pad`, `eq` color filters, multi-track `amix` audio mixing, and pixel-matched PNG text overlays.
  - Resolution presets (**720p HD** / **1080p Full HD**), duration warnings (> 3 minutes), live progress tracking, instant cancellation (`AbortSignal` + worker termination), automatic `.mp4` download, and virtual filesystem cleanup (`deleteFile`).

---

## Architecture

The codebase follows a strict **unidirectional layered monorepo architecture**, keeping business logic and media pipelines completely decoupled from React:

```text
apps/web (Next.js UI + Zustand/zundo)
   └──► packages/engine (Pure TypeScript: timeline ops, Canvas/Audio media engine, FFmpeg command builder)
           └──► packages/schema (Zod schemas, TypeScript types, integer-ms invariants & mock project)
```

### Workspace Layout

```text
├── apps/
│   └── web/                      # Next.js 16 App Router UI, Tailwind CSS, Zustand store, FFmpeg.wasm runner
│       ├── next.config.ts        # COOP/COEP headers for SharedArrayBuffer + Turbopack config
│       └── src/
│           ├── app/              # Layout, global styles, main editor route
│           ├── components/       # Header, PreviewStage, PlaybackControls, TimelinePanel, BottomToolBar, ExportModal
│           ├── lib/              # Client-side FFmpeg.wasm Web Worker runner
│           └── stores/           # Zustand + zundo temporal undo/redo store
├── packages/
│   ├── engine/                   # Pure TypeScript engine (zero React/Zustand imports)
│   │   └── src/
│   │       ├── timeline/         # Immutable clip operations, ms↔px coordinates, snap & collision math
│   │       ├── media/            # Local file import, MediaCache, AudioMasterClock, Canvas renderFrame
│   │       └── export/           # ProjectJSON → FFmpeg CLI / filter_complex builder & export analyzer
│   └── schema/                   # Single source of truth for ProjectJSON (Zod v4 + TypeScript types)
│       └── src/
│           ├── project.ts        # Validation rules (integer ms, unique IDs, non-overlapping clips)
│           └── mock-project.ts   # Preloaded demo project (3 video clips, 1 BGM, 2 text overlays)
└── .agents/skills/               # Modular engineering specs & validation scripts
```

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend Framework** | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5 |
| **Styling & Icons** | Tailwind CSS 4, Lucide React |
| **State & History** | Zustand 5, Zundo 2 (temporal Undo/Redo) |
| **Schema & Validation** | Zod 4 (runtime & static types) |
| **Media & Rendering** | HTML5 Canvas 2D, Web Audio API (`AudioContext`), File / Blob URLs |
| **Client Export** | `@ffmpeg/ffmpeg`, `@ffmpeg/util` (Web Worker + `SharedArrayBuffer`) |

---

## Getting Started

### Prerequisites

- **Node.js** `>= 20` (tested on Node 22)
- **npm** `>= 10`

### Installation & Development

```bash
# 1. Install workspace dependencies
npm install

# 2. Start the development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in a modern Chromium/Firefox/Edge browser.

### Scripts

```bash
npm run dev     # Run Next.js dev server (apps/web)
npm run build   # Typecheck and create production build
npm run start   # Start production server
npm run lint    # Run ESLint across apps/web
```

### Verify Cross-Origin Isolation (Optional)

While the server is running on `http://localhost:3000`, verify that `COOP` / `COEP` headers are active for multi-threaded `FFmpeg.wasm`:

```bash
python .agents/skills/export-pipeline/scripts/check_isolation.py http://localhost:3000
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `S` | Split clip at playhead |
| `Delete` / `Backspace` | Delete selected clip |
| `Ctrl / Cmd + Z` | Undo |
| `Ctrl / Cmd + Shift + Z` (or `Ctrl + Y`) | Redo |
| `+` / `-` (or `Ctrl + Wheel`) | Zoom timeline in / out |

---

## Roadmap

- [x] **Phase 1 — Browser-Only MVP**: Monorepo architecture, Zod `ProjectJSON` schema, multi-track timeline with snap & undo/redo, local media import, Canvas 2D preview with Web Audio sync, basic filters/text/speed controls, client-side MP4 export via FFmpeg.wasm.
- [ ] **Phase 2 — Advanced Tools & Cloud Scaling**: Chroma key / AI background removal, transitions & keyframes, clip trim handles, backend API, cloud object storage, and GPU FFmpeg server render queue for 4K / long-form videos.

---

## License

Private / Portfolio project — feel free to add a `LICENSE` file (e.g. MIT) if you plan to accept external contributions.
