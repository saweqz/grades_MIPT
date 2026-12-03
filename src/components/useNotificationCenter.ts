"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export type PermissionState = "default" | "granted" | "denied" | "unsupported";

export interface ChannelInfo {
  key: "telegram" | "webhook";
  configured: boolean;
  label: string;
  hint: string;
}

export interface NotifyStatus {
  student: string;
  pendingCount: number;
  historyCount: number;
  lastCheckedAt: string | null;
  errorCount: number;
  autoRefresh: boolean;
  intervalMs: number;
  channels: ChannelInfo[];
  lastNotifyError: string | null;
}

export interface NotifyOutcome {
  delivered: boolean;
  error: string | null;
}

type Listener = () => void;

interface PeriodicSyncManagerLike {
  register: (tag: string, options?: { minInterval?: number }) => Promise<void>;
  unregister: (tag: string) => Promise<void>;
  getTags: () => Promise<string[]>;
}

type RegistrationLike = ServiceWorkerRegistration & {
  periodicSync?: PeriodicSyncManagerLike;
};

type NotificationOptionsWithFlags = NotificationOptions & {
  renotify?: boolean;
  requireInteraction?: boolean;
  timestamp?: number;
  data?: { url: string };
};

const NOTIF_STORAGE_KEY = "mipt_grades_browser_notifs";
const PERIODIC_TAG = "mipt-grades-check";

function hasDOM(): boolean {
  return typeof window !== "undefined";
}

function mapPermissionState(state: string): PermissionState {
  if (state === "granted") return "granted";
  if (state === "denied") return "denied";
  return "default";
}

// ── Permission store (live address-bar changes included) ────────────────────────────
function readPermissionSnapshot(): PermissionState {
  if (!hasDOM() || !("Notification" in window)) return "unsupported";
  return mapPermissionState(Notification.permission);
}

function subscribePermission(onChange: Listener): () => void {
  if (!hasDOM()) return () => {};

  let status: PermissionStatus | null = null;
  let disposed = false;

  try {
    navigator.permissions
      ?.query({ name: "notifications" as PermissionName })
      .then((result) => {
        if (disposed) return;
        status = result;
        result.addEventListener("change", onChange);
        onChange();
      })
      .catch(() => {
        // Permissions API unsupported: fall back to focus/window checks.
      });
  } catch {
    // ignore
  }

  const onFocus = () => onChange();
  window.addEventListener("focus", onFocus);

  return () => {
    disposed = true;
    try {
      status?.removeEventListener("change", onChange);
    } catch {
      // ignore
    }
    window.removeEventListener("focus", onFocus);
  };
}

// ── "User enabled notifications" store backed by localStorage ───────────────────────
const enabledListeners = new Set<Listener>();

function readEnabledSnapshot(): boolean {
  if (!hasDOM()) return false;
  if (!("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  try {
    return window.localStorage.getItem(NOTIF_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeEnabled(onChange: Listener): () => void {
  enabledListeners.add(onChange);
  window.addEventListener?.("storage", onChange);
  return () => {
    enabledListeners.delete(onChange);
    window.removeEventListener?.("storage", onChange);
  };
}

function writeEnabled(next: boolean): void {
  try {
    window.localStorage.setItem(NOTIF_STORAGE_KEY, next ? "1" : "0");
  } catch {
    // storage unavailable (private mode): state still updates for this session
  }
  enabledListeners.forEach((listener) => listener());
}

function getPeriodicSync(
  reg: ServiceWorkerRegistration | null
): PeriodicSyncManagerLike | null {
  if (!reg) return null;
  return (reg as RegistrationLike).periodicSync ?? null;
}

/**
 * Draws a favicon with an unread badge so pending changes stay visible in the tab bar.
 */
function drawFaviconBadge(count: number): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const gradient = ctx.createLinearGradient(6, 4, 58, 60);
    gradient.addColorStop(0, "#2563EB");
    gradient.addColorStop(1, "#1E40AF");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);

    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(32, 34, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(29.5, 14, 5, 38);
    ctx.fillRect(23, 14, 18, 4);
    ctx.fillRect(23, 48, 18, 4);

    const label = count > 99 ? "99+" : String(count);
    const r = label.length > 2 ? 16 : 13;
    ctx.fillStyle = "#E11D48";
    ctx.beginPath();
    ctx.arc(63 - r, r + 1, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 63 - r, r + 2);

    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

export const BACKGROUND_CHECKED_EVENT = "mipt:background-checked";
export const OPEN_CENTER_EVENT = "mipt:open-center";

export interface BackgroundCheckDetail {
  newChanges: number;
  pending: number;
  errorCount: number | null;
}

export function useNotificationCenter(options: {
  autoRefresh: boolean;
  pendingCount: number;
}) {
  const { autoRefresh, pendingCount } = options;

  const permission = useSyncExternalStore(
    subscribePermission,
    readPermissionSnapshot,
    () => "unsupported" as PermissionState
  );
  const enabled = useSyncExternalStore(
    subscribeEnabled,
    readEnabledSnapshot,
    () => false
  );

  const [swReady, setSwReady] = useState(false);
  const [swError, setSwError] = useState<string | null>(null);
  const [registration, setRegistration] =
    useState<ServiceWorkerRegistration | null>(null);
  const [periodicActive, setPeriodicActive] = useState<boolean | null>(null);
  const [status, setStatus] = useState<NotifyStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const enabledRef = useRef(enabled);
  const notificationRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    registrationRef.current = registration;
  }, [registration]);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);



  // ── Service worker: background checks, notifications, tab broadcast ───────────────
  useEffect(() => {
    if (!hasDOM() || !("serviceWorker" in navigator)) return;

    let cancelled = false;

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(async (reg) => {
        if (cancelled) return;
        setRegistration(reg);
        setSwError(null);
        try {
          await navigator.serviceWorker.ready;
        } catch {
          // ready can reject if the registration is replaced; still usable
        }
        if (cancelled) return;
        setSwReady(true);

        const periodic = getPeriodicSync(reg);
        if (!periodic) {
          setPeriodicActive(false);
          return;
        }
        try {
          const tags = await periodic.getTags();
          if (!cancelled) setPeriodicActive(tags.includes(PERIODIC_TAG));
        } catch {
          if (!cancelled) setPeriodicActive(false);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setSwError(
          err instanceof Error ? err.message : "Не удалось зарегистрировать фон."
        );
      });

    const handleMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            type?: string;
            newChanges?: number;
            pending?: number;
            errorCount?: number | null;
          }
        | null;
      if (!data || typeof data.type !== "string") return;

      if (data.type === "GRADES_CHECKED") {
        window.dispatchEvent(
          new CustomEvent<BackgroundCheckDetail>(BACKGROUND_CHECKED_EVENT, {
            detail: {
              newChanges: data.newChanges ?? 0,
              pending: data.pending ?? 0,
              errorCount: data.errorCount ?? null,
            },
          })
        );
      } else if (data.type === "OPEN_NOTIFICATION_CENTER") {
        window.dispatchEvent(new CustomEvent(OPEN_CENTER_EVENT));
      }
    };

    navigator.serviceWorker.addEventListener("message", handleMessage);
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener("message", handleMessage);
    };
  }, []);

  // ── Keep periodic sync aligned with preferences ────────────────────────────────────
  useEffect(() => {
    const periodic = getPeriodicSync(registration);
    if (!periodic) return;

    const want = enabled && permission === "granted" && autoRefresh;

    try {
      registration?.active?.postMessage({ type: "SET_PERIODIC", enabled: want });
    } catch {
      // worker not active yet
    }

    if (want) {
      periodic
        .register(PERIODIC_TAG, { minInterval: 5 * 60 * 1000 })
        .then(() => setPeriodicActive(true))
        .catch(() => setPeriodicActive(false));
    } else {
      periodic
        .unregister(PERIODIC_TAG)
        .then(() => setPeriodicActive(false))
        .catch(() => setPeriodicActive(null));
    }
  }, [registration, enabled, permission, autoRefresh]);

  // ── Favicon unread badge ───────────────────────────────────────────────────────────
  useEffect(() => {
    const link =
      document.querySelector<HTMLLinkElement>("link[rel~='icon']") ??
      document.createElement("link");

    if (pendingCount > 0) {
      const dataUrl = drawFaviconBadge(pendingCount);
      if (dataUrl) link.href = dataUrl;
    } else {
      link.href = "/icon.svg";
    }

    link.rel = "icon";
    if (!link.parentNode) document.head.appendChild(link);
    notificationRef.current = link;
  }, [pendingCount]);

  // ── API ─────────────────────────────────────────────────────────────────────────────
  const showNotification = useCallback(
    async (title: string, body: string): Promise<NotifyOutcome> => {
      if (!("Notification" in window)) {
        return { delivered: false, error: "Браузер не поддерживает уведомления" };
      }
      if (Notification.permission !== "granted") {
        return { delivered: false, error: "Нет разрешения на уведомления" };
      }
      if (!enabledRef.current) {
        return { delivered: false, error: "Уведомления выключены в приложении" };
      }

      const clipped = body.length > 480 ? `${body.slice(0, 477)}…` : body;
      const notificationOptions: NotificationOptionsWithFlags = {
        body: clipped,
        icon: "/icon.svg",
        badge: "/icon.svg",
        tag: "mipt-grades-updates",
        renotify: true,
        requireInteraction: false,
        timestamp: Date.now(),
        data: { url: "/" },
      };

      try {
        const reg = registrationRef.current;
        if (reg) {
          await reg.showNotification(
            title,
            notificationOptions as NotificationOptions
          );
          return { delivered: true, error: null };
        }

        const notification = new Notification(title, {
          body: clipped,
          icon: "/icon.svg",
          tag: "mipt-grades-updates",
        });
        notification.onclick = () => {
          window.focus();
          notification.close();
        };
        return { delivered: true, error: null };
      } catch (err) {
        return {
          delivered: false,
          error:
            err instanceof Error
              ? err.message
              : "Не удалось показать системное уведомление",
        };
      }
    },
    []
  );

  const notifyChanges = useCallback(
    async (messages: string[], student: string): Promise<NotifyOutcome> => {
      if (messages.length === 0) return { delivered: false, error: null };

      const title =
        messages.length === 1
          ? "Оценки МФТИ · изменилась оценка"
          : `Оценки МФТИ · изменений: ${messages.length}`;
      const body = [...messages, `Студент: ${student}`].join("\n");
      const result = await showNotification(title, body);

      if (!result.delivered && registrationRef.current) {
        try {
          registrationRef.current.active?.postMessage({
            type: "REQUEST_RECONNECT_SYNC",
          });
        } catch {
          // ignore
        }
      }
      return result;
    },
    [showNotification]
  );

  const setNotificationsEnabled = useCallback(async (next: boolean) => {
    if (next) {
      if (!("Notification" in window)) return;
      if (Notification.permission !== "granted") {
        const result = await Notification.requestPermission();
        if (result !== "granted") {
          writeEnabled(false);
          return;
        }
      }
    }
    writeEnabled(next);
  }, []);

  const refreshStatus = useCallback(async (): Promise<NotifyStatus | null> => {
    try {
      const res = await fetch("/api/notifications/status", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as NotifyStatus & { error?: string };
      if (json.error) throw new Error(json.error);
      setStatus(json);
      setStatusError(null);
      return json;
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : "Не удалось получить состояние каналов."
      );
      return null;
    }
  }, []);

  const testExternalChannels = useCallback(
    async (): Promise<{
      sent: boolean;
      channels: { key: string; ok: boolean; detail?: string }[];
      error?: string;
    }> => {
      try {
        const res = await fetch("/api/notifications/test", { method: "POST" });
        const json = await res.json();
        await refreshStatus();
        return json as {
          sent: boolean;
          channels: { key: string; ok: boolean; detail?: string }[];
          error?: string;
        };
      } catch (err) {
        return {
          sent: false,
          channels: [],
          error:
            err instanceof Error
              ? err.message
              : "Не удалось отправить тестовое уведомление.",
        };
      }
    },
    [refreshStatus]
  );

  const checkNowViaWorker = useCallback(async (): Promise<boolean> => {
    const active = registrationRef.current?.active ?? null;
    if (!active) return false;

    return new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const timeout = setTimeout(() => resolve(false), 45_000);
      channel.port1.onmessage = () => {
        clearTimeout(timeout);
        resolve(true);
      };
      active.postMessage({ type: "CHECK_NOW", reason: "manual" }, [channel.port1]);
    });
  }, []);

  return {
    swSupported: hasDOM() && "serviceWorker" in navigator,
    swReady,
    swError,
    permission,
    enabled,
    periodicSupported: getPeriodicSync(registration) !== null,
    periodicActive,
    status,
    statusError,
    showNotification,
    notifyChanges,
    setNotificationsEnabled,
    refreshStatus,
    testExternalChannels,
    checkNowViaWorker,
  };
}
