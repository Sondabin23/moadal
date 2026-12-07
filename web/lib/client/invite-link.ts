/** Keep invitation codes in the URL fragment so they are not sent in HTTP requests. */
export function inviteCodeFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.hash.slice(1)).get("invite")?.trim().toUpperCase() ?? "";
  return /^[A-Z0-9]{6,12}$/.test(raw) ? raw : null;
}

export function inviteLink(code: string): string {
  const url = new URL("/", window.location.origin);
  url.hash = new URLSearchParams({ invite: code }).toString();
  return url.toString();
}

export function clearInviteCodeFromLocation(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const params = new URLSearchParams(url.hash.slice(1));
  if (!params.has("invite")) return;
  params.delete("invite");
  url.hash = params.toString();
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}
