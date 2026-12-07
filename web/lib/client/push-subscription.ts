import { api, json } from "@/lib/client/api";

/** Disconnect this browser when its current account signs out. */
export async function disableCurrentBrowserPush(removeFromServer: boolean): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration || !("pushManager" in registration)) return;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  let removedFromServer = false;
  let removedFromBrowser = false;
  try {
    if (removeFromServer) {
      await api("/notifications/subscriptions", json("DELETE", { endpoint: subscription.endpoint }));
      removedFromServer = true;
    }
  } catch { /* The browser can still revoke this endpoint when the API is unavailable. */ }
  try {
    removedFromBrowser = await subscription.unsubscribe() || !(await registration.pushManager.getSubscription());
  } catch { /* The server removal may already have made this endpoint safe. */ }
  if (!removedFromServer && !removedFromBrowser) {
    throw new Error("브라우저 알림 연결을 해제하지 못했습니다.");
  }
}
