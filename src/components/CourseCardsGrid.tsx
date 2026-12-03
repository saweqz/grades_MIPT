"use client";

import {
  AlertCircle,
  Code2,
  Grid3X3,
  Network,
  Sigma,
  Trophy,
} from "lucide-react";
import {
  CourseData,
  RankEntry,
  formatScore,
  normalizeName,
} from "@/lib/types";

interface CourseCardsGridProps {
  courses: CourseData[];
  rankings: (RankEntry[] | null)[];
  studentNormalized: string;
  selectedIndex: number;
  onSelect: (index: number) => void;
}

const COURSE_THEMES = [
  {
    Icon: Grid3X3,
    iconBg: "bg-blue-50 text-blue-600",
    iconActiveBg: "bg-blue-600 text-white shadow-[0_4px_12px_-2px_rgba(37,99,235,0.45)]",
    barFill: "bg-blue-600",
    percentText: "text-blue-700",
  },
  {
    Icon: Code2,
    iconBg: "bg-indigo-50 text-indigo-600",
    iconActiveBg: "bg-indigo-600 text-white shadow-[0_4px_12px_-2px_rgba(79,70,229,0.45)]",
    barFill: "bg-indigo-600",
    percentText: "text-indigo-700",
  },
  {
    Icon: Sigma,
    iconBg: "bg-sky-50 text-sky-600",
    iconActiveBg: "bg-sky-600 text-white shadow-[0_4px_12px_-2px_rgba(2,132,199,0.45)]",
    barFill: "bg-sky-600",
    percentText: "text-sky-700",
  },
  {
    Icon: Network,
    iconBg: "bg-emerald-50 text-emerald-600",
    iconActiveBg: "bg-emerald-600 text-white shadow-[0_4px_12px_-2px_rgba(5,150,105,0.45)]",
    barFill: "bg-emerald-600",
    percentText: "text-emerald-700",
  },
] as const;

function getRankBadgeStyle(place: number): string {
  if (place === 1) {
    return "bg-amber-50 text-amber-700 ring-1 ring-amber-200/90";
  }
  if (place === 2) {
    return "bg-slate-100 text-slate-700 ring-1 ring-slate-200";
  }
  if (place === 3) {
    return "bg-orange-50 text-orange-700 ring-1 ring-orange-200/90";
  }
  return "bg-slate-100/90 text-slate-600";
}

export function CourseCardsGrid({
  courses,
  rankings,
  studentNormalized,
  selectedIndex,
  onSelect,
}: CourseCardsGridProps) {
  return (
    <section
      aria-label="Предметы семестра"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
    >
      {courses.map((course, idx) => {
        const theme = COURSE_THEMES[idx] ?? COURSE_THEMES[0];
        const Icon = theme.Icon;
        const isSelected = idx === selectedIndex;
        const hasError = course.error !== null;

        const ranking = rankings[idx];
        const ownRank = ranking?.find(
          (r) => normalizeName(r.student) === studentNormalized
        );
        const place = ownRank?.place ?? null;

        const pct = course.percentage;
        const clampedWidth =
          pct !== null ? Math.max(0, Math.min(100, pct)) : 0;
        const isOverMax = pct !== null && pct > 100;

        const isNotFound =
          hasError && course.error?.includes("Студент не найден");

        return (
          <button
            key={course.index}
            type="button"
            onClick={() => onSelect(idx)}
            aria-pressed={isSelected}
            className={`group relative flex cursor-pointer flex-col justify-between rounded-2xl border p-5 text-left transition-all duration-150 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 ${
              isSelected
                ? "border-blue-600 bg-gradient-to-b from-[#F8FAFF] to-white shadow-[0_12px_28px_-10px_rgba(37,99,235,0.22)] ring-3 ring-blue-600/10"
                : "border-slate-200/85 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03),0_6px_16px_-10px_rgba(15,23,42,0.05)] hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_10px_24px_-12px_rgba(15,23,42,0.1)]"
            }`}
          >
            {/* Top Row: Icon + Place Badge */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-all ${
                    isSelected ? theme.iconActiveBg : theme.iconBg
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>

                {place !== null && (
                  <span
                    title={`Место ${place} в рейтинге Б05-621`}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 text-[11.5px] font-semibold tabular-nums ${getRankBadgeStyle(
                      place
                    )}`}
                  >
                    {place <= 3 && <Trophy className="h-3 w-3" />}
                    {place} место
                  </span>
                )}
              </div>

              {/* Full-width Course Name */}
              <div className="mt-3.5 text-[15px] font-semibold leading-snug text-slate-900">
                {course.name}
              </div>
            </div>

            {/* Center Score */}
            <div className="mt-3.5 mb-3.5">
              {!hasError ? (
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-[28px] font-bold leading-none tracking-tight text-slate-900">
                    {formatScore(course.score)}
                  </span>
                  <span className="text-[16px] font-medium text-slate-400">
                    / {formatScore(course.max)}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-slate-500">
                  <AlertCircle className="h-5 w-5 shrink-0 text-rose-500/80" />
                  <span className="text-[21px] font-semibold leading-none tracking-tight text-slate-700">
                    Нет данных
                  </span>
                </div>
              )}
            </div>

            {course.grade && (
              <div className="mb-3 text-sm font-semibold text-blue-700">
                {course.grade.label} · {course.grade.value}
              </div>
            )}
            {/* Bottom Progress + Percentage */}
            <div>
              <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                {!hasError && pct !== null && (
                  <div
                    className={`h-full rounded-full transition-all duration-500 ease-out ${
                      isOverMax ? "bg-amber-500" : theme.barFill
                    }`}
                    style={{ width: `${clampedWidth}%` }}
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-[12.5px] tabular-nums">
                {!hasError && pct !== null ? (
                  <>
                    <span
                      className={`font-semibold ${
                        isOverMax
                          ? "text-amber-700"
                          : isSelected
                          ? theme.percentText
                          : "text-slate-700"
                      }`}
                    >
                      {formatScore(pct)} %
                    </span>
                    <span className="text-slate-400">
                      {course.gradedWorksCount}/{course.countableWorksCount}{" "}
                      работ
                    </span>
                  </>
                ) : !hasError ? (
                  <span className="text-slate-400">Максимум не задан</span>
                ) : (
                  <span className="truncate text-rose-600/85">
                    {isNotFound
                      ? "Нет на этом листе"
                      : "Проверить подключение"}
                  </span>
                )}
              </div>
            </div>
          </button>
        );
      })}
    </section>
  );
}
