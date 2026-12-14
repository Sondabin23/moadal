"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, BellRing, Check, RefreshCw, X } from "lucide-react";
import { api, json } from "@/lib/client/api";

type EventNotification = {
  id: string;
  eventId: string | null;
  photoId?: string | null;
  teamId: string | null;
  kind: string;
  title: string;
  body: string;
  dueAt: string;
  readAt: string | null;
};

type NotificationResponse = { notifications: EventNotification[]; unreadCount: number };
type PushConfig = { available: boolean; publicKey: string | null };

function applicationServerKey(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const decoded = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  const bytes = new Uint8Array(new ArrayBuffer(decoded.length));
  for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
  return bytes;
}

function timeLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("ko-KR", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

export default function NotificationCenter({ onOpenEvent, onOpenPhoto }: { onOpenEvent?: (teamId: string, eventId: string) => void; onOpenPhoto?: (teamId: string, photoId: string) => void }) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<EventNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pushConfig, setPushConfig] = useState<PushConfig | null>(null);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const loadId = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++loadId.current;
    try {
      const result = await api<NotificationResponse>("/notifications");
      if (requestId !== loadId.current) return;
      setNotifications(Array.isArray(result.notifications) ? result.notifications : []);
      setUnreadCount(Math.max(0, Number(result.unreadCount) || 0));
      setError("");
    } catch (cause) {
      if (requestId === loadId.current) setError(cause instanceof Error ? cause.message : "알림을 불러오지 못했습니다.");
    } finally {
      if (requestId === loadId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const requestIds = loadId;
    const initial = window.setTimeout(() => { void load(); }, 0);
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    const onFocus = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(onVisible, 30_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      requestIds.current++;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    void api<PushConfig>("/notifications/push-config").then(async config => {
      if (cancelled) return;
      setPushConfig(config);
      if (config.available && "serviceWorker" in navigator && "PushManager" in window) {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = await registration?.pushManager.getSubscription();
        if (!cancelled) setPushSubscribed(Boolean(subscription));
      }
    }).catch(() => { if (!cancelled) setPushConfig({ available: false, publicKey: null }); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  async function markRead(item: EventNotification) {
    if (!item.readAt) {
      try {
        await api(`/notifications/${encodeURIComponent(item.id)}/read`, json("PATCH"));
        setNotifications(current => current.map(entry => entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry));
        setUnreadCount(current => Math.max(0, current - 1));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "알림을 읽음으로 표시하지 못했습니다.");
      }
    }
    if (item.teamId && item.eventId && onOpenEvent) {
      setOpen(false);
      onOpenEvent(item.teamId, item.eventId);
    } else if (item.teamId && item.photoId && onOpenPhoto) {
      setOpen(false);
      onOpenPhoto(item.teamId, item.photoId);
    }
  }

  async function togglePush() {
    if (pushBusy || !pushConfig?.available || !pushConfig.publicKey) return;
    setPushBusy(true);
    setPushError("");
    try {
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window) || !window.isSecureContext) {
        throw new Error("이 브라우저에서는 푸시 알림을 사용할 수 없습니다.");
      }
      if (pushSubscribed) {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription) {
          await api("/notifications/subscriptions", json("DELETE", { endpoint: subscription.endpoint }));
          await subscription.unsubscribe();
        }
        setPushSubscribed(false);
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("브라우저 알림 권한이 허용되지 않았습니다.");
      const registration = await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(pushConfig.publicKey) });
      const keys = subscription.toJSON().keys;
      if (!keys?.p256dh || !keys.auth) throw new Error("브라우저의 푸시 구독 정보를 가져오지 못했습니다.");
      try {
        await api("/notifications/subscriptions", json("POST", { endpoint: subscription.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, expirationTime: subscription.expirationTime }));
      } catch (cause) {
        if (!existing) await subscription.unsubscribe();
        throw cause;
      }
      setPushSubscribed(true);
    } catch (cause) {
      setPushError(cause instanceof Error ? cause.message : "푸시 알림을 설정하지 못했습니다.");
    } finally {
      setPushBusy(false);
    }
  }

  const pushSupported = typeof window !== "undefined" && window.isSecureContext && "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;

  return <div className="notification-center" ref={rootRef}>
    <button type="button" className="notification-bell icon-button" aria-label={`알림${unreadCount ? `, 읽지 않은 알림 ${unreadCount}개` : ""}`} aria-expanded={open} aria-controls="notification-center-panel" onClick={() => { setOpen(value => !value); if (!open) void load(); }}>
      {unreadCount ? <BellRing size={19} /> : <Bell size={19} />}
      {unreadCount > 0 && <span className="notification-badge" aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span>}
    </button>
    {open && <section id="notification-center-panel" className="notification-panel" aria-label="알림함">
      <div className="notification-panel-head"><div><strong>알림함</strong><span>{unreadCount ? `읽지 않은 알림 ${unreadCount}개` : "새 알림이 없어요"}</span></div><button type="button" className="icon-button" aria-label="알림함 닫기" onClick={() => setOpen(false)}><X size={17} /></button></div>
      <div className="notification-list" aria-live="polite">
        {loading ? <p className="notification-empty">알림을 불러오는 중...</p> : notifications.length ? notifications.map(item => <button key={item.id} type="button" className={`notification-item${item.readAt ? "" : " unread"}`} onClick={() => void markRead(item)}>
          <span className="notification-item-icon">{item.readAt ? <Check size={16} /> : <Bell size={16} />}</span>
          <span className="notification-item-copy"><strong>{item.title}</strong><span>{item.body}</span><small>{timeLabel(item.dueAt)}</small></span>
        </button>) : <p className="notification-empty">아직 도착한 알림이 없어요.</p>}
      </div>
      {error && <p className="notification-error" role="alert">{error} <button type="button" onClick={() => void load()}><RefreshCw size={13} /> 다시 시도</button></p>}
      <div className="notification-push"><div><strong>브라우저 푸시 알림</strong><p>{pushConfig?.available && pushConfig.publicKey ? pushSupported ? "앱을 열지 않아도 일정·댓글 알림을 받을 수 있어요." : "현재 브라우저에서 사용할 수 없어요." : "푸시 알림 준비 중이에요. 앱 안의 알림함은 사용할 수 있어요."}</p></div><button type="button" className="secondary-button small" disabled={!pushConfig?.available || !pushConfig.publicKey || !pushSupported || pushBusy} onClick={() => void togglePush()}>{!pushConfig?.available ? "준비 중" : pushBusy ? "처리 중..." : pushSubscribed ? "끄기" : "켜기"}</button></div>
      {pushError && <p className="notification-error" role="alert">{pushError}</p>}
    </section>}
  </div>;
}
