"use client";

import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  BellOff,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  History,
  RefreshCw,
  Server,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { COURSE_META, GradeChangeItem } from "@/lib/types";
import { computeChangeDelta } from "./ChangeNoticeBanner";
import type { NotifyStatus, PermissionState } from "./useNotificationCenter";

interface SettingsAndHistoryDrawerProps {
  open: boolean;
  tab: "settings" | "history";
  onTabChange: (tab: "settings" | "history") => void;
  onClose: () => void;
  student: string;
  autoRefresh: boolean;
  onToggleAutoRefresh: (next: boolean) => void;
  nextCheckAt: number | null;
  notificationsEnabled: boolean;
  notificationPermission: PermissionState;
  onToggleNotifications: (next: boolean) => void;
  periodicSupported: boolean;
  periodicActive: boolean | null;
  swReady: boolean;
  swSupported: boolean;
  swError: string | null;
  status: NotifyStatus | null;
  statusError: string | null;
  onRefreshStatus: () => void;
  onTestExternal: () => Promise<{
    sent: boolean;
    channels: { key: string; ok: boolean; detail?: string }[];
    error?: string;
  }>;
  onCheckNow: () => void;
  checking: boolean;
  history: GradeChangeItem[];
  pendingCount: number;
  onAcknowledgeAll: () => void;
  acknowledging: boolean;
}

function formatCountdown(target: number | null): string {
  if (target === null) return "—";
  const remaining = Math.max(0, Math.floor((target - Date.now()) / 1000));
  if (remaining <= 0) return "проверяю…";
  const m = Math.floor(remaining / 60);
  const s = remaining % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatHistoryTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function formatLastChecked(iso: string | null): string {
  if (!iso) return "ещё не выполнялась";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
}

const COURSE_RULES = [
  {
    title: "Линейная алгебра",
    text: "Каждая из 4 задач КР — до 1,5 балла. Задача, семинар (1 б.), защита и РНО (2 б.), практика и теор. опросы входят в максимум, если хотя бы у одного студента группы стоит числовая оценка (включая 0). Строка ideal student исключена из проверки заполненности.",
  },
  {
    title: "C++",
    text: "Учитываются три согласованных задания по 10 баллов (максимум 30): задание до 24.09, задание до 08.10 и ДЗ №1 лектора. Презентация отображается отдельно и не входит в сумму.",
  },
  {
    title: "Матлогика",
    text: "Используется текущая сумма и строка «Теоретический максимум» из краткой сводки. Баллы за каждую задачу берутся из листа «Основная таблица» (максимум — из его строки «Теоретический максимум»); итог по КР/ДЗ пересчитан преподавателем с коэффициентами. В рейтинге и процентилях Б05-621 места считаются по нумерованным столбцам КР и ДЗ.",
  },
  {
    title: "ОКТЧ",
    text: "Складываются столбцы «Сумма» по всем контрольным работам с максимумами из 3-й строки ведомости.",
  },
  {
    title: "Алгоритмы",
    text: "Итоговая сумма берётся из колонки «Сумма» (задачи контестов и теории + бонус, с возможными ручными правками преподавателя). Максимум — сумма «Идеального Студента» (138). Работы разбиты на 9 сессий: деревья поиска, деревья отрезков и Фенвика, списки и кучи, сортировки, бинарный поиск и линейные алгоритмы.",
  },
];

type TestResult = {
  sent: boolean;
  channels: { key: string; ok: boolean; detail?: string }[];
  error?: string;
};

function StatusRow({
  ok,
  label,
  value,
  detail,
}: {
  ok: boolean | null;
  label: string;
  value: string;
  detail?: string;
}) {
  const Icon = ok === null ? Clock : ok ? CheckCircle2 : XCircle;
  const tone =
    ok === null ? "text-slate-400" : ok ? "text-emerald-600" : "text-amber-600";

  return (
    <div className="flex items-start gap-2.5 py-1.5">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-[13px] font-medium text-slate-800">{label}</span>
          <span className="text-[12px] text-slate-500 tabular-nums">{value}</span>
        </div>
        {detail && (
          <p className="mt-0.5 text-[11.5px] leading-snug text-slate-400">
            {detail}
          </p>
        )}
      </div>
    </div>
  );
}

export function SettingsAndHistoryDrawer({
  open,
  tab,
  onTabChange,
  onClose,
  student,
  autoRefresh,
  onToggleAutoRefresh,
  nextCheckAt,
  notificationsEnabled,
  notificationPermission,
  onToggleNotifications,
  periodicSupported,
  periodicActive,
  swReady,
  swSupported,
  swError,
  status,
  statusError,
  onRefreshStatus,
  onTestExternal,
  onCheckNow,
  checking,
  history,
  pendingCount,
  onAcknowledgeAll,
  acknowledging,
}: SettingsAndHistoryDrawerProps) {
  const [testState, setTestState] = useState<{
    running: boolean;
    result: TestResult | null;
  }>({ running: false, result: null });
  const [countdown, setCountdown] = useState<string>(() =>
    formatCountdown(nextCheckAt)
  );

  useEffect(() => {
    if (!open || tab !== "settings") return;
    const compute = () => setCountdown(formatCountdown(nextCheckAt));
    compute();
    const id = window.setInterval(compute, 1000);
    return () => window.clearInterval(id);
  }, [open, tab, nextCheckAt]);

  useEffect(() => {
    if (!open) return;
    onRefreshStatus();
    const id = window.setInterval(() => onRefreshStatus(), 30_000);
    return () => window.clearInterval(id);
  }, [open, onRefreshStatus]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const browserGranted = notificationPermission === "granted";
  const channelsConfigured =
    status?.channels.some((c) => c.configured) ?? false;

  const runTest = async () => {
    setTestState({ running: true, result: null });
    const result = await onTestExternal();
    setTestState({ running: false, result });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/25 backdrop-blur-[2px] transition-opacity"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Уведомления, история и правила"
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200/80 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-slate-900">
              Проверки и уведомления
            </h2>
            <p className="truncate text-[12px] text-slate-500">{student}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-100 px-5 py-2.5">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => onTabChange("settings")}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-[13px] font-medium transition-all ${
                tab === "settings"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Bell className="h-3.5 w-3.5" />
              Доставка
            </button>
            <button
              type="button"
              onClick={() => onTabChange("history")}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-[13px] font-medium transition-all ${
                tab === "history"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              История
              {pendingCount > 0 && (
                <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white tabular-nums">
                  {pendingCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === "settings" ? (
            <div className="space-y-5">
              {/* Auto-check */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                      <Clock className="h-4 w-4 text-blue-600" />
                      Автопроверка каждые 5 минут
                    </div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">
                      Все 5 ведомостей сверяются в фоне; проверка сразу
                      возобновляется после пробуждения устройства, возврата в
                      вкладку или появления сети.
                    </p>
                  </div>
                  <Toggle
                    checked={autoRefresh}
                    onChange={() => onToggleAutoRefresh(!autoRefresh)}
                  />
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-slate-200/70 bg-white px-3 py-2">
                    <div className="text-[11px] text-slate-400">
                      Следующая проверка
                    </div>
                    <div className="font-mono text-[13px] font-semibold text-blue-700 tabular-nums">
                      {autoRefresh ? countdown : "выключена"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200/70 bg-white px-3 py-2">
                    <div className="text-[11px] text-slate-400">Последняя</div>
                    <div className="text-[13px] font-semibold text-slate-700 tabular-nums">
                      {formatLastChecked(status?.lastCheckedAt ?? null)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={checking}
                  onClick={onCheckNow}
                  className="mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[12.5px] font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
                  {checking ? "Проверяю…" : "Проверить все ведомости сейчас"}
                </button>
              </div>

              {/* Browser notifications */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                      {browserGranted && notificationsEnabled ? (
                        <Bell className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <BellOff className="h-4 w-4 text-slate-400" />
                      )}
                      Уведомления браузера / системы
                    </div>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">
                      Всплывающее сообщение ОС при каждом изменении оценок.
                      Первая проверка только сохраняет базовые баллы —
                      уведомлений не будет.
                    </p>
                  </div>
                  {notificationPermission !== "unsupported" ? (
                    <Toggle
                      checked={notificationsEnabled && browserGranted}
                      onChange={() =>
                        onToggleNotifications(!(notificationsEnabled && browserGranted))
                      }
                    />
                  ) : (
                    <span className="rounded-lg bg-slate-200/70 px-2 py-1 text-[11px] font-medium text-slate-500">
                      недоступно
                    </span>
                  )}
                </div>

                {notificationPermission === "denied" && (
                  <p className="mt-2.5 rounded-xl bg-amber-50 px-3 py-2 text-[12px] leading-snug text-amber-800">
                    Браузер запретил уведомления для этого сайта. Разреши их в
                    настройках сайта (иконка замка в адресной строке) — блок
                    «Изменились оценки» и журнал продолжают работать.
                  </p>
                )}

                {notificationPermission === "default" && (
                  <p className="mt-2.5 rounded-xl bg-blue-50 px-3 py-2 text-[12px] leading-snug text-blue-800">
                    Разреши уведомления при запросе браузера — иначе ОС не даст
                    показать сообщение.
                  </p>
                )}

                <div className="mt-3 divide-y divide-slate-200/70 rounded-xl border border-slate-200/70 bg-white px-3 py-1.5">
                  <StatusRow
                    ok={
                      notificationPermission === "unsupported"
                        ? false
                        : browserGranted && notificationsEnabled
                    }
                    label="Разрешение и включено"
                    value={
                      notificationPermission === "unsupported"
                        ? "нет API"
                        : browserGranted
                        ? notificationsEnabled
                          ? "работает"
                          : "выключено"
                        : notificationPermission === "denied"
                        ? "запрещено"
                        : "не запрошено"
                    }
                  />
                  <StatusRow
                    ok={
                      !swSupported
                        ? null
                        : swError
                        ? false
                        : swReady
                        ? true
                        : null
                    }
                    label="Фоновый работник (service worker)"
                    value={
                      !swSupported
                        ? "нет поддержки"
                        : swError
                        ? "ошибка"
                        : swReady
                        ? "активен"
                        : "регистрирую…"
                    }
                    detail={
                      swError ??
                      "Проверяет ведомости и показывает уведомления, даже когда вкладка свёрнута."
                    }
                  />
                  <StatusRow
                    ok={periodicSupported ? (periodicActive ? true : false) : null}
                    label="Периодический фоновый синтез"
                    value={
                      !periodicSupported
                        ? "нет поддержки"
                        : periodicActive
                        ? "включён"
                        : "не активен"
                    }
                    detail={
                      periodicSupported
                        ? "Работает, если приложение установлено (адресная строка → «Установить»)."
                        : "Доступно в Chrome/Edge при установленном PWA."
                    }
                  />
                  <StatusRow
                    ok={status ? (status.errorCount === 0 ? true : false) : null}
                    label="Доступность ведомостей"
                    value={
                      status
                        ? status.errorCount === 0
                          ? "5 из 5"
                          : `${5 - status.errorCount} из 5`
                        : "—"
                    }
                    detail="При ошибке загрузки сохранённые оценки не затираются."
                  />
                </div>
              </div>

              {/* External channels */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
                <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                  <Server className="h-4 w-4 text-blue-600" />
                  Внешние каналы (без вкладки)
                </div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-slate-500">
                  Сервер сам опрашивает таблицы каждые 5 минут и отправляет
                  изменения сюда — сообщения доходят, даже если браузер закрыт.
                  Каждое событие доставляется ровно один раз, неотправленные
                  повторяются автоматически.
                </p>

                <div className="mt-3 space-y-2">
                  {(status?.channels ?? []).map((channel) => (
                    <div
                      key={channel.key}
                      className="rounded-xl border border-slate-200/75 bg-white px-3 py-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-slate-800">
                          {channel.label}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            channel.configured
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {channel.configured ? (
                            <>
                              <Check className="h-3 w-3" />
                              подключён
                            </>
                          ) : (
                            "не настроен"
                          )}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-snug text-slate-500">
                        {channel.hint}
                      </p>
                    </div>
                  ))}
                  {!status && (
                    <p className="rounded-xl bg-white px-3 py-2 text-[12px] text-slate-500">
                      Загружаю состояние каналов…
                    </p>
                  )}
                </div>

                {statusError && (
                  <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
                    {statusError}
                  </p>
                )}
                {status?.lastNotifyError && (
                  <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] leading-snug text-amber-800">
                    Последняя ошибка доставки: {status.lastNotifyError}
                  </p>
                )}

                <button
                  type="button"
                  disabled={testState.running || !channelsConfigured}
                  onClick={() => void runTest()}
                  className="mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {testState.running ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      Отправляю…
                    </>
                  ) : (
                    "Отправить тестовое уведомление"
                  )}
                </button>

                {testState.result && (
                  <div className="mt-2 space-y-1 rounded-xl bg-white px-3 py-2">
                    {testState.result.error ? (
                      <p className="text-[12px] text-rose-600">
                        {testState.result.error}
                      </p>
                    ) : (
                      testState.result.channels.map((c) => (
                        <div
                          key={c.key}
                          className="flex items-center justify-between text-[12px]"
                        >
                          <span className="text-slate-600">{c.key}</span>
                          <span
                            className={
                              c.ok
                                ? "font-semibold text-emerald-600"
                                : "font-semibold text-rose-600"
                            }
                          >
                            {c.ok ? "доставлено" : c.detail ?? "ошибка"}
                          </span>
                        </div>
                      ))
                    )}
                    {!channelsConfigured && (
                      <p className="text-[11.5px] text-slate-400">
                        Настрой TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID или
                        NOTIFY_WEBHOOK_URL, чтобы проверить доставку.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Rules */}
              <div>
                <div className="mb-2.5 flex items-center gap-2 text-[13px] font-semibold text-slate-800">
                  <BookOpen className="h-4 w-4 text-slate-400" />
                  Правила расчёта и исходные ведомости
                </div>
                <div className="space-y-2.5">
                  {COURSE_RULES.map((rule, idx) => {
                    const meta = COURSE_META[idx];
                    const url = `https://docs.google.com/spreadsheets/d/${meta.id}/edit?gid=${meta.gid}`;
                    return (
                      <div
                        key={rule.title}
                        className="rounded-xl border border-slate-200/75 bg-white p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-slate-900">
                            {rule.title}
                          </span>
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-blue-600 hover:text-blue-800"
                          >
                            Таблица
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        </div>
                        <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                          {rule.text}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div>
              {pendingCount > 0 ? (
                <div className="mb-4 flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/75 px-3.5 py-2.5">
                  <span className="text-[12.5px] font-medium text-blue-900">
                    Непросмотренных: {pendingCount}
                  </span>
                  <button
                    type="button"
                    disabled={acknowledging}
                    onClick={onAcknowledgeAll}
                    className="cursor-pointer rounded-lg bg-blue-600 px-3 py-1 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    {acknowledging ? "Сохраняю…" : "Понятно"}
                  </button>
                </div>
              ) : (
                <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-[12px] text-slate-500">
                  Непросмотренных изменений нет · всего записей:{" "}
                  {history.length}
                </div>
              )}

              {history.length === 0 ? (
                <div className="rounded-2xl border border-slate-200/75 bg-slate-50/60 px-5 py-10 text-center">
                  <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-2xs ring-1 ring-slate-200/70">
                    <History className="h-5 w-5" />
                  </div>
                  <div className="text-[14px] font-semibold text-slate-800">
                    Изменений пока не было
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-500">
                    Исходные оценки сохранены в базе. Как только преподаватель
                    выставит или обновит балл в любой из 5 ведомостей, запись
                    появится здесь, в блоке «Изменились оценки» и во внешних
                    каналах.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {history.map((item) => {
                    const delta = computeChangeDelta(
                      item.oldValue,
                      item.newValue
                    );
                    return (
                      <div
                        key={item.id}
                        className={`rounded-xl border p-3.5 ${
                          !item.acknowledged
                            ? "border-blue-200 bg-blue-50/50"
                            : "border-slate-200/80 bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="font-semibold text-blue-700">
                            {item.courseName}
                          </span>
                          <span className="text-slate-400 tabular-nums">
                            {formatHistoryTimestamp(item.createdAt)}
                          </span>
                        </div>
                        <div className="mt-1 text-[13.5px] font-medium text-slate-900">
                          {item.workName}
                        </div>
                        <div className="mt-2 flex items-center gap-2 text-[13px] tabular-nums">
                          <span className="text-slate-400 line-through">
                            {item.oldValue}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                          <span className="font-semibold text-slate-900">
                            {item.newValue}
                          </span>
                          {delta && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                delta.tone === "positive"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : delta.tone === "negative"
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {delta.label}
                            </span>
                          )}
                          {!item.acknowledged && (
                            <span className="ml-auto rounded-full bg-blue-600 px-2 py-0.5 text-[10.5px] font-semibold text-white">
                              Новое
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
        checked ? "bg-blue-600" : "bg-slate-300"
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? "translate-x-[22px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}
