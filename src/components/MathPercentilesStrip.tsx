"use client";

import { Info } from "lucide-react";
import { useState } from "react";
import {
  MathScoreMode,
  RankEntry,
  formatScore,
  normalizeName,
} from "@/lib/types";

interface MathPercentilesStripProps {
  studentNormalized: string;
  combinedRanking: RankEntry[] | null;
  testsRanking: RankEntry[] | null;
  homeworkRanking: RankEntry[] | null;
  activeMathMode: MathScoreMode;
  showRanking: boolean;
  onSelectMode: (mode: MathScoreMode) => void;
}

export function MathPercentilesStrip({
  studentNormalized,
  combinedRanking,
  testsRanking,
  homeworkRanking,
  activeMathMode,
  showRanking,
  onSelectMode,
}: MathPercentilesStripProps) {
  const [showInfo, setShowInfo] = useState(false);

  const metrics: {
    mode: MathScoreMode;
    label: string;
    subtitle: string;
    ranking: RankEntry[] | null;
    barColor: string;
  }[] = [
    {
      mode: "combined",
      label: "Общий",
      subtitle: "Сумма КР + ДЗ",
      ranking: combinedRanking,
      barColor: "bg-blue-600",
    },
    {
      mode: "tests",
      label: "По контрольным",
      subtitle: "Столбцы КР",
      ranking: testsRanking,
      barColor: "bg-sky-600",
    },
    {
      mode: "homework",
      label: "По домашкам",
      subtitle: "Столбцы ДЗ",
      ranking: homeworkRanking,
      barColor: "bg-indigo-600",
    },
  ];

  return (
    <div className="border-b border-slate-100 bg-slate-50/55 px-5 py-4 sm:px-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-slate-800">
            Процентили Б05-621
          </span>
          <button
            type="button"
            onClick={() => setShowInfo((v) => !v)}
            title="Доля студентов с выставленными баллами, у которых балл строго ниже твоего."
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-600"
          >
            <Info className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Как считается</span>
          </button>
        </div>

        <span className="text-[11.5px] text-slate-400">
          Нажмите на категорию для просмотра рейтинга
        </span>
      </div>

      {showInfo && (
        <p className="mb-3 rounded-xl border border-blue-100 bg-blue-50/60 px-3.5 py-2 text-[12.5px] leading-relaxed text-slate-600">
          Доля студентов Б05-621 с выставленными баллами в этой категории, у
          которых сумма баллов <strong>строго ниже</strong> твоей. При равных
          баллах место и процентиль совпадают.
        </p>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {metrics.map((metric) => {
          const entry =
            metric.ranking?.find(
              (item) => normalizeName(item.student) === studentNormalized
            ) ?? null;
          const gradedCount =
            metric.ranking?.filter((item) => item.place !== null).length ?? 0;
          const pct = entry?.percentile ?? null;
          const isSelected = showRanking && activeMathMode === metric.mode;

          return (
            <button
              key={metric.mode}
              type="button"
              onClick={() => onSelectMode(metric.mode)}
              className={`cursor-pointer rounded-xl border p-3.5 text-left transition-all ${
                isSelected
                  ? "border-blue-500 bg-white shadow-xs ring-2 ring-blue-500/10"
                  : "border-slate-200/80 bg-white hover:border-slate-300"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <div className="text-[13px] font-semibold text-slate-800">
                    {metric.label}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {metric.subtitle}
                  </div>
                </div>

                <div className="text-[20px] font-bold tracking-tight text-slate-900 tabular-nums">
                  {pct !== null ? `${formatScore(pct)} %` : "—"}
                </div>
              </div>

              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                {pct !== null && (
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${metric.barColor}`}
                    style={{
                      width: `${Math.max(pct > 0 ? 3 : 0, Math.min(100, pct))}%`,
                    }}
                  />
                )}
              </div>

              <div className="mt-2 flex items-center justify-between text-[11.5px] text-slate-500 tabular-nums">
                <span>
                  {entry?.place != null
                    ? `Место #${entry.place} из ${gradedCount}`
                    : entry?.status ?? "Нет в списке Б05-621"}
                </span>
                {entry?.score != null && (
                  <span className="font-medium text-slate-700">
                    {formatScore(entry.score)} б.
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
