# Cấu trúc ProjectJSON (version 1)

```text
ProjectJSON
├── version: 1
├── id, name
├── aspectRatio: "16:9" | "9:16" | "1:1" (mặc định "16:9")
├── settings: { width, height, fps, sampleRate }
├── assets[]: { id, type, name, src, proxySrc?, duration?, width?, height? }
└── tracks[]: { id, type, name, muted, locked, clips[] }
      └── clip: { id, name?, assetId?, src?, startTime, duration, trimStart, trimEnd, speed, volume, textContent?, textStyle?, transform?, effects[] }
```

> Mọi mốc thời gian và thời lượng (`startTime`, `duration`, `trimStart`, `trimEnd`, `asset.duration`) đều là **số nguyên mili giây (`ms`)**.

## settings
| Trường | Ý nghĩa | Mặc định |
|---|---|---|
| `width`, `height` | Độ phân giải đầu ra (px) | `1920 x 1080` |
| `fps` | Khung hình/giây | `30` |
| `sampleRate` | Tần số âm thanh (Hz) | `48000` |

## asset
- `type`: `"video" | "audio" | "image"`
- `src`: nguồn file gốc (dùng khi export / preview cục bộ)
- `proxySrc`: bản độ phân giải thấp (tùy chọn, dùng khi preview)
- `duration`: tổng độ dài file nguồn tính bằng số nguyên `ms` (bắt buộc với `video` và `audio`)

## track
- `type`: `"video" | "audio" | "text"`
- `muted`, `locked`: boolean (mặc định `false`)
- Thứ tự trong mảng `tracks` là thứ tự lớp vẽ (z-order): track đứng sau vẽ đè lên track đứng trước.
- Hai clip trên cùng một track **không được chồng lấn thời gian** (`prev.startTime + prev.duration <= curr.startTime`).

## clip
| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `id` | `string` | Duy nhất toàn project |
| `name` | `string?` | Nhãn hiển thị trên timeline (vd: `"Cảnh 1"`) |
| `assetId` | `string?` | Tham chiếu tới `assets[]` (tùy chọn nhưng khuyến nghị với media) |
| `src` | `string?` | Đường dẫn / Blob URL nguồn (bắt buộc với track `video`, `audio`) |
| `startTime` | `int >= 0` | Vị trí bắt đầu trên timeline (`ms`) |
| `duration` | `int > 0` | Thời lượng hiển thị trên timeline (`ms`) |
| `trimStart` | `int >= 0` | Điểm bắt đầu cắt trong file nguồn (`ms`) |
| `trimEnd` | `int >= 0` | Điểm kết thúc cắt trong file nguồn (`ms`) |
| `speed` | `number (0..16]` | Tốc độ phát, mặc định `1` |
| `volume` | `number [0..1]` | Âm lượng, mặc định `1` |
| `textContent` | `string?` | Nội dung chữ (bắt buộc không rỗng với track `text`) |
| `textStyle` | `object?` | `{ font, sizePx, color, align, backgroundColor? }` |
| `transform` | `object?` | `{ x, y, scale, rotation, opacity }` |
| `transitionIn` | `object?` | `{ type: "none" \| "fade" \| "slideLeft" \| "zoomIn", durationMs }` |
| `transitionOut` | `object?` | `{ type: "none" \| "fade" \| "slideLeft" \| "zoomIn", durationMs }` |
| `effects` | `array` | `[{ type, params }]` |

### Ràng buộc thời gian
- `trimEnd >= trimStart` (với clip `video`/`audio`: `trimEnd > trimStart`).
- Với clip `video`/`audio`: `trimStart + floor(duration * speed) <= trimEnd`.
- Nếu có `assetId` và `asset.duration`: `trimEnd <= asset.duration`.

## effect.type hiện hỗ trợ
`brightness`, `contrast`, `saturation`, `blur`, `fadeIn`, `fadeOut`, `chromaKey` (`{ enabled, color, similarity, smoothness }`).
Thêm loại mới thì cập nhật đồng thời file này, `packages/schema/src/project.ts`, và `scripts/validate_project.py`.
