"use client";

import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  Info,
  Sparkles,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  CourseData,
  WorkItem,
  cleanDecimal,
  formatScore,
} from "@/lib/types";

interface CourseWorksViewProps {
  course: CourseData;
}

type WorkFilter = "all" | "test" | "homework" | "extra";

function getBarTone(ratio: number, isOverMax: boolean): string {
  if (isOverMax) return "bg-amber-500";
  if (ratio >= 0.8) return "bg-emerald-500";
  if (ratio >= 0.5) return "bg-blue-600";
  if (ratio > 0) return "bg-amber-500";
  return "bg-slate-300";
}

export function CourseWorksView({ course }: CourseWorksViewProps) {
  const [filter, setFilter] = useState<WorkFilter>("all");
  const [expandedWorks, setExpandedWorks] = useState<Record<string, boolean>>(
    {}
  );
  const [explicitlyCollapsed, setExplicitlyCollapsed] = useState<
    Record<string, boolean>
  >({});
  const [expandAll, setExpandAll] = useState(false);

  const toggleExpanded = (name: string) => {
    const currentlyOpen = expandAll
      ? !explicitlyCollapsed[name]
      : Boolean(expandedWorks[name]);
    if (currentlyOpen) {
      setExplicitlyCollapsed((prev) => ({ ...prev, [name]: true }));
      setExpandedWorks((prev) => ({ ...prev, [name]: false }));
    } else {
      setExplicitlyCollapsed((prev) => ({ ...prev, [name]: false }));
      setExpandedWorks((prev) => ({ ...prev, [name]: true }));
    }
  };

  const showCategoryFilters =
    (course.index === 2 || course.index === 4) && course.works.length > 5;

  const filterTabs = useMemo(() => {
    if (!showCategoryFilters) return [];
    const tests = course.works.filter((w) => w.category === "test").length;
    const homework = course.works.filter(
      (w) => w.category === "homework"
    ).length;
    const extra = course.works.filter(
      (w) => w.category !== "test" && w.category !== "homework"
    ).length;

    const isAlgorithms = course.index === 4;
    const tabs: { key: WorkFilter; label: string; count: number }[] = [
      { key: "all", label: "Все работы", count: course.works.length },
    ];
    if (tests > 0)
      tabs.push({
        key: "test",
        label: isAlgorithms ? "Контесты" : "Контрольные",
        count: tests,
      });
    if (homework > 0)
      tabs.push({
        key: "homework",
        label: isAlgorithms ? "Теория" : "Домашки",
        count: homework,
      });
    if (extra > 0)
      tabs.push({
        key: "extra",
        label: isAlgorithms ? "Бонус" : "Дополнительно",
        count: extra,
      });
    return tabs;
  }, [course.works, course.index, showCategoryFilters]);

  const visibleWorks = useMemo(() => {
    if (!showCategoryFilters || filter === "all") return course.works;
    if (filter === "extra") {
      return course.works.filter(
        (w) => w.category !== "test" && w.category !== "homework"
      );
    }
    return course.works.filter((w) => w.category === filter);
  }, [course.works, filter, showCategoryFilters]);

  if (course.error) {
    return (
      <div className="p-5 sm:p-6">
        <div className="flex flex-col gap-3 rounded-2xl border border-rose-200/80 bg-rose-50/50 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <AlertTriangle className="h-4.5 w-4.5" />
            </span>
            <div>
              <h4 className="text-[14.5px] font-semibold text-slate-900">
                Не удалось отобразить баллы
              </h4>
              <p className="mt-1 text-[13.5px] leading-relaxed text-slate-600">
                {course.error}
              </p>
              <p className="mt-1.5 text-[12px] text-slate-500">
                Ранее сохранённые оценки не удаляются и не перезаписываются при
                ошибке загрузки.
              </p>
            </div>
          </div>

          <a
            href={course.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
          >
            Открыть ведомость
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="p-5 sm:p-6">
      {/* Optional category filters for Math Logic */}
      {(filterTabs.length > 1 || course.index === 2) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {filterTabs.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {filterTabs.map((tab) => {
                const active = filter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilter(tab.key)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                      active
                        ? "bg-slate-900 text-white shadow-2xs"
                        : "bg-slate-100/90 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`text-[11px] tabular-nums ${
                        active ? "text-slate-300" : "text-slate-400"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {course.index === 2 &&
            course.works.some((w) => w.subItems && w.subItems.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setExpandAll((prev) => !prev);
                  setExplicitlyCollapsed({});
                  setExpandedWorks({});
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-3 py-1.5 text-[12.5px] font-medium text-slate-600 transition-colors hover:border-blue-300 hover:text-blue-700"
              >
                {expandAll ? "Свернуть задачи" : "Показать все задачи"}
              </button>
            )}
        </div>
      )}

      {/* Works List */}
      {visibleWorks.length === 0 ? (
        <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-8 text-center text-[13.5px] text-slate-500">
          По этому предмету пока нет выставленных работ.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/75 bg-white">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(120px,1fr)_165px] items-center border-b border-slate-100 bg-slate-50/75 px-4 py-2.5 text-[11.5px] font-semibold tracking-wide text-slate-500 uppercase sm:grid">
            <span>Работа</span>
            <span>Выполнение</span>
            <span className="text-right">Результат</span>
          </div>

          <div className="divide-y divide-slate-100">
            {visibleWorks.map((work: WorkItem) => {
              const hasScore = work.score !== null;
              const hasMax = work.max !== null && work.max > 0;
              const ratio =
                hasScore && hasMax ? (work.score as number) / (work.max as number) : 0;
              const isOverMax =
                hasScore &&
                work.max !== null &&
                (work.score as number) > work.max;
              const bonusDiff = isOverMax
                ? cleanDecimal((work.score as number) - (work.max as number))
                : 0;
              const hasSubItems =
                work.subItems !== undefined && work.subItems.length > 0;
              const isExpanded = Boolean(expandedWorks[work.name]);

              return (
                <div
                  key={work.name}
                  className="transition-colors hover:bg-slate-50/60"
                >
                  <div
                    onClick={
                      hasSubItems ? () => toggleExpanded(work.name) : undefined
                    }
                    className={`grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(120px,1fr)_165px] sm:items-center sm:gap-4 ${
                      hasSubItems ? "cursor-pointer" : ""
                    }`}
                  >
                    {/* Work Name */}
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-[14px] font-medium text-slate-800">
                        {work.name}
                      </span>

                      {hasSubItems && (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpanded(work.name);
                          }}
                          className="inline-flex cursor-pointer items-center gap-0.5 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-200/80"
                        >
                          {course.index === 2
                            ? `${work.subItems!.length} задач`
                            : `${work.subItems!.length} зад.`}
                          <ChevronDown
                            className={`h-3 w-3 transition-transform ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      )}

                      {work.max === null && (
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600">
                          Вне суммы
                        </span>
                      )}

                      {isOverMax && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 tabular-nums">
                          <Sparkles className="h-3 w-3" />+{formatScore(bonusDiff)}
                        </span>
                      )}

                      {work.taskNote && (
                        <span
                          title={work.taskNote}
                          className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          Есть баллы за задачи
                        </span>
                      )}
                    </div>

                    {/* Visual Bar */}
                    <div className="hidden items-center gap-2.5 sm:flex">
                      {hasMax ? (
                        <>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                            {hasScore && (
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${getBarTone(
                                  ratio,
                                  isOverMax
                                )}`}
                                style={{
                                  width: `${Math.max(
                                    0,
                                    Math.min(100, ratio * 100)
                                  )}%`,
                                }}
                              />
                            )}
                          </div>
                          <span className="w-12 text-right text-[12px] text-slate-400 tabular-nums">
                            {hasScore
                              ? `${formatScore(cleanDecimal(ratio * 100))}%`
                              : "—"}
                          </span>
                        </>
                      ) : (
                        <span className="text-[12px] text-slate-400">
                          Без максимума
                        </span>
                      )}
                    </div>

                    {/* Score Value */}
                    <div className="flex items-center justify-between sm:justify-end tabular-nums">
                      {hasScore ? (
                        <div className="text-[14.5px]">
                          <span
                            className={`font-semibold ${
                              isOverMax ? "text-amber-700" : "text-slate-900"
                            }`}
                          >
                            {formatScore(work.score)}
                          </span>
                          {work.max !== null && (
                            <span className="text-slate-400">
                              {" "}
                              / {formatScore(work.max)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-[13px]">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-500">
                            Не выставлено
                          </span>
                          {work.max !== null && (
                            <span className="text-slate-400">
                              / {formatScore(work.max)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Expandable per-task scores */}
                  {hasSubItems && isExpanded && (
                    <div className="border-t border-slate-100/80 bg-slate-50/70 px-4 py-3">
                      {course.index === 2 && (
                        <p className="mb-2.5 text-[11.5px] leading-snug text-slate-500">
                          Баллы за каждую задачу — из листа «Основная таблица».
                          Итог по работе берётся из краткой сводки, где баллы
                          пересчитаны с коэффициентами преподавателя.
                        </p>
                      )}

                      {work.taskNote && (
                        <p className="mb-2.5 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-[11.5px] leading-snug text-amber-800">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          {work.taskNote}
                        </p>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        {work.subItems!.map((sub) => {
                          const hasTaskScore = sub.score !== null;
                          const hasTaskMax = sub.max !== null && sub.max > 0;
                          const taskOverMax =
                            hasTaskScore &&
                            hasTaskMax &&
                            (sub.score as number) > (sub.max as number);
                          const isZero = sub.score === 0;

                          return (
                            <div
                              key={`${sub.name}-${work.name}`}
                              className={`inline-flex min-w-[76px] items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[12px] tabular-nums ${
                                !hasTaskScore
                                  ? "border-slate-200/70 bg-white/70 text-slate-400"
                                  : taskOverMax
                                  ? "border-amber-200 bg-amber-50/80 text-amber-800"
                                  : isZero
                                  ? "border-slate-200/80 bg-white text-slate-500"
                                  : "border-blue-200/80 bg-blue-50/60 text-blue-900"
                              }`}
                              title={
                                sub.status
                                  ? `${sub.name}: ${sub.status}`
                                  : `${sub.name}: ${formatScore(sub.score)} баллов`
                              }
                            >
                              <span className="font-medium">{sub.name}</span>

                              {hasTaskScore ? (
                                <span className="font-semibold">
                                  {formatScore(sub.score)}
                                  {hasTaskMax && (
                                    <span className="font-normal opacity-60">
                                      {" "}
                                      / {formatScore(sub.max)}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-[11px] font-medium">
                                  {sub.status ?? "—"}
                                  {hasTaskMax && (
                                    <span className="opacity-60">
                                      {" "}
                                      / {formatScore(sub.max)}
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Course Note & Spreadsheet Link */}
      <div className="mt-5 flex flex-col justify-between gap-4 rounded-2xl border border-slate-100 bg-slate-50/75 p-4 sm:flex-row sm:items-center">
        {course.note && (
          <div className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-slate-500">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <p>{course.note}</p>
          </div>
        )}

        <a
          href={course.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 shadow-2xs transition-all hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700 sm:self-center"
        >
          Открыть ведомость
          <ArrowUpRight className="h-4 w-4" />
        </a>
      </div>
    </div>
  );
}
