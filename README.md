# Web Video Editor

> Browser-first **Web Video Editor** built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Zustand**, **Canvas 2D**, and **FFmpeg.wasm**.  
> Edit multi-track timelines, preview in real time with synced audio, and export MP4 videos directly in the browser — zero backend upload required in Phase 1.

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Zustand](https://img.shields.io/badge/Zustand-5-443E38)
![FFmpeg.wasm](https://img.shields.io/badge/FFmpeg.wasm-0.12-007808?logo=ffmpeg&logoColor=white)

---

## Highlights & Features

### Phase 1 — Browser-First Client Pro
- **Multi-Track Timeline Editor (`Video`, `Audio`, `Text`)**
  - Smooth drag-and-drop clip movement + **Left/Right Trim Handles** with magnetic **< 8px snapping** (to `0s`, playhead, and clip edges) and automatic non-overlapping collision clamping.
  - Interactive red playhead scrubbing, clip splitting at playhead (`S`), clip deletion (`Delete`), track mute/lock, and dynamic timeline zoom (`+` / `-` / `Ctrl + Wheel`).
  - Full **Undo / Redo** history powered by `zundo`, isolating project mutations from transient UI state and grouping drag/trim/slider gestures into single undo steps.
- **Local Auto-Save (`IndexedDB`)**
  - Debounced (1s) auto-save of `ProjectJSON` and local media `Blob`/`File` assets into IndexedDB.
  - Automatic project & media restoration on page reload (`F5`) plus one-click **"Dự án mới"** draft reset.
- **Local Media Import, Transitions & Chroma Key**
  - Drag-and-drop or browse local video (`.mp4`, `.webm`), image (`.png`, `.jpg`, `.webp`), and audio (`.mp3`, `.wav`) files with automatic metadata & thumbnail extraction.
  - Real-time **Transitions** (`fade`, `slideLeft`, `zoomIn`) on Canvas 2D and FFmpeg export.
  - Real-time **Chroma Key** (green/blue screen removal via YCbCr keying on Canvas 2D, mapped to FFmpeg `chromakey`).
- **Real-Time Canvas 2D Preview & Audio Sync**
  - Dynamic aspect ratio switching: **16:9**, **9:16**, and **1:1**.
  - Authoritative playback clock anchored to `AudioContext.currentTime` with coalesced seeking, real-time speed (`0.25x–4x`), per-clip volume mixing, color filters (`brightness`, `contrast`, `saturation`), and Vietnamese-ready text overlays.

### Phase 2 — Hybrid Cloud Export (`apps/api` + `apps/worker` + Docker)
- **Hybrid Export Modal**:
  - Short videos (≤ 3 min, `720p`/`1080p`) render directly in the browser via **FFmpeg.wasm** (`SharedArrayBuffer` / COOP+COEP) — works 100% locally even when Docker/Backend is offline.
  - Long videos (> 3 min) or **4K Ultra HD** uploads source files directly to S3/MinIO via Presigned URLs, enqueues a **BullMQ** render job on `apps/api`, renders with native FFmpeg in `apps/worker` (reusing `buildFFmpegExportPlan` from `packages/engine`), and returns a signed MP4 download link.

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
├── docker-compose.yml            # Local PostgreSQL 16, Redis 7, and MinIO (S3-compatible)
├── apps/
│   ├── web/                      # Next.js 16 App Router UI, Tailwind CSS, Zustand, IndexedDB, FFmpeg.wasm + Hybrid Export
│   ├── api/                      # Fastify 5 REST API (PostgreSQL/Drizzle, S3/MinIO Presigned URLs, BullMQ Producer)
│   └── worker/                   # BullMQ Render Worker running native FFmpeg via @video-editor/engine
├── packages/
│   ├── engine/                   # Pure TypeScript engine (timeline ops, trim/snap, Canvas/ChromaKey/Audio, FFmpeg builder)
│   └── schema/                   # Single source of truth for ProjectJSON (Zod v4 + TypeScript types)
└── .agents/skills/               # 7 modular engineering skills & validation scripts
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
# Local Web Editor only (works without Docker/Backend)
npm run dev

# Optional Phase 2 Cloud Render stack (requires Docker + native ffmpeg in PATH)
docker compose up -d
npm run dev:api
npm run dev:worker

# Build, Lint & Typecheck across all workspaces
npm run build
npm run lint
npm run typecheck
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

- [x] **Phase 1 — Client Pro**: Monorepo architecture, Zod `ProjectJSON` schema, multi-track timeline with snap, trim handles & undo/redo, IndexedDB auto-save, local media import, Canvas 2D preview with Web Audio sync, transitions, chroma key, client-side MP4 export via FFmpeg.wasm.
- [x] **Phase 2 — Backend & Hybrid Cloud Render**: Docker Compose (PostgreSQL, Redis, MinIO), `apps/api` (Fastify + Drizzle + Presigned URLs + BullMQ), `apps/worker` (native FFmpeg worker reusing `@video-editor/engine`), Hybrid Export modal (720p/1080p local + >3min/4K cloud).
- [ ] **Phase 3 — AI & Collaboration**: AI auto-subtitles (Whisper), AI background removal (RVM/SAM), multi-user auth & cloud workspace sync.

---

## License

Private / Portfolio project — feel free to add a `LICENSE` file (e.g. MIT) if you plan to accept external contributions.
