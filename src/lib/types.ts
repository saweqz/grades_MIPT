export type MathScoreMode = "combined" | "tests" | "homework";

export interface WorkSubItem {
  name: string;
  score: number | null;
  /** Maximum for this task, if the teacher specified one. `null` = not stated. */
  max: number | null;
  /** Raw marker from the sheet when a numeric score is absent: ".", "n", "x", "v". */
  status?: string | null;
}

export interface WorkItem {
  name: string;
  score: number | null;
  max: number | null;
  subItems?: WorkSubItem[];
  category?: "test" | "homework" | "seminar" | "defense" | "practice" | "theory" | "extra";
  /** Human-readable explanation when task-level scores and the summary total disagree. */
  taskNote?: string | null;
}

export interface CourseData {
  grade?: { label: string; value: string };
  index: number;
  name: string;
  shortTag: string;
  url: string;
  note: string | null;
  error: string | null;
  score: number | null;
  max: number | null;
  percentage: number | null;
  works: WorkItem[];
  gradedWorksCount: number;
  countableWorksCount: number;
  fetchedAt: string | null;
}

export interface RankEntry {
  semesterScore?: string;
  student: string;
  score: number | null;
  place: number | null;
  percentile: number | null;
  status: string | null;
}

export interface GradeChangeItem {
  id: number;
  studentName: string;
  courseIndex: number;
  courseName: string;
  workName: string;
  oldValue: string;
  newValue: string;
  message: string;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface DashboardPayload {
  student: string;
  studentNormalized: string;
  groupName: string;
  groupStudents: string[];
  courses: CourseData[];
  rankings: (RankEntry[] | null)[];
  mathTestsRanking: RankEntry[] | null;
  mathHomeworkRanking: RankEntry[] | null;
  pendingChanges: GradeChangeItem[];
  recentHistory: GradeChangeItem[];
  newChanges: GradeChangeItem[];
  autoRefresh: boolean;
  lastCheckedAt: string | null;
  errorCount: number;
  fromCache: boolean;
  /** True when new grade changes were pushed to external channels (Telegram/webhook). */
  dispatchedNotify?: boolean;
}

export interface NotificationStatus {
  student: string;
  pendingCount: number;
  historyCount: number;
  lastCheckedAt: string | null;
  errorCount: number;
  autoRefresh: boolean;
  intervalMs: number;
  channels: {
    key: "telegram" | "webhook";
    configured: boolean;
    label: string;
    hint: string;
  }[];
  browserNotifications: boolean;
  lastNotifyError: string | null;
}

/** Extra Math Logic sheet with per-task scores ("Основная таблица"). */
export const MATH_DETAIL_SHEET = {
  id: process.env.NEXT_PUBLIC_MIPT_SHEET_1 ?? "",
  gid: "0",
  name: "Основная таблица · задачи",
  /** Internal cache key, kept out of the COURSE_META index space. */
  cacheIndex: 100,
} as const;

export const OKTCH_SEMESTER_SHEET = {
  id: process.env.NEXT_PUBLIC_MIPT_SHEET_4 ?? "",
  gid: "1560954174",
  name: "ОКТЧ · баллы за семестр",
  cacheIndex: 101,
} as const;

export const COURSE_META = [
  {
    index: 0,
    id: process.env.NEXT_PUBLIC_MIPT_SHEET_2 ?? "",
    gid: "1763613822",
    name: "Линейная алгебра",
    shortTag: "Линал",
    groupScope: "Б05-621",
  },
  {
    index: 1,
    id: process.env.NEXT_PUBLIC_MIPT_SHEET_3 ?? "",
    gid: "602356289",
    name: "C++",
    shortTag: "ТП · C++",
    groupScope: "Б05-621",
  },
  {
    index: 2,
    id: process.env.NEXT_PUBLIC_MIPT_SHEET_1 ?? "",
    gid: "1843014403",
    name: "Матлогика",
    shortTag: "Поток · Б05-621",
    groupScope: "Б05-621",
  },
  {
    index: 3,
    id: process.env.NEXT_PUBLIC_MIPT_SHEET_4 ?? "",
    gid: "1737827825",
    name: "ОКТЧ",
    shortTag: "Комбинаторика и ТЧ",
    groupScope: "Б05-621",
  },
  {
    index: 4,
    id: process.env.NEXT_PUBLIC_MIPT_SHEET_5 ?? "",
    gid: "0",
    name: "Алгоритмы",
    shortTag: "Алгоритмы · Поток",
    groupScope: "Б05-621",
  },
] as const;

/**
 * Matches C# Sheets.Normalize: replaces ё/Ё with е/Е, collapses Unicode whitespace, uppercases.
 */
export function normalizeName(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/[ёЁ]/g, "е")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(" ")
    .toUpperCase();
}

export function shortStudentName(name: string): string {
  return normalizeName(name).split(" ").slice(0, 2).join(" ");
}

/**
 * Matches C# decimal.ToString("0.##", CultureInfo("ru-RU")) with MidpointRounding.AwayFromZero.
 */
export function formatScore(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const sign = n < 0 ? -1 : 1;
  const abs = Math.abs(n);
  // Add tiny epsilon to counteract binary float representation before midpoint away-from-zero rounding
  const rounded = (sign * Math.floor(abs * 100 + 0.5 + 1e-9)) / 100;
  if (Object.is(rounded, -0) || rounded === 0) return "0";
  const fixed = rounded.toFixed(2).replace(/\.?0+$/, "");
  return fixed.replace(".", ",");
}

/**
 * Clean precision helper preventing binary float drift (e.g. 0.1 + 0.2).
 */
export function cleanDecimal(n: number): number {
  const r = Math.round(n * 1_000_000) / 1_000_000;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Parses a Russian formatted score string (e.g. "12,5") back into a number if valid.
 */
export function parseDisplayNumber(s: string): number | null {
  const cleaned = s.replace(/\u00a0/g, "").replace(/ /g, "").replace(",", ".").trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}
