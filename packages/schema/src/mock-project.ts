import {
  PROJECT_SCHEMA_VERSION,
  ProjectJSONSchema,
  type ProjectJSON,
} from "./project";

const RAW_MOCK_PROJECT = {
  version: PROJECT_SCHEMA_VERSION,
  id: "proj_mock_001",
  name: "Dự án của tôi",
  aspectRatio: "16:9",
  settings: {
    width: 1920,
    height: 1080,
    fps: 30,
    sampleRate: 48000,
  },
  assets: [
    {
      id: "asset_video_1",
      type: "video",
      name: "Cảnh 1",
      src: "/mock/canh-1.mp4",
      duration: 32000,
      width: 1920,
      height: 1080,
    },
    {
      id: "asset_video_2",
      type: "video",
      name: "Cảnh 2",
      src: "/mock/canh-2.mp4",
      duration: 30000,
      width: 1920,
      height: 1080,
    },
    {
      id: "asset_video_3",
      type: "video",
      name: "Cảnh 3",
      src: "/mock/canh-3.mp4",
      duration: 24000,
      width: 1920,
      height: 1080,
    },
    {
      id: "asset_audio_1",
      type: "audio",
      name: "Nhạc nền.mp3",
      src: "/mock/nhac-nen.mp3",
      duration: 90000,
    },
  ],
  tracks: [
    {
      id: "track_video_1",
      type: "video",
      name: "Video",
      muted: false,
      locked: false,
      clips: [
        {
          id: "clip_video_1",
          name: "Cảnh 1",
          assetId: "asset_video_1",
          src: "/mock/canh-1.mp4",
          startTime: 0,
          duration: 32000,
          trimStart: 0,
          trimEnd: 32000,
          speed: 1,
          volume: 1,
          transform: {
            x: 0,
            y: 0,
            scale: 1,
            rotation: 0,
            opacity: 1,
          },
          effects: [],
        },
        {
          id: "clip_video_2",
          name: "Cảnh 2",
          assetId: "asset_video_2",
          src: "/mock/canh-2.mp4",
          startTime: 34000,
          duration: 30000,
          trimStart: 0,
          trimEnd: 30000,
          speed: 1,
          volume: 1,
          transform: {
            x: 0,
            y: 0,
            scale: 1,
            rotation: 0,
            opacity: 1,
          },
          effects: [],
        },
        {
          id: "clip_video_3",
          name: "Cảnh 3",
          assetId: "asset_video_3",
          src: "/mock/canh-3.mp4",
          startTime: 66000,
          duration: 24000,
          trimStart: 0,
          trimEnd: 24000,
          speed: 1,
          volume: 1,
          transform: {
            x: 0,
            y: 0,
            scale: 1,
            rotation: 0,
            opacity: 1,
          },
          effects: [],
        },
      ],
    },
    {
      id: "track_audio_1",
      type: "audio",
      name: "Nhạc",
      muted: false,
      locked: false,
      clips: [
        {
          id: "clip_audio_1",
          name: "Nhạc nền.mp3",
          assetId: "asset_audio_1",
          src: "/mock/nhac-nen.mp3",
          startTime: 0,
          duration: 90000,
          trimStart: 0,
          trimEnd: 90000,
          speed: 1,
          volume: 0.6,
          effects: [],
        },
      ],
    },
    {
      id: "track_text_1",
      type: "text",
      name: "Chữ",
      muted: false,
      locked: false,
      clips: [
        {
          id: "clip_text_1",
          name: "Tiêu đề",
          startTime: 9000,
          duration: 27000,
          trimStart: 0,
          trimEnd: 27000,
          speed: 1,
          volume: 0,
          textContent: "Tiêu đề",
          textStyle: {
            font: "Inter",
            sizePx: 64,
            color: "#ffffff",
            align: "center",
          },
          effects: [],
        },
        {
          id: "clip_text_2",
          name: "Phụ đề",
          startTime: 50000,
          duration: 22000,
          trimStart: 0,
          trimEnd: 22000,
          speed: 1,
          volume: 0,
          textContent: "Phụ đề",
          textStyle: {
            font: "Inter",
            sizePx: 36,
            color: "#ffffff",
            align: "center",
          },
          effects: [],
        },
      ],
    },
  ],
} as const;

/**
 * Dữ liệu mẫu đã qua kiểm tra nghiêm ngặt bằng ProjectJSONSchema:
 * - 3 clip video (Cảnh 1, Cảnh 2, Cảnh 3) tổng thời lượng timeline 90s (90000ms)
 * - 1 nhạc nền (Nhạc nền.mp3)
 * - 2 dòng chữ (Tiêu đề, Phụ đề)
 */
export const MOCK_PROJECT: ProjectJSON = ProjectJSONSchema.parse(RAW_MOCK_PROJECT);

/** Trả về bản sao độc lập của mock project để khởi tạo hoặc reset store an toàn. */
export function createMockProject(): ProjectJSON {
  return structuredClone(MOCK_PROJECT);
}
