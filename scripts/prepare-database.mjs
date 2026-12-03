import { loadEnvConfig } from "@next/env";
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";

loadEnvConfig(process.cwd());

const location = process.env.MIPT_DATA_DIR ?? path.join(process.cwd(), "data", "database");
fs.mkdirSync(path.dirname(location), { recursive: true });
const db = new PGlite(location);
try {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      profile_key text PRIMARY KEY, selected_student text NOT NULL DEFAULT '',
      auto_refresh boolean NOT NULL DEFAULT true, last_checked_at timestamptz,
      last_error_count integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sheet_cache (
      course_index integer PRIMARY KEY, course_name text NOT NULL, raw_csv text, last_error text,
      fetched_at timestamptz, checked_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS saved_grades (
      id serial PRIMARY KEY, student_key text NOT NULL, student_name text NOT NULL,
      course_index integer NOT NULL, work_name text NOT NULL, value text NOT NULL,
      numeric_score double precision, max_score double precision, updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(student_key, course_index, work_name)
    );
    CREATE TABLE IF NOT EXISTS grade_changes (
      id serial PRIMARY KEY, student_key text NOT NULL, student_name text NOT NULL,
      course_index integer NOT NULL, course_name text NOT NULL, work_name text NOT NULL,
      old_value text NOT NULL, new_value text NOT NULL, message text NOT NULL,
      acknowledged boolean NOT NULL DEFAULT false, acknowledged_at timestamptz,
      notified_at timestamptz, notify_error text, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS grade_changes_student_ack_idx ON grade_changes(student_key, acknowledged, created_at);
  `);

  const legacyPath = path.join(process.env.LOCALAPPDATA ?? "", "MiptGrades", "state.xml");
  const imported = await db.query("SELECT 1 FROM app_settings WHERE profile_key = 'default'");
  if (fs.existsSync(legacyPath) && imported.rows.length === 0) {
    const { XMLParser } = await import("fast-xml-parser");
    const legacy = new XMLParser().parse(fs.readFileSync(legacyPath, "utf8")).SavedState;
    const student = legacy.Student || (process.env.NEXT_PUBLIC_MIPT_STUDENT ?? "");
    await db.transaction(async tx => {
      await tx.query("INSERT INTO app_settings (profile_key, selected_student) VALUES ('default', $1)", [student]);
      const pending = legacy.PendingChanges?.GradeChange;
      for (const change of pending ? (Array.isArray(pending) ? pending : [pending]) : []) {
        await tx.query(`INSERT INTO grade_changes
          (student_key, student_name, course_index, course_name, work_name, old_value, new_value, message)
          VALUES ($1, $2, -1, 'Ранее сохранённое изменение', '', '', '', $3)`,
          [change.Student, student, change.Message]);
      }
    });
  }
  const legacyChanges = await db.query("SELECT id, message FROM grade_changes WHERE course_index = -1 AND work_name = ''");
  const names = ["Линейная алгебра", "C++", "Матлогика", "ОКТЧ"];
  for (const row of legacyChanges.rows) {
    const parts = row.message.split(" · ");
    const courseName = parts.shift();
    const values = (parts.pop() ?? "").split(" → ");
    const workName = parts.join(" · ");
    await db.query(`UPDATE grade_changes SET course_index = $1, course_name = $2,
      work_name = $3, old_value = $4, new_value = $5 WHERE id = $6`,
      [names.indexOf(courseName), courseName, workName || row.message, values[0] ?? "", values[1] ?? "", row.id]);
  }
  console.log("Local database ready.");
} finally {
  await db.close();
}
