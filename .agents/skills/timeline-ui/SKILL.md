---
name: timeline-ui
description: >-
  Thiết kế và xây dựng giao diện Timeline Editor trong React/Next.js + Tailwind CSS + Zustand (kéo thả clip, cắt/split, trim hai đầu, snap, zoom, playhead, phím tắt, undo/redo).
  Dùng khi: xây dựng hoặc sửa component timeline, track/clip UI, thanh công cụ cắt/xóa, Zustand store cho trạng thái chỉnh sửa timeline, phím tắt editor, hoặc cơ chế hoàn tác/làm lại.
  Không dùng khi: thay đổi định dạng dữ liệu Project JSON cốt lõi (dùng `project-json-schema`), giải mã video/vẽ khung hình Canvas hay đồng bộ âm thanh (dùng `browser-media-engine`), xuất file video đầu ra (dùng `export-pipeline`), hoặc quyết định kiến trúc thư mục (dùng `video-editor-architecture`).
---

# Timeline UI

## Goal
Timeline thao tác mượt ở 60fps, phản ánh chính xác dữ liệu project, hỗ trợ đầy đủ phím tắt chuẩn và mọi thao tác chỉnh sửa đều undo/redo được.

## Instructions
1. Trạng thái project là nguồn sự thật duy nhất (theo `project-json-schema`). UI chỉ render từ Zustand store và dispatch hành động.
2. Mọi thao tác biến đổi project phải là **hàm thuần** trong `packages/engine/src/timeline/`:
   `addClip`, `moveClip`, `trimClip`, `splitClip`, `deleteClip`, `setClipVolume`, `reorderTracks`.
3. Chuyển đổi giữa thời gian (`ms`) và tọa độ hiển thị (`px`) qua một bộ helper duy nhất dựa trên `pxPerMs`:
   - `x = ms * pxPerMs`
   - `ms = Math.round(x / pxPerMs)`
4. **Snap**: khi kéo hoặc trim clip, tự động hút vào mốc `0`, vị trí `playhead`, hoặc mép đầu/cuối clip khác khi khoảng cách `< 8px`.
5. **Undo/Redo**: lưu lịch sử gọn nhẹ (patch hoặc snapshot có giới hạn độ sâu); gộp toàn bộ một lượt kéo chuột (`pointerdown` -> `pointerup`) thành **1 bước undo duy nhất**.
6. Với timeline dài hoặc nhiều clip, chỉ render các clip nằm trong viewport (virtualization / windowing).

## Phím tắt chuẩn
| Phím | Hành động |
|---|---|
| `Space` | Phát / Tạm dừng |
| `S` | Chia (split) clip tại vị trí playhead |
| `Delete` / `Backspace` | Xóa clip đang chọn |
| `Ctrl/Cmd + Z` | Hoàn tác (Undo) |
| `Ctrl/Cmd + Shift + Z` | Làm lại (Redo) |
| `+` / `-` | Phóng to / Thu nhỏ timeline |

## Constraints
- Không mutate trực tiếp project state bên trong React component; luôn gọi qua Zustand actions ủy quyền cho hàm thuần trong `packages/engine`.
- Không cho phép clip chồng lấn trên cùng một track sau khi di chuyển hoặc trim.
- Không lưu UI state (zoom, scroll, selection) vào project JSON.
- Mọi nút chỉ có icon phải có `aria-label` rõ ràng để hỗ trợ accessibility.
