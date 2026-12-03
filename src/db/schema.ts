import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const DEFAULT_STUDENT = (process.env.NEXT_PUBLIC_MIPT_STUDENT ?? "");

export const appSettings = pgTable("app_settings", {
  profileKey: text("profile_key").primaryKey(),
  selectedStudent: text("selected_student").notNull().default(DEFAULT_STUDENT),
  autoRefresh: boolean("auto_refresh").notNull().default(true),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  lastErrorCount: integer("last_error_count").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sheetCache = pgTable("sheet_cache", {
  courseIndex: integer("course_index").primaryKey(),
  courseName: text("course_name").notNull(),
  rawCsv: text("raw_csv"),
  lastError: text("last_error"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

export const savedGrades = pgTable(
  "saved_grades",
  {
    id: serial("id").primaryKey(),
    studentKey: text("student_key").notNull(),
    studentName: text("student_name").notNull(),
    courseIndex: integer("course_index").notNull(),
    workName: text("work_name").notNull(),
    value: text("value").notNull(),
    numericScore: doublePrecision("numeric_score"),
    maxScore: doublePrecision("max_score"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("saved_grades_student_course_work_idx").on(
      table.studentKey,
      table.courseIndex,
      table.workName
    ),
    index("saved_grades_student_course_idx").on(table.studentKey, table.courseIndex),
  ]
);

export const gradeChanges = pgTable(
  "grade_changes",
  {
    id: serial("id").primaryKey(),
    studentKey: text("student_key").notNull(),
    studentName: text("student_name").notNull(),
    courseIndex: integer("course_index").notNull(),
    courseName: text("course_name").notNull(),
    workName: text("work_name").notNull(),
    oldValue: text("old_value").notNull(),
    newValue: text("new_value").notNull(),
    message: text("message").notNull(),
    acknowledged: boolean("acknowledged").notNull().default(false),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    notifyError: text("notify_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("grade_changes_student_ack_idx").on(
      table.studentKey,
      table.acknowledged,
      table.createdAt
    ),
  ]
);

export type AppSettingsRow = typeof appSettings.$inferSelect;
export type SheetCacheRow = typeof sheetCache.$inferSelect;
export type SavedGradeRow = typeof savedGrades.$inferSelect;
export type GradeChangeRow = typeof gradeChanges.$inferSelect;
