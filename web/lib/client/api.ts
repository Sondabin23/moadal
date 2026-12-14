export class ApiError extends Error {
  constructor(message: string, public status: number, public retryAfterSeconds?: number) { super(message); }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api/v1${path}`, { ...options, headers, credentials: "same-origin", cache: "no-store" });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const retry = Number(data.retryAfterSeconds ?? response.headers.get("Retry-After"));
    throw new ApiError(typeof data.error === "string" ? data.error : "요청을 처리하지 못했습니다. 다시 시도해주세요.",
      response.status, response.status === 429 && Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : undefined);
  }
  return data as T;
}

export const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export function formatDate(value: string, options: Intl.DateTimeFormatOptions = { month: "long", day: "numeric" }) {
  return new Intl.DateTimeFormat("ko-KR", options).format(new Date(value));
}

export function localDate(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function localTime(value: string) {
  const date = new Date(value);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function initials(name: string) { return name.trim().slice(0, 2).toUpperCase() || "모"; }

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)}${units[unit]}`;
}
