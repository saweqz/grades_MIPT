import { and, asc, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { gradeChanges } from "@/db/schema";
import type { GradeChangeItem } from "./types";

export interface ChannelStatus {
  key: "telegram" | "webhook";
  configured: boolean;
  label: string;
  hint: string;
}

export interface DispatchResult {
  sent: boolean;
  channels: { key: string; ok: boolean; detail?: string }[];
  claimedCount: number;
}

export function getChannelConfig() {
  const telegramToken = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const telegramChatId = (process.env.TELEGRAM_CHAT_ID ?? "").trim();
  const webhookUrl = (process.env.NOTIFY_WEBHOOK_URL ?? "").trim();

  return {
    telegram:
      telegramToken.length > 0 && telegramChatId.length > 0
        ? { token: telegramToken, chatId: telegramChatId }
        : null,
    webhookUrl: webhookUrl.length > 0 ? webhookUrl : null,
  };
}

export function getChannelsStatus(): ChannelStatus[] {
  const cfg = getChannelConfig();
  return [
    {
      key: "telegram",
      configured: cfg.telegram !== null,
      label: "Telegram-бот",
      hint: "Задай TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID в переменных окружения — сообщения будут приходить даже с закрытой вкладкой.",
    },
    {
      key: "webhook",
      configured: cfg.webhookUrl !== null,
      label: "Webhook / ntfy",
      hint: "Задай NOTIFY_WEBHOOK_URL — туда уходит POST с JSON {title, message, text, priority}. Подходит для ntfy, Slack-совместимых и своих ботов.",
    },
  ];
}

function buildMessage(
  student: string,
  items: { courseName: string; workName: string; oldValue: string; newValue: string }[]
): { title: string; text: string } {
  const title =
    items.length === 1
      ? "Оценки МФТИ · изменилась оценка"
      : `Оценки МФТИ · изменений: ${items.length}`;

  const lines = items.map(
    (item) => `• ${item.courseName} · ${item.workName}: ${item.oldValue} → ${item.newValue}`
  );
  const shown = lines.slice(0, 10);
  if (lines.length > shown.length) {
    shown.push(`… и ещё ${lines.length - shown.length}`);
  }

  const text = `${title}\nСтудент: ${student}\n${shown.join("\n")}`;
  return { title, text: text.slice(0, 3500) };
}

async function sendTelegram(text: string): Promise<{ ok: boolean; detail?: string }> {
  const cfg = getChannelConfig().telegram;
  if (!cfg) return { ok: false, detail: "не настроен" };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(
      `https://api.telegram.org/bot${cfg.token}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: cfg.chatId,
          text,
          disable_web_page_preview: true,
          disable_notification: false,
        }),
        signal: controller.signal,
      }
    ).finally(() => clearTimeout(timeout));

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { ok: false, detail: `HTTP ${res.status} ${body.slice(0, 160)}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "network error",
    };
  }
}

async function sendWebhook(
  title: string,
  text: string
): Promise<{ ok: boolean; detail?: string }> {
  const url = getChannelConfig().webhookUrl;
  if (!url) return { ok: false, detail: "не настроен" };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // ntfy-friendly headers
        Title: encodeURIComponent(title),
        Priority: "high",
        Tag: "school_satchel",
      },
      body: JSON.stringify({ title, message: text, text, priority: 4 }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    if (!res.ok) {
      return { ok: false, detail: `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : "network error",
    };
  }
}

/**
 * Atomically claims un-notified change rows so every event is delivered at most once,
 * even if several checks (page, service worker, background interval) run concurrently.
 */
async function claimUnnotified(ids: number[]): Promise<number[]> {
  if (ids.length === 0) return [];
  const claimed = await db
    .update(gradeChanges)
    .set({ notifiedAt: new Date() })
    .where(
      and(
        inArray(gradeChanges.id, ids),
        isNull(gradeChanges.notifiedAt)
      )
    )
    .returning({ id: gradeChanges.id });

  return claimed.map((row) => row.id);
}

async function releaseClaim(
  ids: number[],
  error: string | null
): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(gradeChanges)
    .set({
      notifiedAt: null,
      notifyError: error === null ? null : error.slice(0, 300),
    })
    .where(inArray(gradeChanges.id, ids));
}

export async function notifyExternalChannels(
  student: string,
  newChanges: GradeChangeItem[]
): Promise<DispatchResult> {
  const empty: DispatchResult = { sent: false, channels: [], claimedCount: 0 };
  if (newChanges.length === 0) return empty;

  const claimedIds = await claimUnnotified(newChanges.map((c) => c.id));
  if (claimedIds.length === 0) return empty;

  const claimedSet = new Set(claimedIds);
  const items = newChanges.filter((c) => claimedSet.has(c.id));
  const { title, text } = buildMessage(student, items);

  const cfg = getChannelConfig();
  const channels: DispatchResult["channels"] = [];
  let anyAttempted = false;

  if (cfg.telegram) {
    anyAttempted = true;
    const tg = await sendTelegram(text);
    channels.push({ key: "telegram", ok: tg.ok, detail: tg.detail });
  }
  if (cfg.webhookUrl) {
    anyAttempted = true;
    const hook = await sendWebhook(title, text);
    channels.push({ key: "webhook", ok: hook.ok, detail: hook.detail });
  }

  if (!anyAttempted) {
    // No external channels configured yet: leave rows claimable so they are delivered
    // as soon as a channel appears (retryUnnotifiedChanges).
    await releaseClaim(claimedIds, null);
    return { ...empty, claimedCount: claimedIds.length };
  }

  const failed = channels.filter((c) => !c.ok);
  if (failed.length === channels.length) {
    await releaseClaim(
      claimedIds,
      failed.map((f) => `${f.key}: ${f.detail ?? "error"}`).join("; ")
    );
    return { sent: false, channels, claimedCount: claimedIds.length };
  }

  if (failed.length > 0) {
    await db
      .update(gradeChanges)
      .set({ notifyError: failed.map((f) => `${f.key}: ${f.detail ?? "error"}`).join("; ").slice(0, 300) })
      .where(inArray(gradeChanges.id, claimedIds));
  }

  return { sent: true, channels, claimedCount: claimedIds.length };
}

export async function sendTestNotification(): Promise<DispatchResult> {
  const cfg = getChannelConfig();
  const channels: DispatchResult["channels"] = [];
  const text =
    "Оценки МФТИ · тестовое уведомление\nКаналы доставки работают. Все изменения ведомостей будут приходить сюда.";

  if (cfg.telegram) {
    const tg = await sendTelegram(text);
    channels.push({ key: "telegram", ok: tg.ok, detail: tg.detail });
  }
  if (cfg.webhookUrl) {
    const hook = await sendWebhook("Оценки МФТИ · тест", text);
    channels.push({ key: "webhook", ok: hook.ok, detail: hook.detail });
  }

  if (channels.length === 0) {
    return {
      sent: false,
      channels: [
        { key: "telegram", ok: false, detail: "не настроен" },
        { key: "webhook", ok: false, detail: "не настроен" },
      ],
      claimedCount: 0,
    };
  }
  return {
    sent: channels.some((c) => c.ok),
    channels,
    claimedCount: 0,
  };
}

/**
 * Re-delivers pending notifications that were never dispatched (e.g. no channel was
 * configured at the time, or the only attempt failed).
 */
export async function retryUnnotifiedChanges(): Promise<number> {
  const cfg = getChannelConfig();
  if (!cfg.telegram && !cfg.webhookUrl) return 0;

  const rows = await db
    .select()
    .from(gradeChanges)
    .where(isNull(gradeChanges.notifiedAt))
    .orderBy(asc(gradeChanges.id))
    .limit(50);

  if (rows.length === 0) return 0;

  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = grouped.get(row.studentName);
    if (list) list.push(row);
    else grouped.set(row.studentName, [row]);
  }

  let delivered = 0;
  for (const [student, items] of grouped) {
    const { title, text } = buildMessage(
      student,
      items.map((item) => ({
        courseName: item.courseName,
        workName: item.workName,
        oldValue: item.oldValue,
        newValue: item.newValue,
      }))
    );

    const results: { key: string; ok: boolean }[] = [];
    if (cfg.telegram) results.push({ key: "telegram", ok: (await sendTelegram(text)).ok });
    if (cfg.webhookUrl)
      results.push({ key: "webhook", ok: (await sendWebhook(title, text)).ok });

    if (results.some((r) => r.ok)) {
      await db
        .update(gradeChanges)
        .set({ notifiedAt: new Date() })
        .where(inArray(gradeChanges.id, items.map((i) => i.id)));
      delivered += items.length;
    }
  }

  return delivered;
}
