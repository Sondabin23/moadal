import { api } from "@/lib/client/api";
import type { Photo } from "@/components/moadal/types";

export const MAX_PHOTO_INPUT_MIB = 25;
const MAX_INPUT_IMAGE_BYTES = MAX_PHOTO_INPUT_MIB * 1024 * 1024;
// Leave room for the thumbnail and multipart framing below Vercel's 4.5 MB cap.
const MAX_ORIGINAL_BYTES = Math.floor(3.25 * 1024 * 1024);
const MAX_THUMBNAIL_BYTES = 256 * 1024;
const MAX_POST_BYTES = 4 * 1024 * 1024;
const MAX_INTERMEDIATE_IMAGE_BYTES = 64 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 240_000_000;
const MAX_DECODED_PIXELS = 20_000_000;
const MAX_BITMAP_EDGE = 2560;
const HEIC_MIME_TYPES = new Set([
  "image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence",
  "image/x-heic", "image/x-heif",
]);

// Let the picker show supported device photos, including iOS files with an empty MIME type.
// Decoding and server-side re-encoding, not this hint, determine whether a file is accepted.
export const PHOTO_ACCEPT = "image/*,.heic,.heif,.heics,.heifs,.hif,.jfif,.jpe";

/** iOS may leave File.type empty, so the extension matters too. */
export function isHeicCandidate(file: Pick<File, "name" | "type">): boolean {
  return /\.(heic|heif|heics|heifs|hif)$/i.test(file.name) || HEIC_MIME_TYPES.has(file.type.toLowerCase());
}

async function convertHeicToJpeg(file: File): Promise<File> {
  try {
    // Loaded only for HEIC/HEIF. This build does not need unsafe-eval in a CSP.
    const { heicTo, isHeic } = await import("heic-to/csp");
    if (!(await isHeic(file))) throw new Error("HEIC/HEIF 파일 형식이 올바르지 않습니다.");
    const jpeg = await heicTo({ blob: file, type: "image/jpeg", quality: 0.82 });
    if (jpeg.size === 0) throw new Error("JPEG 변환 결과가 비어 있습니다.");
    // HEIC expands when converted to JPEG. Only the compressed source and final
    // upload have user-facing limits; the temporary JPEG is downscaled next.
    if (jpeg.size > MAX_INTERMEDIATE_IMAGE_BYTES) {
      throw new Error("변환한 사진이 기기에서 처리할 수 있는 크기를 초과합니다. 더 작은 사진을 선택해주세요.");
    }
    const base = file.name.replace(/\.(heic|heif|heics|heifs|hif)$/i, "");
    return new File([jpeg], `${base}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
  } catch (cause) {
    if (cause instanceof Error && cause.message.startsWith("변환한 사진이")) throw cause;
    throw new Error(`${file.name} 사진을 JPEG로 변환하지 못했습니다. 다른 사진을 선택하거나 iPhone에서 JPEG로 내보낸 뒤 다시 시도해주세요.`);
  }
}

function exportCanvas(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, mime, quality));
}

function loadImage(file: File): Promise<{ image: HTMLImageElement; release: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const release = () => {
      image.onload = null;
      image.onerror = null;
      URL.revokeObjectURL(url);
    };
    image.onload = () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) resolve({ image, release });
      else {
        release();
        reject(new Error("이미지 크기를 읽을 수 없습니다."));
      }
    };
    image.onerror = () => {
      release();
      reject(new Error("이미지 크기를 읽을 수 없습니다."));
    };
    image.src = url;
  });
}

/** Canvas removes camera EXIF; the server also re-encodes before storing. */
async function reencode(file: File, maxBytes: number, edges: number[], label: string): Promise<File> {
  let loaded: Awaited<ReturnType<typeof loadImage>>;
  try {
    loaded = await loadImage(file);
    const { width, height } = { width: loaded.image.naturalWidth, height: loaded.image.naturalHeight };
    if (width * height > MAX_SOURCE_PIXELS) {
      loaded.release();
      throw new Error(`${file.name} 사진이 기기에서 처리할 수 있는 크기를 초과합니다. 크기를 줄인 뒤 다시 선택해주세요.`);
    }
  } catch (cause) {
    if (cause instanceof Error && cause.message.startsWith(`${file.name} 사진이 기기에서`)) throw cause;
    throw new Error(`${file.name} 사진을 열 수 없습니다. 다른 사진을 선택해주세요.`);
  }
  let bitmap: ImageBitmap | null = null;
  try {
    const { width, height } = { width: loaded.image.naturalWidth, height: loaded.image.naturalHeight };
    const longest = Math.max(width, height);
    // Safari can display an iPhone photo but still reject createImageBitmap or
    // its resize options. Drawing the already loaded image is a safe fallback.
    if (typeof createImageBitmap === "function") {
      try {
        bitmap = longest > MAX_BITMAP_EDGE
          ? await createImageBitmap(file, width >= height
            ? { resizeWidth: MAX_BITMAP_EDGE, resizeQuality: "high" }
            : { resizeHeight: MAX_BITMAP_EDGE, resizeQuality: "high" })
          : await createImageBitmap(file);
      } catch {
        bitmap = null;
      }
    }
    if (bitmap && bitmap.width * bitmap.height > MAX_DECODED_PIXELS) {
      throw new Error(`${file.name} 사진을 안전한 크기로 축소하지 못했습니다. 다른 브라우저에서 다시 시도해주세요.`);
    }
    const drawable = bitmap ?? loaded.image;
    const drawableWidth = bitmap?.width ?? width;
    const drawableHeight = bitmap?.height ?? height;
    let mime: "image/webp" | "image/jpeg" = "image/webp";
    for (const edge of edges) {
      const ratio = Math.min(1, edge / Math.max(drawableWidth, drawableHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(drawableWidth * ratio));
      canvas.height = Math.max(1, Math.round(drawableHeight * ratio));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("사진을 압축할 수 없습니다. 다른 브라우저에서 다시 시도해주세요.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(drawable, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.68, 0.55]) {
        let blob = await exportCanvas(canvas, mime, quality);
        if (mime === "image/webp" && blob?.type !== "image/webp") {
          mime = "image/jpeg";
          blob = await exportCanvas(canvas, mime, quality);
        }
        if (blob?.size && blob.size <= maxBytes && blob.type === mime) {
          const name = `${file.name.replace(/\.[^.]+$/, "")}${label}.${mime === "image/webp" ? "webp" : "jpg"}`;
          return new File([blob], name, { type: mime });
        }
      }
    }
    throw new Error(`${file.name} 사진을 업로드 크기로 압축하지 못했습니다. 사진 크기를 줄여 다시 선택해주세요.`);
  } finally {
    bitmap?.close();
    loaded.release();
  }
}

/** Convert unsupported Apple images, then bound each original for Vercel. */
export async function preparePhotoFiles(files: File[]): Promise<File[]> {
  if (files.length < 1 || files.length > 10) throw new Error("한 번에 사진 10장까지 올릴 수 있습니다.");
  if (files.some(file => file.size === 0 || file.size > MAX_INPUT_IMAGE_BYTES)) {
    throw new Error(`사진은 한 장당 ${MAX_PHOTO_INPUT_MIB}MB 이하여야 합니다.`);
  }
  const prepared: File[] = [];
  for (const file of files) {
    if (file.type.toLowerCase() === "image/svg+xml" || /\.svgz?$/i.test(file.name)) {
      throw new Error(`${file.name} 파일은 사진 형식이 아닙니다. JPG, PNG, HEIC 등 사진을 선택해주세요.`);
    }
    const options = [2560, 2048, 1600, 1280, 960, 720];
    try {
      // iOS Safari may natively decode HEIC; avoid a costly conversion when it can.
      prepared.push(await reencode(file, MAX_ORIGINAL_BYTES, options, ""));
    } catch (cause) {
      if (!isHeicCandidate(file) || !(cause instanceof Error) || !cause.message.includes("사진을 열 수 없습니다")) throw cause;
      const jpeg = await convertHeicToJpeg(file);
      prepared.push(await reencode(jpeg, MAX_ORIGINAL_BYTES, options, ""));
    }
  }
  return prepared;
}

function thumbnail(file: File): Promise<File> {
  return reencode(file, MAX_THUMBNAIL_BYTES, [480, 360, 240], "-thumb");
}

/** Upload one to ten images. calendarDate pins them to a chosen calendar day; eventId links them to a team event. */
export async function uploadPhotoFiles(teamId: string, files: File[], calendarDate?: string, eventId?: string): Promise<Photo[]> {
  if (files.length < 1 || files.length > 10) throw new Error("한 번에 사진 10장까지 올릴 수 있습니다.");
  const uploaded: Photo[] = [];
  try {
    // One photo per POST keeps every request below the hosting payload limit.
    for (const file of files) {
      const [original] = await preparePhotoFiles([file]);
      const thumb = await thumbnail(original);
      const body = new FormData();
      body.append("files", original);
      body.append("thumbnails", thumb);
      if (calendarDate) body.set("calendarDate", calendarDate);
      if (eventId) body.set("eventId", eventId);
      if (original.size + thumb.size + 4096 > MAX_POST_BYTES) {
        throw new Error("사진을 업로드 크기로 압축하지 못했습니다. 사진 크기를 줄여 다시 선택해주세요.");
      }
      const result = await api<{ photos: Photo[] }>(`/teams/${teamId}/photos`, { method: "POST", body });
      uploaded.push(...result.photos);
    }
    return uploaded;
  } catch (error) {
    const cleanup = await Promise.allSettled(uploaded.map(photo =>
      api(`/teams/${teamId}/photos/${photo.id}`, { method: "DELETE" })));
    if (cleanup.some(item => item.status === "rejected")) {
      throw new Error("일부 사진이 등록됐을 수 있습니다. 앨범을 새로고침한 뒤 다시 확인해주세요.");
    }
    throw error;
  }
}
