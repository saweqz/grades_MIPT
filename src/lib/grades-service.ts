import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  DEFAULT_STUDENT,
  GradeChangeRow,
  appSettings,
  gradeChanges,
  savedGrades,
  sheetCache,
} from "@/db/schema";
import {
  InvalidOperationError,
  createErrorCourse,
  extractGroupStudents,
  fetchAuxiliarySheet,
  fetchSheet,
  parseCourse,
  parseCsv,
  rankCourse,
} from "./sheets";
import {
  COURSE_META,
  MATH_DETAIL_SHEET,
  OKTCH_SEMESTER_SHEET,
  CourseData,
  DashboardPayload,
  GradeChangeItem,
  NotificationStatus,
  RankEntry,
  formatScore,
  normalizeName,
} from "./types";
import {
  getChannelsStatus,
  notifyExternalChannels,
  retryUnnotifiedChanges,
} from "./notify";

const PROFILE_KEY = "default";
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes, matching original app interval

function mapGradeChange(row: GradeChangeRow): GradeChangeItem {
  return {
    id: row.id,
    studentName: row.studentName,
    courseIndex: row.courseIndex,
    courseName: row.courseName,
    workName: row.workName,
    oldValue: row.oldValue,
    newValue: row.newValue,
    message: row.message,
    acknowledged: row.acknowledged,
    acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getOrCreateSettings() {
  const existing = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.profileKey, PROFILE_KEY))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  const inserted = await db
    .insert(appSettings)
    .values({
      profileKey: PROFILE_KEY,
      selectedStudent: DEFAULT_STUDENT,
      autoRefresh: true,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted.length > 0) return inserted[0];

  const retry = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.profileKey, PROFILE_KEY))
    .limit(1);

  return retry[0];
}

export async function updateSettings(input: {
  selectedStudent?: string;
  autoRefresh?: boolean;
}) {
  const current = await getOrCreateSettings();
  const nextStudent =
    input.selectedStudent && input.selectedStudent.trim().length > 0
      ? input.selectedStudent.trim()
      : current.selectedStudent;
  const nextAutoRefresh =
    typeof input.autoRefresh === "boolean"
      ? input.autoRefresh
      : current.autoRefresh;

  const [updated] = await db
    .update(appSettings)
    .set({
      selectedStudent: nextStudent,
      autoRefresh: nextAutoRefresh,
      updatedAt: new Date(),
    })
    .where(eq(appSettings.profileKey, PROFILE_KEY))
    .returning();

  return updated;
}

export async function getStudentChanges(student: string): Promise<{
  pendingChanges: GradeChangeItem[];
  recentHistory: GradeChangeItem[];
}> {
  const studentKey = normalizeName(student);

  const [pendingRows, historyRows] = await Promise.all([
    db
      .select()
      .from(gradeChanges)
      .where(
        and(
          eq(gradeChanges.studentKey, studentKey),
          eq(gradeChanges.acknowledged, false)
        )
      )
      .orderBy(desc(gradeChanges.createdAt), desc(gradeChanges.id)),
    db
      .select()
      .from(gradeChanges)
      .where(eq(gradeChanges.studentKey, studentKey))
      .orderBy(desc(gradeChanges.createdAt), desc(gradeChanges.id))
      .limit(40),
  ]);

  // Pending displayed in chronological order like C# app, history newest-first
  return {
    pendingChanges: [...pendingRows].reverse().map(mapGradeChange),
    recentHistory: historyRows.map(mapGradeChange),
  };
}

export async function acknowledgeChanges(
  student: string,
  changeId?: number
): Promise<{
  pendingChanges: GradeChangeItem[];
  recentHistory: GradeChangeItem[];
}> {
  const studentKey = normalizeName(student);
  const now = new Date();

  if (typeof changeId === "number") {
    await db
      .update(gradeChanges)
      .set({ acknowledged: true, acknowledgedAt: now })
      .where(
        and(
          eq(gradeChanges.id, changeId),
          eq(gradeChanges.studentKey, studentKey)
        )
      );
  } else {
    await db
      .update(gradeChanges)
      .set({ acknowledged: true, acknowledgedAt: now })
      .where(
        and(
          eq(gradeChanges.studentKey, studentKey),
          eq(gradeChanges.acknowledged, false)
        )
      );
  }

  return getStudentChanges(student);
}

interface LoadedSheet {
  index: number;
  rows: string[][] | null;
  error: string | null;
  fetchedAt: string | null;
}

async function fetchAndCacheAuxiliarySheet(
  sheet: { id: string; gid: string; name: string; cacheIndex: number },
  prevRawCsv: string | null,
  checkedAt: Date
): Promise<string[][] | null> {
  try {
    const { rawCsv, rows } = await fetchAuxiliarySheet(sheet);
    await db
      .insert(sheetCache)
      .values({
        courseIndex: sheet.cacheIndex,
        courseName: sheet.name,
        rawCsv,
        lastError: null,
        fetchedAt: checkedAt,
        checkedAt,
      })
      .onConflictDoUpdate({
        target: sheetCache.courseIndex,
        set: {
          courseName: sheet.name,
          rawCsv,
          lastError: null,
          fetchedAt: checkedAt,
          checkedAt,
        },
      });
    return rows;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Ошибка загрузки дополнительной ведомости.";
    await db
      .insert(sheetCache)
      .values({
        courseIndex: sheet.cacheIndex,
        courseName: sheet.name,
        rawCsv: prevRawCsv,
        lastError: message,
        checkedAt,
      })
      .onConflictDoUpdate({
        target: sheetCache.courseIndex,
        set: { lastError: message, checkedAt },
      });

    if (!prevRawCsv) return null;
    try {
      return parseCsv(prevRawCsv);
    } catch {
      return null;
    }
  }
}

async function fetchAndCacheSheets(): Promise<{
  sheets: LoadedSheet[];
  fallbackLinearRows: string[][] | null;
  detailRows: string[][] | null;
  semesterRows: string[][] | null;
  checkedAt: Date;
}> {
  const checkedAt = new Date();
  const previousCache = await db.select().from(sheetCache);
  const prevByIndex = new Map(previousCache.map((r) => [r.courseIndex, r]));

  const detailPromise = fetchAndCacheAuxiliarySheet(
    MATH_DETAIL_SHEET,
    prevByIndex.get(MATH_DETAIL_SHEET.cacheIndex)?.rawCsv ?? null,
    checkedAt
  );
  const semesterPromise = fetchAndCacheAuxiliarySheet(
    OKTCH_SEMESTER_SHEET,
    prevByIndex.get(OKTCH_SEMESTER_SHEET.cacheIndex)?.rawCsv ?? null,
    checkedAt
  );

  const results = await Promise.all(
    COURSE_META.map(async (meta) => {
      try {
        const { rawCsv, rows } = await fetchSheet(meta.index);
        await db
          .insert(sheetCache)
          .values({
            courseIndex: meta.index,
            courseName: meta.name,
            rawCsv,
            lastError: null,
            fetchedAt: checkedAt,
            checkedAt,
          })
          .onConflictDoUpdate({
            target: sheetCache.courseIndex,
            set: {
              courseName: meta.name,
              rawCsv,
              lastError: null,
              fetchedAt: checkedAt,
              checkedAt,
            },
          });

        return {
          index: meta.index,
          rows,
          error: null,
          fetchedAt: checkedAt.toISOString(),
        } satisfies LoadedSheet;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Ошибка загрузки ведомости.";
        const prev = prevByIndex.get(meta.index);

        await db
          .insert(sheetCache)
          .values({
            courseIndex: meta.index,
            courseName: meta.name,
            rawCsv: prev?.rawCsv ?? null,
            lastError: message,
            fetchedAt: prev?.fetchedAt ?? null,
            checkedAt,
          })
          .onConflictDoUpdate({
            target: sheetCache.courseIndex,
            set: {
              courseName: meta.name,
              lastError: message,
              checkedAt,
            },
          });

        return {
          index: meta.index,
          rows: null,
          error: message,
          fetchedAt: prev?.fetchedAt ? prev.fetchedAt.toISOString() : null,
        } satisfies LoadedSheet;
      }
    })
  );

  let fallbackLinearRows: string[][] | null = null;
  if (!results[0].rows) {
    const cachedLinear = prevByIndex.get(0)?.rawCsv;
    if (cachedLinear) {
      try {
        fallbackLinearRows = parseCsv(cachedLinear);
      } catch {
        fallbackLinearRows = null;
      }
    }
  }

  const [detailRows, semesterRows] = await Promise.all([detailPromise, semesterPromise]);

  return {
    sheets: results,
    fallbackLinearRows,
    detailRows,
    semesterRows,
    checkedAt,
  };
}

async function recordCourseGradesAndDetectChanges(
  student: string,
  courseIndex: number,
  course: CourseData
): Promise<GradeChangeItem[]> {
  const studentKey = normalizeName(student);
  const now = new Date();

  const existing = await db
    .select()
    .from(savedGrades)
    .where(
      and(
        eq(savedGrades.studentKey, studentKey),
        eq(savedGrades.courseIndex, courseIndex)
      )
    );

  const baseline = existing.length > 0;
  const existingMap = new Map(existing.map((row) => [row.workName, row]));
  const detected: GradeChangeItem[] = [];

  for (const work of course.works) {
    const value = work.score !== null ? formatScore(work.score) : "не выставлено";
    const old = existingMap.get(work.name);

    const hasChanged =
      baseline &&
      ((old !== undefined && old.value !== value) ||
        (old === undefined && work.score !== null));

    if (hasChanged) {
      const oldValue = old ? old.value : "не было";
      const message = `${course.name} · ${work.name} · ${oldValue} → ${value}`;
      const [insertedChange] = await db
        .insert(gradeChanges)
        .values({
          studentKey,
          studentName: student,
          courseIndex,
          courseName: course.name,
          workName: work.name,
          oldValue,
          newValue: value,
          message,
          acknowledged: false,
          createdAt: now,
        })
        .returning();

      if (insertedChange) {
        detected.push(mapGradeChange(insertedChange));
      }
    }

    if (!old || old.value !== value || old.maxScore !== work.max) {
      await db
        .insert(savedGrades)
        .values({
          studentKey,
          studentName: student,
          courseIndex,
          workName: work.name,
          value,
          numericScore: work.score,
          maxScore: work.max,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            savedGrades.studentKey,
            savedGrades.courseIndex,
            savedGrades.workName,
          ],
          set: {
            studentName: student,
            value,
            numericScore: work.score,
            maxScore: work.max,
            updatedAt: now,
          },
        });
    }
  }

  return detected;
}

let liveMutex: Promise<void> = Promise.resolve();

/**
 * Serializes live Google Sheets checks so the page, the service worker and the
 * background interval never hammer the sheets at the same time (which would also
 * risk duplicated change rows).
 */
export async function loadDashboard(options?: {
  student?: string;
  forceLive?: boolean;
  persistSelectedStudent?: boolean;
}): Promise<DashboardPayload> {
  if (options?.forceLive === false) {
    return loadDashboardInternal(options);
  }

  const previous = liveMutex;
  let release!: () => void;
  liveMutex = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous.catch(() => undefined);
  try {
    return await loadDashboardInternal(options);
  } finally {
    release();
  }
}

async function loadDashboardInternal(options?: {
  student?: string;
  forceLive?: boolean;
  persistSelectedStudent?: boolean;
}): Promise<DashboardPayload> {
  const settings = await getOrCreateSettings();
  const requestedStudent = options?.student?.trim();
  const student =
    requestedStudent && requestedStudent.length > 0
      ? requestedStudent
      : settings.selectedStudent || DEFAULT_STUDENT;

  const cachedRows = await db.select().from(sheetCache);
  const courseCacheRows = cachedRows.filter((r) =>
    COURSE_META.some((meta) => meta.index === r.courseIndex)
  );
  // The Math Logic detail sheet is a bonus: its absence must never invalidate
  // the five main course cards.
  const cacheComplete =
    courseCacheRows.length === COURSE_META.length &&
    courseCacheRows.every((r) => r.rawCsv !== null && r.lastError === null);

  const lastCheckMs = settings.lastCheckedAt
    ? settings.lastCheckedAt.getTime()
    : 0;
  const cacheFresh =
    cacheComplete &&
    lastCheckMs > 0 &&
    Date.now() - lastCheckMs < CACHE_TTL_MS;

  let sheets: LoadedSheet[];
  let fallbackLinearRows: string[][] | null = null;
  let detailRows: string[][] | null = null;
  let semesterRows: string[][] | null = null;
  let checkedAt: Date | null = settings.lastCheckedAt;
  let fromCache = false;

  if (!options?.forceLive && cacheFresh) {
    fromCache = true;
    const byIdx = new Map(cachedRows.map((r) => [r.courseIndex, r]));

    const detailCache = byIdx.get(MATH_DETAIL_SHEET.cacheIndex);
    if (detailCache?.rawCsv) {
      try {
        detailRows = parseCsv(detailCache.rawCsv);
      } catch {
        detailRows = null;
      }
    }
    const semesterCache = byIdx.get(OKTCH_SEMESTER_SHEET.cacheIndex);
    if (semesterCache?.rawCsv) {
      try {
        semesterRows = parseCsv(semesterCache.rawCsv);
      } catch {
        semesterRows = null;
      }
    }
    sheets = COURSE_META.map((meta) => {
      const row = byIdx.get(meta.index);
      if (!row || row.lastError || !row.rawCsv) {
        return {
          index: meta.index,
          rows: null,
          error: row?.lastError ?? "Нет данных в кэше.",
          fetchedAt: row?.fetchedAt ? row.fetchedAt.toISOString() : null,
        };
      }
      try {
        return {
          index: meta.index,
          rows: parseCsv(row.rawCsv),
          error: null,
          fetchedAt: row.fetchedAt ? row.fetchedAt.toISOString() : null,
        };
      } catch (err) {
        return {
          index: meta.index,
          rows: null,
          error: err instanceof Error ? err.message : "Ошибка разбора CSV.",
          fetchedAt: row.fetchedAt ? row.fetchedAt.toISOString() : null,
        };
      }
    });
  } else {
    const live = await fetchAndCacheSheets();
    sheets = live.sheets;
    fallbackLinearRows = live.fallbackLinearRows;
    detailRows = live.detailRows;
    semesterRows = live.semesterRows;
    checkedAt = live.checkedAt;
  }

  // Strictly compute rankings when live linear algebra sheet loaded (matching C#),
  // while still providing cached student dropdown options if sheet 0 had a transient network error.
  const activeGroupStudents = sheets[0].rows
    ? extractGroupStudents(sheets[0].rows)
    : null;
  const dropdownStudents =
    activeGroupStudents ??
    (fallbackLinearRows ? extractGroupStudents(fallbackLinearRows) : []);

  // Resolve canonical capitalization if the student is in Б05-621
  const canonicalMatch = dropdownStudents.find(
    (name) => normalizeName(name) === normalizeName(student)
  );
  const displayStudent = canonicalMatch ?? student;

  const rankings: (RankEntry[] | null)[] = COURSE_META.map(() => null);
  let mathTestsRanking: RankEntry[] | null = null;
  let mathHomeworkRanking: RankEntry[] | null = null;
  const courses: CourseData[] = [];
  const newChanges: GradeChangeItem[] = [];

  for (let i = 0; i < COURSE_META.length; i++) {
    const sheet = sheets[i];

    if (
      activeGroupStudents &&
      activeGroupStudents.length > 0 &&
      sheet.rows !== null
    ) {
      try {
        rankings[i] = rankCourse(i, sheet.rows, activeGroupStudents, "combined", semesterRows);
        if (i === 2) {
          mathTestsRanking = rankCourse(
            i,
            sheet.rows,
            activeGroupStudents,
            "tests"
          );
          mathHomeworkRanking = rankCourse(
            i,
            sheet.rows,
            activeGroupStudents,
            "homework"
          );
        }
      } catch (err) {
        if (!(err instanceof InvalidOperationError)) {
          rankings[i] = null;
        }
      }
    }

    if (!sheet.rows) {
      courses.push(
        createErrorCourse(
          i,
          sheet.error ?? "Не удалось загрузить ведомость.",
          sheet.fetchedAt
        )
      );
      continue;
    }

    try {
      const parsed = parseCourse(i, sheet.rows, displayStudent, {
        groupStudents: dropdownStudents,
        fetchedAt: sheet.fetchedAt,
        detailRows: i === 2 ? detailRows : null,
        semesterRows: i === 3 ? semesterRows : null,
      });
      courses.push(parsed);

      const courseChanges = await recordCourseGradesAndDetectChanges(
        displayStudent,
        i,
        parsed
      );
      newChanges.push(...courseChanges);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Ошибка обработки ведомости.";
      courses.push(createErrorCourse(i, message, sheet.fetchedAt));
    }
  }

  const errorCount = courses.filter((c) => c.error !== null).length;
  const shouldSaveStudent = options?.persistSelectedStudent !== false;

  await db
    .update(appSettings)
    .set({
      ...(shouldSaveStudent ? { selectedStudent: displayStudent } : {}),
      ...(checkedAt ? { lastCheckedAt: checkedAt } : {}),
      lastErrorCount: errorCount,
      updatedAt: new Date(),
    })
    .where(eq(appSettings.profileKey, PROFILE_KEY));

  // Push new grade changes to external channels (Telegram / webhook). Exactly-once
  // per row is guaranteed by claiming rows in the database.
  let dispatch: { sent: boolean; claimedCount: number } | null = null;
  if (!fromCache && newChanges.length > 0) {
    try {
      const result = await notifyExternalChannels(displayStudent, newChanges);
      dispatch = { sent: result.sent, claimedCount: result.claimedCount };
    } catch (err) {
      console.error("[grades-service] external notification dispatch failed:", err);
    }
  }

  const { pendingChanges, recentHistory } =
    await getStudentChanges(displayStudent);

  return {
    student: displayStudent,
    studentNormalized: normalizeName(displayStudent),
    groupName: "Б05-621",
    groupStudents: dropdownStudents,
    courses,
    rankings,
    mathTestsRanking,
    mathHomeworkRanking,
    pendingChanges,
    recentHistory,
    newChanges,
    autoRefresh: settings.autoRefresh,
    lastCheckedAt: checkedAt ? checkedAt.toISOString() : null,
    errorCount,
    fromCache,
    dispatchedNotify: dispatch !== null && dispatch.sent,
  };
}

export const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Single entry point for background checks (service worker periodic sync, the server
 * interval and the manual "check now"). Never throws — failures are reported so the
 * diagnostics panel can explain why nothing arrived.
 */
export async function runBackgroundCheck(): Promise<{
  ok: boolean;
  checkedAt: string;
  newChanges: number;
  pending: number;
  errorCount: number;
  student: string;
  dispatched: boolean;
  deliveredNow: number;
  messages: string[];
  error?: string;
}> {
  const checkedAt = new Date().toISOString();
  try {
    // Re-deliver anything that could not be sent earlier (channel added later, network down).
    const deliveredNow = await retryUnnotifiedChanges().catch(() => 0);

    const payload = await loadDashboard({ forceLive: true });
    return {
      ok: payload.errorCount < COURSE_META.length,
      checkedAt,
      newChanges: payload.newChanges.length,
      pending: payload.pendingChanges.length,
      errorCount: payload.errorCount,
      student: payload.student,
      dispatched: Boolean(payload.dispatchedNotify) || deliveredNow > 0,
      deliveredNow,
      messages: payload.newChanges.map((change) => change.message),
    };
  } catch (err) {
    console.error("[grades-service] background check failed:", err);
    const settings = await getOrCreateSettings().catch(() => null);
    return {
      ok: false,
      checkedAt,
      newChanges: 0,
      pending: settings
        ? (await getStudentChanges(settings.selectedStudent)).pendingChanges.length
        : 0,
      errorCount: COURSE_META.length,
      student: settings?.selectedStudent ?? DEFAULT_STUDENT,
      dispatched: false,
      deliveredNow: 0,
      messages: [],
      error: err instanceof Error ? err.message : "Не удалось выполнить проверку.",
    };
  }
}

export async function getNotificationStatus(): Promise<NotificationStatus> {
  const settings = await getOrCreateSettings();
  const student = settings.selectedStudent || DEFAULT_STUDENT;
  const { pendingChanges, recentHistory } = await getStudentChanges(student);

  const lastNotify = await db
    .select({ notifyError: gradeChanges.notifyError })
    .from(gradeChanges)
    .where(sql`${gradeChanges.notifyError} is not null`)
    .orderBy(desc(gradeChanges.id))
    .limit(1);

  return {
    student,
    pendingCount: pendingChanges.length,
    historyCount: recentHistory.length,
    lastCheckedAt: settings.lastCheckedAt
      ? settings.lastCheckedAt.toISOString()
      : null,
    errorCount: settings.lastErrorCount,
    autoRefresh: settings.autoRefresh,
    intervalMs: REFRESH_INTERVAL_MS,
    channels: getChannelsStatus(),
    browserNotifications: true,
    lastNotifyError: lastNotify[0]?.notifyError ?? null,
  };
}
