"use client";

import {
  AlertCircle,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Clock,
  History,
  ListChecks,
  RefreshCw,
  Trophy,
  WifiOff,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  DashboardPayload,
  GradeChangeItem,
  MathScoreMode,
  cleanDecimal,
  formatScore,
  normalizeName,
} from "@/lib/types";
import { ChangeNoticeBanner } from "./ChangeNoticeBanner";
import { CourseCardsGrid } from "./CourseCardsGrid";
import { CourseRankingView } from "./CourseRankingView";
import { CourseWorksView } from "./CourseWorksView";
import { MathPercentilesStrip } from "./MathPercentilesStrip";
import { SettingsAndHistoryDrawer } from "./SettingsAndHistoryDrawer";
import { StudentSelector } from "./StudentSelector";
import {
  BACKGROUND_CHECKED_EVENT,
  OPEN_CENTER_EVENT,
  useNotificationCenter,
  type BackgroundCheckDetail,
} from "./useNotificationCenter";

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_STUDENT = (process.env.NEXT_PUBLIC_MIPT_STUDENT ?? "");
const PROMPT_DISMISS_KEY = "mipt_grades_notif_prompt_dismissed";
const emptySubscribe = () => () => {};

interface GradesDashboardProps {
  initialData: DashboardPayload | null;
  initialError?: string | null;
}

const promptListeners = new Set<() => void>();

function readPromptDismissed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(PROMPT_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribePromptDismissed(listener: () => void): () => void {
  promptListeners.add(listener);
  return () => {
    promptListeners.delete(listener);
  };
}

function writePromptDismissed(): void {
  try {
    window.sessionStorage.setItem(PROMPT_DISMISS_KEY, "1");
  } catch {
    // ignore
  }
  promptListeners.forEach((listener) => listener());
}

function formatCheckTime(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function GradesDashboard({
  initialData,
  initialError = null,
}: GradesDashboardProps) {
  const [data, setData] = useState<DashboardPayload | null>(initialData);
  const [studentInput, setStudentInput] = useState<string>(
    initialData?.student ?? DEFAULT_STUDENT
  );
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [showRanking, setShowRanking] = useState<boolean>(false);
  const [mathMode, setMathMode] = useState<MathScoreMode>("combined");

  const [busy, setBusy] = useState<boolean>(!initialData && !initialError);
  const [acknowledging, setAcknowledging] = useState<boolean>(false);
  const [statusOverride, setStatusOverride] = useState<string | null>(
    initialError
  );
  const [online, setOnline] = useState<boolean>(true);
  const [toast, setToast] = useState<{
    title: string;
    body: string;
    tone: "info" | "error" | "warn";
  } | null>(null);

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<"settings" | "history">(
    "settings"
  );

  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const nextCheckAtRef = useRef<number>(0);
  const [nextCheckAt, setNextCheckAt] = useState<number | null>(null);

  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  const activeStudentRef = useRef<string>(
    initialData?.student ?? DEFAULT_STUDENT
  );

  // ── Notification center (service worker + permission + OS notifications) ─────
  const notifications = useNotificationCenter({
    autoRefresh: data?.autoRefresh ?? true,
    pendingCount: data?.pendingChanges.length ?? 0,
  });

  const { notifyChanges, refreshStatus, setNotificationsEnabled } = notifications;

  const formattedTime = useMemo(
    () => (isHydrated ? formatCheckTime(data?.lastCheckedAt ?? null) : null),
    [isHydrated, data?.lastCheckedAt]
  );

  // Unread counter in the tab title
  useEffect(() => {
    const count = data?.pendingChanges.length ?? 0;
    document.title =
      count > 0 ? `(${count}) Оценки МФТИ · Б05-621` : "Оценки МФТИ · Б05-621";
  }, [data?.pendingChanges.length]);

  // Online / offline tracking
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // Auto-dismiss toasts
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(id);
  }, [toast]);

  // One-time soft prompt for browser notifications (never a blocking modal)
  const promptDismissed = useSyncExternalStore(
    subscribePromptDismissed,
    readPromptDismissed,
    () => false
  );

  const promptNotif =
    isHydrated &&
    !promptDismissed &&
    notifications.permission === "default" &&
    !notifications.enabled;

  // ── Data sync ─────────────────────────────────────────────────────────────────
  const runSync = useCallback(
    async (
      targetStudent: string,
      options?: { forceLive?: boolean; silent?: boolean }
    ) => {
      const cleaned = targetStudent.trim();
      if (!cleaned || busyRef.current) return;

      const forceLive = options?.forceLive ?? true;
      busyRef.current = true;
      setBusy(true);
      if (!options?.silent) setStatusOverride(null);

      try {
        const res = await fetch("/api/grades", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ student: cleaned, forceLive }),
        });

        const json = (await res.json()) as DashboardPayload & {
          error?: string;
        };
        if (!res.ok || json.error) {
          throw new Error(json.error ?? "Не удалось завершить проверку.");
        }

        setData(json);
        setStudentInput(json.student);
        activeStudentRef.current = json.student;
        setStatusOverride(null);
        setOnline(true);

        nextCheckAtRef.current = Date.now() + REFRESH_INTERVAL_MS;
        setNextCheckAt(nextCheckAtRef.current);

        await refreshStatus();

        const newChanges: GradeChangeItem[] = json.newChanges ?? [];
        if (newChanges.length > 0) {
          const messages = newChanges.map((c) => c.message);
          const outcome = await notifyChanges(messages, json.student);

          setToast({
            title: "Изменились оценки",
            body:
              (newChanges.length === 1
                ? messages[0]
                : `Обновлено оценок: ${newChanges.length}`) +
              (outcome.delivered
                ? " · отправлено в уведомления"
                : json.dispatchedNotify
                ? " · отправлено во внешний канал"
                : " · смотри блок «Изменились оценки»"),
            tone: outcome.delivered || json.dispatchedNotify ? "info" : "warn",
          });
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Ошибка подключения к серверу.";
        setStatusOverride(`Не удалось завершить проверку: ${msg}`);
        if (!options?.silent) {
          setToast({ title: "Ошибка обновления", body: msg, tone: "error" });
        }
        // Retry soon instead of waiting the full 5 minutes.
        nextCheckAtRef.current = Date.now() + 60_000;
        setNextCheckAt(nextCheckAtRef.current);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [notifyChanges, refreshStatus]
  );

  // React to checks performed by the service worker (periodic sync / reconnect) and by
  // the click on a system notification.
  useEffect(() => {
    const handleBackgroundChecked = (event: Event) => {
      const detail = (event as CustomEvent<BackgroundCheckDetail>).detail;
      if (!detail) return;
      if (detail.newChanges > 0 || detail.pending > 0) {
        void runSync(activeStudentRef.current, {
          forceLive: false,
          silent: detail.newChanges === 0,
        });
      }
    };

    const handleOpenCenter = () => {
      setDrawerTab("history");
      setDrawerOpen(true);
    };

    window.addEventListener(BACKGROUND_CHECKED_EVENT, handleBackgroundChecked);
    window.addEventListener(OPEN_CENTER_EVENT, handleOpenCenter);
    return () => {
      window.removeEventListener(BACKGROUND_CHECKED_EVENT, handleBackgroundChecked);
      window.removeEventListener(OPEN_CENTER_EVENT, handleOpenCenter);
    };
  }, [runSync]);

  // Initial client fetch when SSR had nothing to show
  useEffect(() => {
    if (!initialData && !initialError) {
      const id = window.setTimeout(() => {
        void runSync(DEFAULT_STUDENT, { forceLive: false });
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [initialData, initialError, runSync]);

  // Schedule the first countdown anchor from SSR data
  useEffect(() => {
    if (nextCheckAtRef.current === 0) {
      nextCheckAtRef.current = Date.now() + REFRESH_INTERVAL_MS;
      setNextCheckAt(nextCheckAtRef.current);
    }
  }, []);

  // ── 5-minute auto-check + wake-from-sleep recovery ─────────────────────────────
  const autoRefresh = data?.autoRefresh ?? true;

  useEffect(() => {
    if (!autoRefresh) return;

    const tick = () => {
      if (Date.now() < nextCheckAtRef.current) return;
      nextCheckAtRef.current = Date.now() + REFRESH_INTERVAL_MS;
      setNextCheckAt(nextCheckAtRef.current);
      if (busyRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      void runSync(activeStudentRef.current, {
        forceLive: true,
        silent: true,
      });
    };

    const interval = window.setInterval(tick, 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    const onOnline = () => tick();

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [autoRefresh, runSync]);

  // ── Actions ─────────────────────────────────────────────────────────────────────
  const handleAcknowledge = useCallback(async () => {
    if (!data || acknowledging || data.pendingChanges.length === 0) return;
    setAcknowledging(true);
    try {
      const res = await fetch("/api/changes/acknowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student: data.student }),
      });
      const json = (await res.json()) as {
        pendingChanges?: GradeChangeItem[];
        recentHistory?: GradeChangeItem[];
        error?: string;
      };
      if (!res.ok || json.error) {
        throw new Error(
          json.error ?? "Не удалось сохранить отметку о просмотре."
        );
      }
      setData((prev) =>
        prev
          ? {
              ...prev,
              pendingChanges: json.pendingChanges ?? [],
              recentHistory: json.recentHistory ?? prev.recentHistory,
            }
          : prev
      );
      await refreshStatus();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Не удалось сохранить отметку о просмотре.";
      setStatusOverride(`Не удалось сохранить отметку о просмотре. ${msg}`);
      setToast({ title: "Ошибка сохранения", body: msg, tone: "error" });
    } finally {
      setAcknowledging(false);
    }
  }, [acknowledging, data, refreshStatus]);

  const handleToggleAutoRefresh = useCallback(
    async (next: boolean) => {
      setData((prev) => (prev ? { ...prev, autoRefresh: next } : prev));
      if (next) {
        nextCheckAtRef.current = Date.now() + 5_000;
        setNextCheckAt(nextCheckAtRef.current);
      }
      try {
        await fetch("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoRefresh: next }),
        });
        await refreshStatus();
      } catch {
        setData((prev) => (prev ? { ...prev, autoRefresh: !next } : prev));
      }
    },
    [refreshStatus]
  );

  const handleForceCheck = useCallback(async () => {
    if (busyRef.current) return;
    setToast(null);
    await runSync(studentInput.trim() || activeStudentRef.current, {
      forceLive: true,
    });
    // Immediately reflect anything the worker may have found in parallel.
    await notifications.refreshStatus();
  }, [notifications, runSync, studentInput]);

  const dismissPrompt = useCallback(
    (enable: boolean) => {
      writePromptDismissed();
      if (enable) void setNotificationsEnabled(true);
    },
    [setNotificationsEnabled]
  );

  // ── Derived view data ───────────────────────────────────────────────────────────
  const activeStudent = data?.student ?? DEFAULT_STUDENT;
  const studentNormalized =
    data?.studentNormalized ?? normalizeName(activeStudent);
  const selectedCourse = data?.courses[selectedIndex] ?? null;
  const pendingCount = data?.pendingChanges.length ?? 0;

  const overviewStats = useMemo(() => {
    if (!data) return null;
    const valid = data.courses.filter(
      (c) => c.error === null && c.percentage !== null
    );
    if (valid.length === 0) return null;
    return {
      avgPct: cleanDecimal(
        valid.reduce((sum, c) => sum + (c.percentage ?? 0), 0) / valid.length
      ),
      validCount: valid.length,
      total: data.courses.length,
    };
  }, [data]);

  const activeRanking = useMemo(() => {
    if (!data) return null;
    if (selectedIndex === 2) {
      if (mathMode === "tests") return data.mathTestsRanking;
      if (mathMode === "homework") return data.mathHomeworkRanking;
      return data.rankings[2];
    }
    return data.rankings[selectedIndex] ?? null;
  }, [data, selectedIndex, mathMode]);

  const selectedOwnPlace = useMemo(() => {
    const baseRanking = data?.rankings[selectedIndex];
    if (!baseRanking) return null;
    return (
      baseRanking.find((e) => normalizeName(e.student) === studentNormalized)
        ?.place ?? null
    );
  }, [data, selectedIndex, studentNormalized]);

  const statusText = useMemo(() => {
    if (!online) return "Нет подключения — проверка возобновится автоматически.";
    if (busy) return "Проверяю ведомости…";
    if (statusOverride) return statusOverride;
    if (!data) return "Загрузка ведомостей…";
    const prefix = formattedTime
      ? `Проверено ${formattedTime}`
      : "Ведомости загружены";
    const suffix =
      data.errorCount === 0
        ? `все ${data.courses.length} ведомости`
        : `недоступно ведомостей: ${data.errorCount}`;
    return `${prefix} · ${suffix}`;
  }, [online, busy, statusOverride, data, formattedTime]);

  const notifBadge =
    pendingCount > 0
      ? "unread"
      : notifications.enabled && notifications.permission === "granted"
      ? "on"
      : null;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-slate-200/75 bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-3 px-4 py-3 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-blue-800 text-white shadow-[0_3px_10px_-2px_rgba(37,99,235,0.45)]">
                <svg viewBox="0 0 32 32" fill="none" className="h-5 w-5" aria-hidden="true">
                  <circle cx="16" cy="16" r="7.2" stroke="currentColor" strokeWidth="2.4" />
                  <rect x="14.75" y="4.5" width="2.5" height="23" rx="1.25" fill="currentColor" />
                  <rect x="11" y="4.5" width="10" height="2.2" rx="1.1" fill="currentColor" />
                  <rect x="11" y="25.3" width="10" height="2.2" rx="1.1" fill="currentColor" />
                </svg>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[16px] font-bold tracking-tight text-slate-900">
                  Оценки МФТИ
                </span>
                <span className="rounded-lg bg-blue-50 px-2 py-0.5 text-[11.5px] font-semibold text-blue-700 ring-1 ring-blue-200/60">
                  {data?.groupName ?? "Б05-621"}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setDrawerTab(pendingCount > 0 ? "history" : "settings");
                setDrawerOpen(true);
              }}
              aria-label="Уведомления и журнал изменений"
              className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 md:hidden"
            >
              {pendingCount > 0 ? (
                <BellRing className="h-4 w-4 text-blue-600" />
              ) : (
                <Bell className="h-4 w-4" />
              )}
              {pendingCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white tabular-nums">
                  {pendingCount}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <StudentSelector
              value={studentInput}
              activeStudent={activeStudent}
              students={data?.groupStudents ?? []}
              disabled={busy}
              onChange={setStudentInput}
              onSubmit={(student) => {
                const isSame =
                  normalizeName(student) === normalizeName(activeStudent);
                void runSync(student, { forceLive: !isSame });
              }}
            />

            <button
              type="button"
              disabled={busy || studentInput.trim().length === 0}
              onClick={() => void handleForceCheck()}
              className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-blue-600 px-4 text-[13.5px] font-semibold text-white shadow-[0_2px_8px_-2px_rgba(37,99,235,0.5)] transition-all hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-65"
            >
              <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">
                {busy ? "Обновляю…" : "Обновить"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDrawerTab(pendingCount > 0 ? "history" : "settings");
                setDrawerOpen(true);
              }}
              title="Уведомления, автопроверка и история"
              aria-label="Уведомления, автопроверка и история"
              className="relative hidden h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 md:flex"
            >
              {notifBadge === "unread" ? (
                <BellRing className="h-[18px] w-[18px] text-blue-600" />
              ) : notifBadge === "on" ? (
                <BellRing className="h-[18px] w-[18px] text-slate-600" />
              ) : (
                <BellOff className="h-[18px] w-[18px] text-slate-400" />
              )}
              {pendingCount > 0 ? (
                <span className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white shadow-xs tabular-nums">
                  {pendingCount}
                </span>
              ) : null}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1120px] flex-1 px-4 pt-6 pb-12 sm:px-6 sm:pt-8">
        {data && (
          <ChangeNoticeBanner
            changes={data.pendingChanges}
            acknowledging={acknowledging}
            onAcknowledge={handleAcknowledge}
          />
        )}

        {promptNotif && (
          <div className="animate-fade-in mb-5 flex flex-col items-start justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-2xs sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <Bell className="h-4 w-4" />
              </span>
              <div>
                <div className="text-[14px] font-semibold text-slate-900">
                  Включить системные уведомления?
                </div>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-slate-500">
                  Приложения на телефоне и компьютере будут получать сообщение об
                  изменении оценок, даже когда вкладка свёрнута. Блок «Изменились
                  оценки» работает в любом случае.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
              <button
                type="button"
                onClick={() => dismissPrompt(false)}
                className="cursor-pointer rounded-xl px-3 py-2 text-[13px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                Не сейчас
              </button>
              <button
                type="button"
                onClick={() => dismissPrompt(true)}
                className="cursor-pointer rounded-xl bg-blue-600 px-4 py-2 text-[13px] font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
              >
                Включить
              </button>
            </div>
          </div>
        )}

        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-[25px] font-bold tracking-tight text-slate-900 sm:text-[28px]">
              Мои результаты
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-slate-500">
              {busy ? (
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-blue-600" />
              ) : !online || statusOverride || (data && data.errorCount > 0) ? (
                <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              )}
              <span className="tabular-nums">{statusText}</span>
              {autoRefresh && nextCheckAt !== null && (
                <span className="hidden items-center gap-1 text-slate-400 sm:inline-flex">
                  ·
                  <Clock className="h-3 w-3" />
                  <NextCheckCountdown target={nextCheckAt} />
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {overviewStats && (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 py-1.5 text-[12.5px] text-slate-600 shadow-2xs tabular-nums">
                <span>Средний результат:</span>
                <strong className="font-semibold text-slate-900">
                  {formatScore(overviewStats.avgPct)} %
                </strong>
                <span className="text-slate-400">
                  · {overviewStats.validCount}/{overviewStats.total}
                </span>
              </div>
            )}

            {data && data.recentHistory.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("history");
                  setDrawerOpen(true);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 py-1.5 text-[12.5px] font-medium text-slate-600 shadow-2xs transition-colors hover:border-slate-300 hover:text-slate-900"
              >
                <History className="h-3.5 w-3.5 text-slate-400" />
                История ({data.recentHistory.length})
              </button>
            )}
          </div>
        </div>

        {!data ? (
          <div className="space-y-5">
            {statusOverride ? (
              <div className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-xs">
                <p className="text-[14.5px] font-medium text-slate-800">
                  {statusOverride}
                </p>
                <p className="mt-1.5 text-[12.5px] text-slate-500">
                  Сохранённые ранее оценки не потеряются — приложение продолжит
                  проверять ведомости каждые 5 минут.
                </p>
                <button
                  type="button"
                  onClick={() => void runSync(studentInput || DEFAULT_STUDENT, { forceLive: true })}
                  className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-blue-700"
                >
                  <RefreshCw className="h-4 w-4" />
                  Попробовать снова
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  {[0, 1, 2, 3, 4].map((k) => (
                    <div
                      key={k}
                      className="h-[168px] animate-pulse rounded-2xl border border-slate-200/75 bg-white p-5"
                    >
                      <div className="h-4 w-28 rounded bg-slate-100" />
                      <div className="mt-7 h-8 w-24 rounded bg-slate-100" />
                      <div className="mt-5 h-2 w-full rounded-full bg-slate-100" />
                    </div>
                  ))}
                </div>
                <div className="h-72 animate-pulse rounded-3xl border border-slate-200/75 bg-white" />
              </>
            )}
          </div>
        ) : (
          <>
            <CourseCardsGrid
              courses={data.courses}
              rankings={data.rankings}
              studentNormalized={studentNormalized}
              selectedIndex={selectedIndex}
              onSelect={setSelectedIndex}
            />

            {selectedCourse && (
              <section
                aria-label={`Подробности по предмету ${selectedCourse.name}`}
                className="mt-6 overflow-hidden rounded-3xl border border-slate-200/85 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03),0_14px_34px_-16px_rgba(15,23,42,0.08)]"
              >
                <div className="flex flex-col justify-between gap-3.5 border-b border-slate-100 px-5 py-4.5 sm:flex-row sm:items-center sm:px-6">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-[19px] font-bold tracking-tight text-slate-900 sm:text-[21px]">
                      {selectedCourse.name}
                    </h2>

                    {!selectedCourse.error && selectedCourse.score !== null && (
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[12.5px] font-semibold text-slate-700 tabular-nums">
                        {formatScore(selectedCourse.score)} /{" "}
                        {formatScore(selectedCourse.max)}
                        {selectedCourse.percentage !== null && (
                          <span className="text-slate-400">
                            {" "}
                            · {formatScore(selectedCourse.percentage)} %
                          </span>
                        )}
                      </span>
                    )}

                    {selectedOwnPlace !== null && (
                      <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-[12.5px] font-semibold text-blue-700 tabular-nums">
                        Место #{selectedOwnPlace}
                      </span>
                    )}
                  </div>

                  <div className="inline-flex self-start rounded-xl bg-slate-100 p-1 sm:self-center">
                    <button
                      type="button"
                      onClick={() => setShowRanking(false)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-all ${
                        !showRanking
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      Мои баллы
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRanking(true)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-all ${
                        showRanking
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Trophy className="h-3.5 w-3.5" />
                      Рейтинг {data.groupName}
                    </button>
                  </div>
                </div>

                {selectedIndex === 2 && (
                  <MathPercentilesStrip
                    studentNormalized={studentNormalized}
                    combinedRanking={data.rankings[2]}
                    testsRanking={data.mathTestsRanking}
                    homeworkRanking={data.mathHomeworkRanking}
                    activeMathMode={mathMode}
                    showRanking={showRanking}
                    onSelectMode={(mode) => {
                      setMathMode(mode);
                      setShowRanking(true);
                    }}
                  />
                )}

                {showRanking ? (
                  <CourseRankingView
                    courseIndex={selectedIndex}
                    courseUrl={selectedCourse.url}
                    ranking={activeRanking}
                    studentNormalized={studentNormalized}
                    mathMode={mathMode}
                    onChangeMathMode={setMathMode}
                    onSelectStudent={(classmate) => {
                      setStudentInput(classmate);
                      void runSync(classmate, { forceLive: false });
                    }}
                  />
                ) : (
                  <CourseWorksView
                    key={selectedCourse.index}
                    course={selectedCourse}
                  />
                )}
              </section>
            )}
          </>
        )}
      </main>

      <footer className="border-t border-slate-200/60 bg-white/50">
        <div className="mx-auto flex max-w-[1120px] flex-col items-center justify-between gap-2 px-4 py-4 text-[12px] text-slate-400 sm:flex-row sm:px-6">
          <div className="flex items-center gap-1.5">
            {!online ? (
              <WifiOff className="h-3.5 w-3.5 text-amber-500" />
            ) : (
              <Clock className="h-3.5 w-3.5" />
            )}
            <span>
              {!online
                ? "Нет сети: проверка продолжится автоматически при подключении."
                : autoRefresh
                ? `Автопроверка всех ${data?.courses.length ?? 5} ведомостей каждые 5 минут + фоновая проверка на сервере.`
                : "Автопроверка отключена — используй кнопку «Обновить»."}
            </span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setDrawerTab("settings");
                setDrawerOpen(true);
              }}
              className="cursor-pointer transition-colors hover:text-slate-700"
            >
              Уведомления и правила
            </button>
            <button
              type="button"
              onClick={() => {
                setDrawerTab("history");
                setDrawerOpen(true);
              }}
              className="cursor-pointer transition-colors hover:text-slate-700"
            >
              Журнал изменений
            </button>
          </div>
        </div>
      </footer>

      <SettingsAndHistoryDrawer
        open={drawerOpen}
        tab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => setDrawerOpen(false)}
        student={activeStudent}
        autoRefresh={autoRefresh}
        onToggleAutoRefresh={handleToggleAutoRefresh}
        nextCheckAt={autoRefresh ? nextCheckAt : null}
        notificationsEnabled={notifications.enabled}
        notificationPermission={notifications.permission}
        onToggleNotifications={(next) => void notifications.setNotificationsEnabled(next)}
        periodicSupported={notifications.periodicSupported}
        periodicActive={notifications.periodicActive}
        swError={notifications.swError}
        swReady={notifications.swReady}
        swSupported={notifications.swSupported}
        status={notifications.status}
        statusError={notifications.statusError}
        onRefreshStatus={() => void notifications.refreshStatus()}
        onTestExternal={notifications.testExternalChannels}
        onCheckNow={() => void handleForceCheck()}
        checking={busy}
        history={data?.recentHistory ?? []}
        pendingCount={pendingCount}
        onAcknowledgeAll={handleAcknowledge}
        acknowledging={acknowledging}
      />

      {toast && (
        <div
          role="status"
          className={`animate-fade-in fixed right-4 bottom-4 z-50 max-w-sm rounded-2xl border p-4 shadow-lg ${
            toast.tone === "error"
              ? "border-rose-200 bg-white text-slate-800"
              : toast.tone === "warn"
              ? "border-amber-200 bg-white text-slate-800"
              : "border-blue-200 bg-white text-slate-800"
          }`}
        >
          <div className="flex items-start gap-3">
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                toast.tone === "error"
                  ? "bg-rose-50 text-rose-600"
                  : toast.tone === "warn"
                  ? "bg-amber-50 text-amber-600"
                  : "bg-blue-50 text-blue-600"
              }`}
            >
              {toast.tone === "info" ? (
                <BellRing className="h-4 w-4" />
              ) : (
                <AlertCircle className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-semibold text-slate-900">
                {toast.title}
              </div>
              <p className="mt-0.5 text-[12.5px] leading-snug text-slate-500">
                {toast.body}
              </p>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("history");
                  setDrawerOpen(true);
                }}
                className="mt-2 cursor-pointer text-[12.5px] font-semibold text-blue-600 hover:text-blue-800"
              >
                Открыть журнал
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Self-contained countdown so the whole dashboard does not re-render every second. */
function NextCheckCountdown({ target }: { target: number }) {
  const [label, setLabel] = useState<string>(() => "—");

  useEffect(() => {
    const compute = () => {
      const remaining = Math.max(0, Math.floor((target - Date.now()) / 1000));
      const m = Math.floor(remaining / 60);
      const s = remaining % 60;
      setLabel(
        remaining <= 0
          ? "проверяю…"
          : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      );
    };
    compute();
    const id = window.setInterval(compute, 1000);
    return () => window.clearInterval(id);
  }, [target]);

  return <span className="font-mono text-[12px] text-slate-500">{label}</span>;
}
