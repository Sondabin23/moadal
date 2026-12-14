export class HttpError extends Error {
  constructor(public readonly status: number, message: string, public readonly retryAfterSeconds?: number) {
    super(message);
    this.name = "HttpError";
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    const retryAfterSeconds = error.status === 429 ? error.retryAfterSeconds : undefined;
    return Response.json({ error: error.message, ...(retryAfterSeconds ? { retryAfterSeconds } : {}) }, {
      status: error.status,
      headers: retryAfterSeconds ? { "Retry-After": String(retryAfterSeconds) } : undefined,
    });
  }
  console.error("API request failed", error);
  return Response.json(
    { error: "요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요." },
    { status: 500 },
  );
}

/**
 * Origins this request may legitimately come from: the URL the server sees and the
 * Host the browser addressed. A browser always sends the Host it connected to, so a
 * cross-site page cannot make its own Origin match it. Accepting both lets one local
 * server answer on `localhost` and `127.0.0.1` alike (QA BASE-02).
 */
function allowedOrigins(request: Request): Set<string> {
  const url = new URL(request.url);
  const allowed = new Set([url.origin]);
  const host = request.headers.get("host")?.trim();
  if (host && /^[a-z0-9.\-]+(:\d{1,5})?$|^\[[0-9a-f:.]+\](:\d{1,5})?$/i.test(host)) {
    allowed.add(`${url.protocol}//${host.toLowerCase()}`);
  }
  return allowed;
}

/** Reject cross-origin browser writes before touching session-backed state. */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if ((origin && !allowedOrigins(request).has(origin.toLowerCase())) || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new HttpError(403, "허용되지 않은 요청입니다.");
  }
}

/** Bound streamed requests before parsing them, even when Content-Length is absent. */
async function readBodyBytes(request: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) {
    throw new HttpError(413, "입력 내용이 너무 깁니다.");
  }
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, "입력 내용이 너무 깁니다.");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "요청 본문을 읽을 수 없습니다.");
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export async function readJson(request: Request, maxBytes = 16_384): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    throw new HttpError(415, "JSON 요청만 지원합니다.");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await readBodyBytes(request, maxBytes));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "요청 본문을 읽을 수 없습니다.");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "JSON 형식이 올바르지 않습니다.");
  }
}

export async function readImageForm(request: Request): Promise<FormData> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw new HttpError(415, "사진 업로드 형식이 올바르지 않습니다.");
  }
  // The client sends one compact photo and thumbnail per request. Keep this
  // below Vercel's 4.5 MB Function request limit, including multipart framing.
  const bytes = await readBodyBytes(request, 4 * 1024 * 1024);
  try {
    return await new Response(bytes as BodyInit, { headers: { "content-type": contentType } }).formData();
  } catch {
    throw new HttpError(400, "사진 업로드 내용을 읽을 수 없습니다. 다시 시도해주세요.");
  }
}
