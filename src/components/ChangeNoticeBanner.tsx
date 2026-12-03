"use client";

import { ArrowRight, BellRing, Check } from "lucide-react";
import {
  GradeChangeItem,
  cleanDecimal,
  formatScore,
  parseDisplayNumber,
} from "@/lib/types";

interface ChangeNoticeBannerProps {
  changes: GradeChangeItem[];
  acknowledging: boolean;
  onAcknowledge: () => void;
}

export function computeChangeDelta(
  oldValue: string,
  newValue: string
): { label: string; tone: "positive" | "negative" | "neutral" } | null {
  const oldNum = parseDisplayNumber(oldValue);
  const newNum = parseDisplayNumber(newValue);

  if (oldNum !== null && newNum !== null) {
    const diff = cleanDecimal(newNum - oldNum);
    if (diff > 0) {
      return { label: `+${formatScore(diff)}`, tone: "positive" };
    }
    if (diff < 0) {
      return { label: formatScore(diff), tone: "negative" };
    }
    return null;
  }

  if (oldNum === null && newNum !== null) {
    return { label: "Новая", tone: "positive" };
  }

  return null;
}

export function ChangeNoticeBanner({
  changes,
  acknowledging,
  onAcknowledge,
}: ChangeNoticeBannerProps) {
  if (changes.length === 0) return null;

  return (
    <section
      aria-label="Непросмотренные изменения оценок"
      className="animate-fade-in mb-5 overflow-hidden rounded-2xl border border-blue-200/90 bg-gradient-to-r from-[#EEF4FF] via-[#F3F7FF] to-[#EEF4FF] p-4 shadow-[0_4px_20px_-8px_rgba(37,99,235,0.16)] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <BellRing className="h-4 w-4" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-slate-900">
                Изменились оценки
              </h2>
              <span className="rounded-full bg-blue-600/12 px-2 py-0.5 text-[11.5px] font-semibold text-blue-700 tabular-nums">
                {changes.length}
              </span>
            </div>
            <p className="text-[12px] text-slate-600">
              Новые и обновлённые баллы с момента последнего просмотра
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={acknowledging}
          onClick={onAcknowledge}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-[13.5px] font-semibold text-white shadow-sm transition-all hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          {acknowledging ? "Сохраняю…" : "Понятно"}
        </button>
      </div>

      <div className="mt-3.5 max-h-44 space-y-1.5 overflow-y-auto pr-1">
        {changes.map((change) => {
          const delta = computeChangeDelta(change.oldValue, change.newValue);
          return (
            <div
              key={change.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-100/90 bg-white/85 px-3.5 py-2 text-[13.5px] backdrop-blur-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[12px] font-semibold text-blue-700">
                  {change.courseName}
                </span>
                <span className="font-medium text-slate-800">
                  {change.workName}
                </span>
              </div>

              <div className="flex items-center gap-2 tabular-nums">
                <span className="text-slate-400 line-through decoration-slate-300">
                  {change.oldValue}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                <span className="font-semibold text-slate-900">
                  {change.newValue}
                </span>
                {delta && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${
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
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
