"use client";

import { ArrowUpRight, Award, Search, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  MathScoreMode,
  RankEntry,
  formatScore,
  normalizeName,
} from "@/lib/types";

interface CourseRankingViewProps {
  courseIndex: number;
  courseUrl: string;
  ranking: RankEntry[] | null;
  studentNormalized: string;
  mathMode: MathScoreMode;
  onChangeMathMode: (mode: MathScoreMode) => void;
  onSelectStudent: (student: string) => void;
}

function getPlaceBadge(place: number | null) {
  if (place === null) {
    return <span className="text-slate-300">—</span>;
  }
  if (place === 1) {
    return (
      <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-amber-100/90 px-1.5 text-[12.5px] font-bold text-amber-800 ring-1 ring-amber-300/60 tabular-nums">
        1
      </span>
    );
  }
  if (place === 2) {
    return (
      <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-slate-200/80 px-1.5 text-[12.5px] font-bold text-slate-700 ring-1 ring-slate-300/70 tabular-nums">
        2
      </span>
    );
  }
  if (place === 3) {
    return (
      <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-orange-100/90 px-1.5 text-[12.5px] font-bold text-orange-800 ring-1 ring-orange-300/60 tabular-nums">
        3
      </span>
    );
  }
  return (
    <span className="inline-flex h-7 min-w-7 items-center justify-center px-1.5 text-[13px] font-semibold text-slate-500 tabular-nums">
      {place}
    </span>
  );
}

function getStatusPill(status: string | null) {
  if (!status) return null;
  if (status === "Ошибка в данных") {
    return (
      <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-0.5 text-[11.5px] font-medium text-rose-700">
        {status}
      </span>
    );
  }
  if (status === "Нет в ведомости") {
    return (
      <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-700">
        {status}
      </span>
    );
  }
  return (
    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11.5px] font-medium text-slate-500">
      {status}
    </span>
  );
}

export function CourseRankingView({
  courseIndex,
  courseUrl,
  ranking,
  studentNormalized,
  mathMode,
  onChangeMathMode,
  onSelectStudent,
}: CourseRankingViewProps) {
  const [search, setSearch] = useState("");

  const stats = useMemo(() => {
    if (!ranking) return null;
    const graded = ranking.filter((e) => e.score !== null);
    const maxScore = graded.reduce(
      (max, e) => Math.max(max, e.score ?? 0),
      0
    );
    const ownEntry =
      ranking.find((e) => normalizeName(e.student) === studentNormalized) ??
      null;
    return {
      graded,
      gradedCount: graded.length,
      totalCount: ranking.length,
      maxScore,
      ownEntry,
    };
  }, [ranking, studentNormalized]);

  const filteredRanking = useMemo(() => {
    if (!ranking) return [];
    const q = normalizeName(search);
    if (!q) return ranking;
    return ranking.filter((entry) => normalizeName(entry.student).includes(q));
  }, [ranking, search]);

  return (
    <div className="p-5 sm:p-6">
      {/* Math Logic Mode Switch + Search Bar */}
      <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        {courseIndex === 2 ? (
          <div
            role="radiogroup"
            aria-label="Режим рейтинга матлогики"
            className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1"
          >
            {(
              [
                { key: "combined", label: "Контрольные + домашки" },
                { key: "tests", label: "Только контрольные" },
                { key: "homework", label: "Только домашки" },
              ] as const
            ).map((option) => {
              const active = mathMode === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChangeMathMode(option.key)}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-all ${
                    active
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[13px] text-slate-500">
            <Users className="h-4 w-4 text-slate-400" />
            {stats ? (
              <span>
                С баллами{" "}
                <strong className="font-semibold text-slate-700 tabular-nums">
                  {stats.gradedCount}
                </strong>{" "}
                из{" "}
                <strong className="font-semibold text-slate-700 tabular-nums">
                  {stats.totalCount}
                </strong>{" "}
                студентов Б05-621
              </span>
            ) : (
              <span>Группа Б05-621</span>
            )}
          </div>
        )}

        {ranking && ranking.length > 0 && (
          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Фильтр по ФИО…"
              className="w-full rounded-xl border border-slate-200/90 bg-slate-50/70 py-1.5 pr-8 pl-8.5 text-[13px] text-slate-800 placeholder:text-slate-400 transition-colors focus:border-blue-400 focus:bg-white focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Empty Ranking State */}
      {!ranking || !stats ? (
        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 px-5 py-8 text-center text-[13.5px] text-slate-600">
          Для рейтинга нужны ведомость предмета и список Б05-621. Попробуй
          обновить данные.
        </div>
      ) : (
        <>
          {/* Current Student Summary + Mini Distribution */}
          {stats.ownEntry && stats.ownEntry.place !== null && (
            <div className="mb-4 flex flex-col justify-between gap-4 rounded-2xl border border-blue-200/80 bg-gradient-to-r from-blue-50/85 to-slate-50/60 px-4 py-3.5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
                  <Award className="h-5 w-5" />
                </span>
                <div>
                  <div className="text-[14.5px] font-semibold text-slate-900 tabular-nums">
                    Твоё место — {stats.ownEntry.place}{" "}
                    <span className="font-normal text-slate-500">
                      · с баллами {stats.gradedCount} из {stats.totalCount}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-slate-600 tabular-nums">
                    <span>
                      Сумма:{" "}
                      <strong className="font-semibold text-slate-800">
                        {formatScore(stats.ownEntry.score)}
                      </strong>
                    </span>
                    {stats.ownEntry.percentile !== null && (
                      <span>
                        Процентиль:{" "}
                        <strong className="font-semibold text-blue-700">
                          {formatScore(stats.ownEntry.percentile)} %
                        </strong>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Compact Group Score Distribution Bars */}
              {stats.graded.length > 1 && stats.maxScore > 0 && (
                <div
                  className="flex h-10 items-end gap-1 self-end sm:self-center"
                  aria-label="Распределение баллов группы Б05-621"
                >
                  {stats.graded.map((item) => {
                    const isMe =
                      normalizeName(item.student) === studentNormalized;
                    const hPct = Math.max(
                      14,
                      Math.round(((item.score ?? 0) / stats.maxScore) * 100)
                    );
                    return (
                      <div
                        key={item.student}
                        title={`#${item.place} ${item.student}: ${formatScore(
                          item.score
                        )}`}
                        className={`w-2 rounded-t-sm transition-all ${
                          isMe
                            ? "w-2.5 bg-blue-600 shadow-[0_0_0_2px_rgba(37,99,235,0.22)]"
                            : "bg-blue-200/80 hover:bg-blue-300"
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Ranking Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
            <div className="max-h-[480px] overflow-x-auto overflow-y-auto">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50/95 text-[11.5px] font-semibold tracking-wide text-slate-500 uppercase backdrop-blur-xs">
                  <tr>
                    <th className="w-16 px-4 py-2.5">Место</th>
                    <th className="px-3 py-2.5">Студент</th>
                    <th className="w-36 px-3 py-2.5 text-right">{courseIndex === 3 ? "За контрольные" : "Баллы"}</th>
                    {courseIndex === 3 && (
                      <th className="w-32 px-3 py-2.5 text-right">Балл за семестр</th>
                    )}
                    <th className="hidden w-28 px-3 py-2.5 text-right sm:table-cell">
                      Процентиль
                    </th>
                    <th className="w-36 px-4 py-2.5 text-right">Статус</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13.5px]">
                  {filteredRanking.map((entry) => {
                    const isOwn =
                      normalizeName(entry.student) === studentNormalized;
                    const scoreRatio =
                      entry.score !== null && stats.maxScore > 0
                        ? Math.max(
                            0,
                            Math.min(100, (entry.score / stats.maxScore) * 100)
                          )
                        : 0;

                    return (
                      <tr
                        key={entry.student}
                        onClick={() => {
                          if (!isOwn) onSelectStudent(entry.student);
                        }}
                        title={
                          isOwn
                            ? "Выбранный студент"
                            : `Переключиться на ${entry.student}`
                        }
                        className={`transition-colors ${
                          isOwn
                            ? "bg-[#EBF2FF] font-semibold text-slate-900"
                            : "cursor-pointer text-slate-700 hover:bg-slate-50/90"
                        }`}
                      >
                        <td
                          className={`px-4 py-2.5 ${
                            isOwn ? "border-l-3 border-l-blue-600" : ""
                          }`}
                        >
                          {getPlaceBadge(entry.place)}
                        </td>

                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={
                                isOwn
                                  ? "font-semibold text-blue-950"
                                  : entry.score === null
                                  ? "text-slate-500"
                                  : "font-medium text-slate-800"
                              }
                            >
                              {entry.student}
                            </span>
                            {isOwn && (
                              <span className="rounded-md bg-blue-600 px-1.5 py-0.5 text-[10.5px] font-semibold text-white">
                                Вы
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {entry.score !== null ? (
                            <div className="inline-flex flex-col items-end gap-1">
                              <span
                                className={
                                  isOwn
                                    ? "font-bold text-blue-950"
                                    : "font-semibold text-slate-900"
                                }
                              >
                                {formatScore(entry.score)}
                              </span>
                              {stats.maxScore > 0 && (
                                <span className="block h-1 w-16 overflow-hidden rounded-full bg-slate-200/70">
                                  <span
                                    className={`block h-full rounded-full ${
                                      isOwn ? "bg-blue-600" : "bg-slate-400/75"
                                    }`}
                                    style={{ width: `${scoreRatio}%` }}
                                  />
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>

                        {courseIndex === 3 && (
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {entry.semesterScore ?? "—"}
                          </td>
                        )}
                        <td className="hidden px-3 py-2.5 text-right text-[12.5px] text-slate-500 tabular-nums sm:table-cell">
                          {entry.percentile !== null
                            ? `${formatScore(entry.percentile)} %`
                            : "—"}
                        </td>

                        <td className="px-4 py-2.5 text-right">
                          {entry.status ? (
                            getStatusPill(entry.status)
                          ) : (
                            <span
                              className="text-[12px] text-slate-400"
                              title="Оценки выставлены, ошибок в данных нет"
                            >
                              без замечаний
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {filteredRanking.length === 0 && (
                    <tr>
                      <td
                        colSpan={courseIndex === 3 ? 6 : 5}
                        className="px-4 py-8 text-center text-[13px] text-slate-400"
                      >
                        Студенты по запросу «{search}» не найдены.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ranking Footer */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[12px] text-slate-400">
            <span>
              При равной сумме баллов место общее. Нажмите на строку одногруппника, чтобы открыть его результаты.
            </span>
            <a
              href={courseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-slate-600 transition-colors hover:text-blue-700"
            >
              Открыть ведомость
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </>
      )}
    </div>
  );
}
