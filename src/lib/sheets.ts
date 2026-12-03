import {
  COURSE_META,
  CourseData,
  MathScoreMode,
  RankEntry,
  WorkItem,
  WorkSubItem,
  cleanDecimal,
  normalizeName,
  shortStudentName,
} from "./types";

export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormatError";
  }
}

export class InvalidOperationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidOperationError";
  }
}

export function getSheetExportUrl(index: number): string {
  const meta = COURSE_META[index];
  return `https://docs.google.com/spreadsheets/d/${meta.id}/export?format=csv&gid=${meta.gid}`;
}

export function getSheetEditUrl(index: number): string {
  const meta = COURSE_META[index];
  return `https://docs.google.com/spreadsheets/d/${meta.id}/edit?gid=${meta.gid}`;
}

export function cell(row: string[], col: number): string {
  return col < row.length ? row[col].trim() : "";
}

function isGroupStudent(name: string): boolean {
  const normalized = normalizeName(name);
  if (!normalized) return false;
  const parts = normalized.split(" ");
  return (
    parts.length >= 2 &&
    normalized !== "IDEAL STUDENT" &&
    shortStudentName(name) !== normalizeName(process.env.MIPT_EXCLUDED_STUDENT)
  );
}

export function extractGroupStudents(linearAlgebraRows: string[][]): string[] {
  const byNormalized = new Map<string, string>();
  for (const row of linearAlgebraRows.slice(2)) {
    const rawName = cell(row, 0);
    if (!isGroupStudent(rawName)) continue;
    const key = normalizeName(rawName);
    if (!byNormalized.has(key)) {
      byNormalized.set(key, rawName);
    }
  }
  return Array.from(byNormalized.values()).sort((a, b) =>
    a.localeCompare(b, "ru")
  );
}

export function numericGrade(value: string): number | null {
  const cleaned = value
    .replace(/\u00a0/g, "")
    .replace(/ /g, "")
    .replace(/,/g, ".")
    .trim();
  if (!cleaned) return null;
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(cleaned)) {
    return null;
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? cleanDecimal(parsed) : null;
}

export function parseStrictNumber(s: string): number | null {
  if (!s || s.trim().length === 0) return null;
  const grade = numericGrade(s);
  if (grade === null) {
    throw new FormatError(`В ячейке баллов находится «${s}».`);
  }
  return grade;
}

function findMathHeader(rows: string[][]): string[] {
  const header = rows.find(
    (row) =>
      normalizeName(cell(row, 0).replace(/^\uFEFF/, "")) === "ГР." &&
      row.some((value) => normalizeName(value) === "ТЕКУЩАЯ СУММА")
  );
  if (!header) {
    throw new InvalidOperationError("Не найдены заголовки ведомости матлогики.");
  }
  return header;
}

function findSingleRow(
  rows: string[][],
  predicate: (row: string[]) => boolean,
  errorMsg: string
): string[] {
  const matches = rows.filter(predicate);
  if (matches.length !== 1) {
    throw new InvalidOperationError(errorMsg);
  }
  return matches[0];
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && i + 1 < text.length && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (c === "," || c === "\n" || c === "\r")) {
      row.push(field);
      field = "";
      if (c !== ",") {
        rows.push(row);
        row = [];
        if (c === "\r" && i + 1 < text.length && text[i + 1] === "\n") {
          i++;
        }
      }
    } else {
      field += c;
    }
  }

  if (quoted) {
    throw new FormatError("Повреждённая выгрузка таблицы.");
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

async function fetchCsvFromUrl(
  url: string
): Promise<{ rawCsv: string; rows: string[][] }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35_000);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Accept: "text/csv,text/plain,*/*",
      },
    });
    if (!response.ok) {
      throw new Error(
        `Не удалось загрузить ведомость (HTTP ${response.status}).`
      );
    }
    const text = await response.text();
    if (text.trimStart().startsWith("<")) {
      throw new Error(
        "Google вернул страницу вместо таблицы. Проверь доступ по ссылке."
      );
    }
    const rows = parseCsv(text);
    return { rawCsv: text, rows };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Превышено время ожидания ответа от Google Таблиц.");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function fetchSheet(
  index: number
): Promise<{ rawCsv: string; rows: string[][] }> {
  return fetchCsvFromUrl(getSheetExportUrl(index));
}

export function fetchAuxiliarySheet(sheet: { id: string; gid: string }): Promise<{
  rawCsv: string;
  rows: string[][];
}> {
  const url = `https://docs.google.com/spreadsheets/d/${sheet.id}/export?format=csv&gid=${sheet.gid}`;
  return fetchCsvFromUrl(url);
}

function getNameColumn(index: number): number {
  return index === 1 || index === 4 ? 1 : index === 2 ? 2 : 0;
}

function readSemesterScores(rows?: string[][] | null): Map<string, string> {
  const scores = new Map<string, string>();
  const header = rows?.findIndex((row) =>
    row.some((value) => normalizeName(value) === "РЕЙТИНГ")
  ) ?? -1;
  if (!rows || header < 0) return scores;
  const column = rows[header].findIndex((value) => normalizeName(value) === "РЕЙТИНГ");
  const students = buildLookup(rows.slice(header + 1), (row) => normalizeName(cell(row, 0)));
  for (const [name, matches] of students) {
    if (!name || matches.length !== 1) continue;
    const value = cell(matches[0], column);
    if (numericGrade(value) !== null) scores.set(name, value);
  }
  return scores;
}

const MATH_SERVICE_COLUMNS =
  /^(?:сумма|участие|сумма за \d+ к\/р|кф\d*|матлог|октч|итого|среднее|№ столбца|гр\.|ориг\. гр\.|оценка|зачёт|перепис\.?|бонус|общ\. сумма|предв\. оценка|№)$/i;

const MATH_MARKERS: Record<string, string> = {
  ".": "не сдано",
  n: "не даётся",
  x: "дорешать",
  v: "зачтено",
};

interface MathDetailBlock {
  key: string;
  start: number;
  end: number;
}

function mathBlockKey(label: string): string | null {
  const kr = label.match(/^(?:к\/р|контрольная работа)\s*№\s*(\d+)/i);
  if (kr) return `КР${kr[1]}`;
  const dz = label.match(/^(?:д\/з|домашка|домашнее задание)\s*№\s*(\d+)/i);
  if (dz) return `ДЗ${dz[1]}`;
  return null;
}

/**
 * Reads per-task scores from the "Основная таблица" sheet of the Math Logic book.
 *
 * Row 1 holds block labels («к/р №1, …», «д/з №2, …»), row 2 holds task headers
 * («Т1», «к4», «Д1» …), the row named «Теоретический максимум» holds task maximums.
 * Only columns with a real task header and an actual score / maximum / marker are kept;
 * service columns (сумма, участие, кф1 …) are excluded.
 */
export function parseMathTaskDetails(
  rows: string[][],
  studentNormalizedName: string
): Map<string, WorkSubItem[]> {
  const result = new Map<string, WorkSubItem[]>();
  if (rows.length < 4) return result;

  const blockRow = rows[1];
  const headerRow = rows[2];
  if (!blockRow || !headerRow) return result;

  const studentRow = rows.find(
    (r) => normalizeName(cell(r, 2)) === studentNormalizedName
  );
  const idealRow = rows.find((r) =>
    normalizeName(cell(r, 2)).includes("ТЕОРЕТИЧЕСКИЙ МАКСИМУМ")
  );
  if (!studentRow || !idealRow) return result;

  const blocks: MathDetailBlock[] = [];
  const starts: { col: number; label: string }[] = [];
  blockRow.forEach((value, col) => {
    if (value.trim()) starts.push({ col, label: value.trim() });
  });

  for (let i = 0; i < starts.length; i++) {
    const key = mathBlockKey(starts[i].label);
    if (!key) continue;
    const start = starts[i].col;
    const end =
      (i + 1 < starts.length ? starts[i + 1].col : headerRow.length) - 1;
    blocks.push({ key, start, end });
  }

  for (const block of blocks) {
    const tasks: WorkSubItem[] = [];

    for (let col = block.start; col <= block.end; col++) {
      const header = cell(headerRow, col);
      if (!header || MATH_SERVICE_COLUMNS.test(header)) continue;

      const rawScore = cell(studentRow, col);
      // Broken spreadsheet formulas must not leak into the UI.
      if (/^#(?:REF|VALUE|DIV|NAME|N\/A)/i.test(rawScore)) continue;

      const rawMax = cell(idealRow, col);
      const score = numericGrade(rawScore);
      const max = numericGrade(rawMax);
      const marker = /^[.nxv]$/i.test(rawScore)
        ? MATH_MARKERS[rawScore.toLowerCase()] ?? rawScore
        : null;

      // Keep only tasks the student actually solved (score > 0).
      // Zeros, empty cells, "не сдано", "не даётся" and similar markers are hidden,
      // so a work never shows tasks that were not given / not solved on it.
      if (score === null || score <= 0) continue;

      tasks.push({
        name: header,
        score,
        max,
        status: null,
      });
    }

    if (tasks.length > 0) {
      result.set(block.key, tasks);
    }
  }

  return result;
}

function buildLookup<T>(
  items: T[],
  keySelector: (item: T) => string
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keySelector(item);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return map;
}

function resolveCppShortName(
  student: string,
  rows: string[][],
  groupStudents: string[]
): string {
  const nameCol = 1;
  const lookupName = normalizeName(student);
  const studentRows = buildLookup(rows, (row) => normalizeName(cell(row, nameCol)));
  if (studentRows.has(lookupName)) return lookupName;

  const shortNames = buildLookup(rows, (row) => shortStudentName(cell(row, nameCol)));
  const shortGroupNames = buildLookup(groupStudents, shortStudentName);
  const sName = shortStudentName(student);
  const groupMatches = shortGroupNames.get(sName) ?? [];
  const rowMatches = shortNames.get(sName) ?? [];

  if (groupMatches.length === 1 && rowMatches.length === 1) {
    const candidate = normalizeName(cell(rowMatches[0], nameCol));
    if (candidate === sName || lookupName === sName) {
      return candidate;
    }
  }
  return lookupName;
}

export function createErrorCourse(
  index: number,
  errorMessage: string,
  fetchedAt: string | null = null
): CourseData {
  const meta = COURSE_META[index];
  return {
    index,
    name: meta.name,
    shortTag: meta.shortTag,
    url: getSheetEditUrl(index),
    note: null,
    error: errorMessage,
    score: null,
    max: null,
    percentage: null,
    works: [],
    gradedWorksCount: 0,
    countableWorksCount: 0,
    fetchedAt,
  };
}

export function parseCourse(
  index: number,
  rows: string[][],
  student: string,
  options?: {
    groupStudents?: string[] | null;
    fetchedAt?: string | null;
    /** "Основная таблица" of the Math Logic book, for per-task score breakdowns. */
    detailRows?: string[][] | null;
    semesterRows?: string[][] | null;
  }
): CourseData {
  const meta = COURSE_META[index];
  const nameCol = getNameColumn(index);
  const targetName =
    index === 1 && options?.groupStudents && options.groupStudents.length > 0
      ? resolveCppShortName(student, rows, options.groupStudents)
      : normalizeName(student);

  const matches = rows.filter((r) => normalizeName(cell(r, nameCol)) === targetName);
  if (matches.length !== 1) {
    throw new FormatError(
      matches.length === 0
        ? "Студент не найден на этом листе."
        : "Найдено несколько студентов с таким ФИО."
    );
  }

  const row = matches[0];
  const works: WorkItem[] = [];
  let score: number | null = null;
  let max: number | null = null;
  let note = "";
  let grade: CourseData["grade"];

  const addStrict = (
    name: string,
    col: number,
    workMax: number | null,
    category?: WorkItem["category"]
  ) => {
    works.push({
      name,
      score: parseStrictNumber(cell(row, col)),
      max: workMax,
      category,
    });
  };

  if (index === 0) {
    const ideal = findSingleRow(
      rows,
      (r) => normalizeName(cell(r, 0)) === "IDEAL STUDENT",
      "Не найдена строка ideal student в ведомости линейной алгебры."
    );
    const actualStudents = rows.slice(2).filter((r) => isGroupStudent(cell(r, 0)));
    const hasGrade = (col: number) =>
      actualStudents.some((r) => numericGrade(cell(r, col)) !== null);
    const addNumeric = (
      name: string,
      col: number,
      workMax: number | null,
      category?: WorkItem["category"]
    ) => {
      works.push({
        name,
        score: numericGrade(cell(row, col)),
        max: workMax,
        category,
      });
    };

    const totals = [13, 36, 47];
    const rawStarts = [9, 20, 43];

    for (let block = 0; block < 3; block++) {
      const start = rawStarts[block];
      const total = totals[block];
      const gradedTasks: number[] = [];
      for (let col = start; col < start + 4; col++) {
        if (hasGrade(col)) gradedTasks.push(col);
      }

      if (gradedTasks.length > 0) {
        const scores = gradedTasks.map((col) => numericGrade(cell(row, col)));
        const subItems: WorkSubItem[] = gradedTasks.map((col) => ({
          name: `Задача ${col - start + 1}`,
          score: numericGrade(cell(row, col)),
          max: 1.5,
        }));
        const anyScore = scores.some((v) => v !== null);
        const totalBlockScore = anyScore
          ? cleanDecimal(scores.reduce<number>((sum, v) => sum + (v ?? 0), 0))
          : null;

        works.push({
          name: `Контрольная №${block + 1}`,
          score: totalBlockScore,
          max: cleanDecimal(gradedTasks.length * 1.5),
          subItems,
          category: "test",
        });
      }

      if (hasGrade(total + 1)) {
        addNumeric(`Семинар · блок ${block + 1}`, total + 1, 1, "seminar");
      }
      if (hasGrade(total + 2)) {
        addNumeric(`Защита и РНО · блок ${block + 1}`, total + 2, 2, "defense");
      }
    }

    for (const col of [3, 4]) {
      if (hasGrade(col)) {
        addNumeric(
          col === 3 ? "Практика" : "Теоретические опросы",
          col,
          parseStrictNumber(cell(ideal, col)),
          col === 3 ? "practice" : "theory"
        );
      }
    }

    score = cleanDecimal(works.reduce((sum, w) => sum + (w.score ?? 0), 0));
    max = cleanDecimal(works.reduce((sum, w) => sum + (w.max ?? 0), 0));
    note =
      "В максимум входят только задачи и оценки, заполненные хотя бы у одного студента. Каждая задача КР — из 1,5 балла. Ноль считается выставленной оценкой. Строка ideal student не участвует в проверке заполненности.";
  } else if (index === 1) {
    if (
      rows.length < 2 ||
      !cell(rows[1], 9).includes("24.09") ||
      !cell(rows[1], 15).includes("ДЗ")
    ) {
      throw new FormatError(
        "Изменилась структура ведомости C++. Требуется обновить соответствие столбцов."
      );
    }
    addStrict("Задание до 24.09", 9, 10, "homework");
    addStrict("Задание до 08.10", 13, 10, "homework");
    addStrict("ДЗ №1 лектора", 15, 10, "homework");
    score = parseStrictNumber(cell(row, 6));
    max = 30;
    note =
      "Три задания по 10 баллов. Презентация учитывается отдельно и не входит в сумму ведомости.";
    addStrict("Презентация · отдельно", 7, null, "extra");
  } else if (index === 2) {
    const ideal = findSingleRow(
      rows,
      (r) => normalizeName(cell(r, 2)) === normalizeName("Теоретический максимум"),
      "Не найдена строка «Теоретический максимум» в ведомости матлогики."
    );
    const header = findMathHeader(rows);
    const total = header.findIndex(
      (value) => normalizeName(value) === "ТЕКУЩАЯ СУММА"
    );
    if (total < 0) {
      throw new InvalidOperationError("Не найден столбец «Текущая сумма».");
    }

    const detailTasks =
      options?.detailRows && options.detailRows.length > 3
        ? parseMathTaskDetails(options.detailRows, targetName)
        : null;

    for (let col = 3; col < total; col++) {
      if (cell(ideal, col) === "" && cell(row, col) === "") continue;
      const rawTitle = cell(header, col).toUpperCase();
      const normalizedTitle = normalizeName(rawTitle);
      let category: WorkItem["category"] = "extra";
      if (/^КР\s*[0-9]+$/.test(normalizedTitle)) category = "test";
      else if (/^ДЗ\s*[0-9]+$/.test(normalizedTitle)) category = "homework";

      const work: WorkItem = {
        name: rawTitle,
        score: parseStrictNumber(cell(row, col)),
        max: parseStrictNumber(cell(ideal, col)),
        category,
      };

      const tasks = detailTasks?.get(normalizedTitle);
      if (tasks && tasks.length > 0) {
        work.subItems = tasks;

        const tasksTotal = cleanDecimal(
          tasks.reduce((sum, t) => sum + (t.score ?? 0), 0)
        );
        if (work.score === 0 && tasksTotal > 0) {
          work.taskNote =
            "В «Основной таблице» уже выставлены баллы за задачи, но в краткой сводке итог по работе пока равен 0 — преподаватель ещё не перенёс результат.";
        } else if (work.score === null && tasksTotal > 0) {
          work.taskNote =
            "Баллы за задачи есть в «Основной таблице», но итог в краткой сводке ещё не выставлен.";
        }
      }

      works.push(work);
    }

    score = parseStrictNumber(cell(row, total));
    max = parseStrictNumber(cell(ideal, total));
    const groupHeader = rows[rows.indexOf(header) - 1] ?? [];
    const guaranteedStart = groupHeader.findIndex(
      (value) => normalizeName(value) === "ГАРАНТИРОВАННАЯ ОЦЕНКА"
    );
    if (guaranteedStart >= 0) {
      const nextGroup = groupHeader.findIndex((value, col) => col > guaranteedStart && value.trim() !== "");
      const gradeColumn = header.findIndex((value, col) =>
        col >= guaranteedStart && (nextGroup < 0 || col < nextGroup) && normalizeName(value) === "ИТОГ"
      );
      if (gradeColumn >= 0 && numericGrade(cell(row, gradeColumn)) !== null) {
        grade = { label: "Гарантированная оценка", value: cell(row, gradeColumn) };
      }
    }
    note =
      "Максимум взят из строки «Теоретический максимум». Отдельные работы допускают превышение. Учитываются работы, включённые преподавателем в краткую сводку. Нажми на количество задач у контрольной или домашки, чтобы увидеть баллы за каждую задачу из «Основной таблицы».";
  } else if (index === 3) {
    if (rows.length < 3) {
      throw new FormatError("Недостаточно строк в ведомости ОКТЧ.");
    }
    let label = "";
    for (let col = 4; col < rows[1].length; col++) {
      if (cell(rows[0], col) !== "") {
        label = cell(rows[0], col);
      }
      if (normalizeName(cell(rows[1], col)) === "СУММА") {
        addStrict(label, col, parseStrictNumber(cell(rows[2], col)), "test");
      }
    }
    if (works.length === 0) {
      throw new FormatError("Не найдены суммы контрольных.");
    }
    score = cleanDecimal(works.reduce((sum, w) => sum + (w.score ?? 0), 0));
    max = cleanDecimal(works.reduce((sum, w) => sum + (w.max ?? 0), 0));
    note =
      "Сумма результатов контрольных. Максимумы взяты из строки 3 ведомости.";
    if (options?.semesterRows) {
      const value = readSemesterScores(options.semesterRows).get(normalizeName(cell(row, 0)));
      if (value !== undefined) grade = { label: "Балл за семестр", value };
    }
  } else {
    // Алгоритмы: Moodle-выгрузка. Col 1 — ФИО, col 4 — «Сумма», col 5 — «Бонус»,
    // cols 6+ — задачи сессий (Контест/Теория). Row 4 — максимумы задач,
    // row 5 — «Идеальный Студент».
    const totalColumn = rows[0]?.findIndex((value) => normalizeName(value) === "СУММА") ?? -1;
    const bonusColumn = rows[0]?.findIndex((value) => normalizeName(value) === "БОНУС") ?? -1;
    const gradeColumn = rows[0]?.findIndex((value) => normalizeName(value) === "ОЦЕНКА") ?? -1;
    if (
      rows.length < 6 ||
      normalizeName(cell(rows[0], 1)) !== "СТУДЕНТ" ||
      totalColumn < 0 || bonusColumn < 0
    ) {
      throw new FormatError(
        "Изменилась структура ведомости алгоритмов. Требуется обновить соответствие столбцов."
      );
    }

    const ideal = findSingleRow(
      rows,
      (r) => normalizeName(cell(r, 1)) === normalizeName("Идеальный Студент"),
      "Не найдена строка «Идеальный Студент» в ведомости алгоритмов."
    );

    // Начала сессий — столбцы со значением «Контест»/«Теория» в строке 2.
    const sessionStarts: number[] = [];
    rows[1].forEach((value, col) => {
      const trimmed = value.trim();
      if (trimmed === "Контест" || trimmed === "Теория") {
        sessionStarts.push(col);
      }
    });
    if (sessionStarts.length === 0) {
      throw new FormatError(
        "Не найдены сессии (Контест/Теория) в ведомости алгоритмов."
      );
    }

    // Столбцы заголовков тем в строке 1.
    const topicCols: number[] = [];
    rows[0].forEach((value, col) => {
      if (col >= sessionStarts[0] && value.trim() !== "") topicCols.push(col);
    });

    const lastTaskCol = rows[3].length - 1;

    for (let i = 0; i < sessionStarts.length; i++) {
      const start = sessionStarts[i];
      const end =
        (i + 1 < sessionStarts.length
          ? sessionStarts[i + 1]
          : lastTaskCol + 1) - 1;

      // Тема сессии: заголовок в начале сессии, иначе ближайший следующий,
      // иначе последний предыдущий (Теория идёт перед своим Контестом).
      let topic = cell(rows[0], start);
      if (!topic) {
        const nextTopic = topicCols.find((c) => c > start);
        topic =
          nextTopic !== undefined
            ? cell(rows[0], nextTopic)
            : cell(rows[0], topicCols[topicCols.length - 1]);
      }
      const sessionType = cell(rows[1], start);
      const sessionDate = cell(rows[2], start);
      const sessionName = `${topic} · ${sessionType}${
        sessionDate ? ` ${sessionDate}` : ""
      }`;

      const subItems: WorkSubItem[] = [];
      let sessionScore: number | null = null;
      let sessionMax = 0;

      for (let col = start; col <= end; col++) {
        const taskScore = numericGrade(cell(row, col));
        const taskMax = numericGrade(cell(rows[4], col));
        if (taskMax !== null) sessionMax += taskMax;
        subItems.push({
          name: cell(rows[3], col) || `Задача ${col - start + 1}`,
          score: taskScore,
          max: taskMax ?? 0,
        });
        if (taskScore !== null) {
          sessionScore = (sessionScore ?? 0) + taskScore;
        }
      }

      works.push({
        name: sessionName,
        score:
          sessionScore !== null ? cleanDecimal(sessionScore) : null,
        max: sessionMax > 0 ? cleanDecimal(sessionMax) : null,
        subItems,
        category: sessionType === "Контест" ? "test" : "homework",
      });
    }

    // Бонус входит в «Сумму», но не имеет максимума.
    works.push({
      name: "Бонус",
      score: numericGrade(cell(row, bonusColumn)),
      max: null,
      category: "extra",
    });

    // Итог — из колонки «Сумма» (с возможными ручными правками преподавателя),
    // запасной вариант — сумма работ.
    const totalFromSheet = numericGrade(cell(row, totalColumn));
    const anyWorkScore = works.some((w) => w.score !== null);
    const computedTotal = cleanDecimal(
      works.reduce((sum, w) => sum + (w.score ?? 0), 0)
    );
    score = totalFromSheet ?? (anyWorkScore ? computedTotal : null);
    max = numericGrade(cell(ideal, totalColumn));
    if (gradeColumn >= 0 && numericGrade(cell(row, gradeColumn)) !== null) {
      grade = { label: "Оценка", value: cell(row, gradeColumn) };
    }
    note =
      "Итоговая сумма берётся из колонки «Сумма» (задачи + бонус, с возможными ручными правками преподавателя). Максимум — сумма «Идеального Студента». Отдельные задачи допускают превышение максимума и штрафы.";
  }

  const percentage =
    score !== null && max !== null && max > 0
      ? cleanDecimal((score / max) * 100)
      : null;

  const countableWorks = works.filter((w) => w.max !== null);
  const gradedCountable = countableWorks.filter((w) => w.score !== null);

  return {
    index,
    name: meta.name,
    shortTag: meta.shortTag,
    url: getSheetEditUrl(index),
    note,
    error: null,
    grade,
    score,
    max,
    percentage,
    works,
    gradedWorksCount: gradedCountable.length,
    countableWorksCount: countableWorks.length,
    fetchedAt: options?.fetchedAt ?? null,
  };
}

export function rankCourse(
  index: number,
  rows: string[][],
  groupStudents: string[],
  mathScore: MathScoreMode = "combined",
  semesterRows?: string[][] | null
): RankEntry[] {
  const entries: RankEntry[] = [];
  const nameColumn = getNameColumn(index);
  const studentRows = buildLookup(rows, (row) =>
    normalizeName(cell(row, nameColumn))
  );
  const shortNames =
    index === 1
      ? buildLookup(rows, (row) => shortStudentName(cell(row, nameColumn)))
      : null;
  const shortGroupNames = buildLookup(groupStudents, shortStudentName);
  const semesterScores = index === 3 ? readSemesterScores(semesterRows) : null;

  const mathPrefix =
    mathScore === "tests" ? "КР" : mathScore === "homework" ? "ДЗ" : "(КР|ДЗ)";
  const mathRegex = new RegExp(`^${mathPrefix}\\s*[0-9]+$`);
  const mathHeader = index === 2 ? findMathHeader(rows) : null;
  const mathColumns =
    index === 2 && mathHeader
      ? Array.from({ length: mathHeader.length }, (_, col) => col).filter(
          (col) => mathRegex.test(normalizeName(cell(mathHeader, col)))
        )
      : null;

  for (const student of groupStudents) {
    const entry: RankEntry = {
      student,
      semesterScore: semesterScores?.get(normalizeName(student)),
      score: null,
      place: null,
      percentile: null,
      status: null,
    };
    entries.push(entry);

    let lookupName = normalizeName(student);
    const sName = shortStudentName(student);

    if (
      !studentRows.has(lookupName) &&
      shortNames !== null &&
      (shortGroupNames.get(sName)?.length ?? 0) === 1 &&
      (shortNames.get(sName)?.length ?? 0) === 1
    ) {
      const candidateRow = shortNames.get(sName)![0];
      const candidate = normalizeName(cell(candidateRow, nameColumn));
      if (candidate === sName || lookupName === sName) {
        lookupName = candidate;
      }
    }

    if (!studentRows.has(lookupName)) {
      entry.status = "Нет в ведомости";
      continue;
    }

    try {
      if (mathColumns !== null) {
        const matches = studentRows.get(lookupName) ?? [];
        if (matches.length !== 1) {
          throw new FormatError("Найдено несколько студентов с таким ФИО.");
        }
        const mathRow = matches[0];
        const grades = mathColumns.map((col) =>
          parseStrictNumber(cell(mathRow, col))
        );
        if (grades.some((g) => g !== null)) {
          entry.score = cleanDecimal(
            grades.reduce<number>((sum, g) => sum + (g ?? 0), 0)
          );
        }
      } else {
        const course = parseCourse(index, rows, lookupName);
        if (course.works.some((w) => w.score !== null)) {
          entry.score = course.score;
        }
      }

      if (entry.score === null) {
        entry.status = "Нет оценки";
      }
    } catch (err) {
      if (err instanceof FormatError) {
        entry.status = "Ошибка в данных";
      } else {
        throw err;
      }
    }
  }

  // Matches C#: OrderByDescending(entry => entry.Score).ThenBy(entry => entry.Student)
  // with null scores placed after all non-null scores.
  const sorted = [...entries].sort((a, b) => {
    if (a.score === null && b.score === null) {
      return a.student.localeCompare(b.student, "ru");
    }
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    if (b.score !== a.score) return b.score - a.score;
    return a.student.localeCompare(b.student, "ru");
  });

  const gradedCount = sorted.filter((e) => e.score !== null).length;
  let idx = 0;
  let nextPlace = 1;

  while (idx < gradedCount) {
    const tieScore = sorted[idx].score;
    let tieEnd = idx + 1;
    while (tieEnd < gradedCount && sorted[tieEnd].score === tieScore) {
      tieEnd++;
    }
    const tieCount = tieEnd - idx;
    const lowerCount = gradedCount - (nextPlace - 1) - tieCount;
    const percentile = cleanDecimal((100 * lowerCount) / gradedCount);

    for (let k = idx; k < tieEnd; k++) {
      sorted[k].place = nextPlace;
      sorted[k].percentile = percentile;
    }

    nextPlace += tieCount;
    idx = tieEnd;
  }

  return sorted;
}
