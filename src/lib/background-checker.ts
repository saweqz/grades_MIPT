import { getOrCreateSettings, runBackgroundCheck } from "./grades-service";

const CHECK_WINDOW_MS = 60_000;
const MIN_INTERVAL_MS = 4 * 60_000;

interface GlobalWithChecker {
  __miptGradesChecker?: { started: boolean; running: boolean };
}

const g = globalThis as typeof globalThis & GlobalWithChecker;

/**
 * Server-side guardian: every minute it checks whether the last successful
 * verification is older than 5 minutes and, if so, re-reads all five sheets and
 * pushes detected changes to the configured notification channels. This is what makes
 * notifications reliable even when no browser tab is open, and it also resumes
 * checking right after the machine wakes up or the server restarts.
 */
export function ensureBackgroundChecker() {
  if (g.__miptGradesChecker?.started) return;
  g.__miptGradesChecker = { started: true, running: false };

  const tick = async () => {
    const state = g.__miptGradesChecker;
    if (!state || state.running) return;

    try {
      const settings = await getOrCreateSettings();
      if (!settings.autoRefresh) return;

      const last = settings.lastCheckedAt ? settings.lastCheckedAt.getTime() : 0;
      if (Date.now() - last < MIN_INTERVAL_MS) return;

      state.running = true;
      const result = await runBackgroundCheck();
      if (result.newChanges > 0) {
        console.log(
          `[mipt-grades] background check found ${result.newChanges} grade change(s) for ${result.student}` +
            (result.dispatched ? " · notified" : "")
        );
      }
    } catch (err) {
      console.error("[mipt-grades] background checker tick failed:", err);
    } finally {
      const state = g.__miptGradesChecker;
      if (state) state.running = false;
    }
  };

  setInterval(() => {
    void tick();
  }, CHECK_WINDOW_MS);

  // Kick once shortly after boot so a restart resumes checking without a 5 minute gap.
  setTimeout(() => {
    void tick();
  }, 8_000);
}
