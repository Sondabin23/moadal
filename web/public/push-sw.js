self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch { payload = { body: event.data?.text() || "" }; }
  if (typeof payload !== "object" || payload === null) payload = { body: String(payload) };
  const notification = payload.notification || payload;
  const title = typeof notification.title === "string" ? notification.title : "모아달 일정 알림";
  const body = typeof notification.body === "string" ? notification.body : "새 일정 알림이 도착했어요.";
  const candidate = typeof notification.url === "string" && notification.url.startsWith("/") ? new URL(notification.url, self.location.origin) : new URL("/", self.location.origin);
  const path = candidate.origin === self.location.origin ? candidate.pathname + candidate.search + candidate.hash : "/";
  event.waitUntil(self.registration.showNotification(title, { body, icon: "/favicon.svg", badge: "/favicon.svg", data: { url: path }, tag: typeof notification.id === "string" ? notification.id : undefined }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const path = event.notification.data?.url || "/";
  const candidate = new URL(path, self.location.origin);
  const target = candidate.origin === self.location.origin ? candidate.href : self.location.origin + "/";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) {
      if (existing.url !== target && "navigate" in existing) await existing.navigate(target);
      return existing.focus();
    }
    return self.clients.openWindow(target);
  })());
});
