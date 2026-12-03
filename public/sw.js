/* global self */
// Service worker for "Оценки МФТИ · Б05-621".
// Responsibilities:
//  1. Run grade checks in the background (periodic sync + reconnect sync) so changes are
//     caught even when no tab is focused.
//  2. Show OS-level notifications through the SW registration (works for installed PWA
//     and background tabs, survives page reloads).
//  3. Broadcast updates to every open tab so all of them refresh instantly.

const PERIODIC_TAG = "mipt-grades-check";
const RECONNECT_TAG = "mipt-grades-reconnect";
const CHECK_ENDPOINT = "/api/check";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      try {
        if ("periodicSync" in self.registration) {
          const tags = await self.registration.periodicSync.getTags();
          if (!tags.includes(PERIODIC_TAG)) {
            await self.registration.periodicSync.register(PERIODIC_TAG, {
              minInterval: 5 * 60 * 1000,
            });
          }
        }
      } catch (err) {
        // Periodic sync requires the app to be installed and permission granted.
      }
    })()
  );
});

async function runCheck(reason) {
  const res = await fetch(CHECK_ENDPOINT, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Check-Reason": reason || "sw" },
  });

  let data = null;
  try {
    data = await res.json();
  } catch (err) {
    data = null;
  }

  // Tell every open tab to refresh its data.
  try {
    const clientList = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    for (const client of clientList) {
      client.postMessage({
        type: "GRADES_CHECKED",
        reason: reason || "sw",
        newChanges: data ? data.newChanges : 0,
        pending: data ? data.pending : 0,
        errorCount: data ? data.errorCount : null,
      });
    }
  } catch (err) {
    // Ignore messaging failures.
  }

  if (data && data.newChanges > 0) {
    await showUpdateNotification(data);
  }

  return data;
}

async function showUpdateNotification(data) {
  const lines = Array.isArray(data.messages) ? data.messages : [];
  const body =
    lines.length > 0
      ? lines.join("\n").slice(0, 240)
      : `Изменились оценки (${data.newChanges}). Студент: ${data.student || ""}`;

  const options = {
    body,
    icon: "/icon.svg",
    badge: "/icon.svg",
    tag: "mipt-grades-updates",
    timestamp: Date.now(),
    requireInteraction: false,
    renotify: true,
    data: { url: "/" },
  };

  try {
    await self.registration.showNotification("Оценки МФТИ · изменились оценки", options);
  } catch (err) {
    // Some platforms reject notifications without user interaction; ignore.
  }
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag === PERIODIC_TAG) {
    event.waitUntil(runCheck("periodic").catch(() => undefined));
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag === RECONNECT_TAG) {
    event.waitUntil(runCheck("reconnect").catch(() => undefined));
  }
});

self.addEventListener("message", (event) => {
  const msg = event.data || {};

  if (msg.type === "CHECK_NOW") {
    event.waitUntil(
      runCheck(msg.reason || "manual")
        .then((data) => {
          if (event.ports && event.ports[0]) event.ports[0].postMessage({ ok: true, data });
        })
        .catch((err) => {
          if (event.ports && event.ports[0])
            event.ports[0].postMessage({ ok: false, error: String(err) });
        })
    );
    return;
  }

  if (msg.type === "SHOW_NOTIFICATION") {
    event.waitUntil(
      showUpdateNotification({
        newChanges: msg.count || 1,
        student: msg.student || "",
        messages: msg.messages || [],
      }).catch(() => undefined)
    );
    return;
  }

  if (msg.type === "SET_PERIODIC") {
    event.waitUntil(
      (async () => {
        try {
          if (!("periodicSync" in self.registration)) return;
          if (msg.enabled) {
            await self.registration.periodicSync.register(PERIODIC_TAG, {
              minInterval: 5 * 60 * 1000,
            });
          } else {
            await self.registration.periodicSync.unregister(PERIODIC_TAG);
          }
        } catch (err) {
          // ignore unsupported / denied
        }
      })()
    );
    return;
  }

  if (msg.type === "REQUEST_RECONNECT_SYNC") {
    event.waitUntil(
      (async () => {
        try {
          if ("sync" in self.registration) {
            await self.registration.sync.register(RECONNECT_TAG);
          }
        } catch (err) {
          // ignore
        }
      })()
    );
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  event.waitUntil(
    (async () => {
      const url = (event.notification.data && event.notification.data.url) || "/";
      const clientList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        if ("focus" in client) {
          await client.focus();
          client.postMessage({ type: "OPEN_NOTIFICATION_CENTER" });
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(url);
      }
    })()
  );
});
