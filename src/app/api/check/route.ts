import { NextResponse } from "next/server";
import { runBackgroundCheck } from "@/lib/grades-service";
import { ensureBackgroundChecker } from "@/lib/background-checker";

export const dynamic = "force-dynamic";

/**
 * Used by the service worker (periodic background sync / online reconnect) and the
 * in-page timer. Runs a live check of all five sheets and delivers detected changes.
 */
export async function POST() {
  ensureBackgroundChecker();
  try {
    const result = await runBackgroundCheck();
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (err) {
    console.error("[POST /api/check] error:", err);
    return NextResponse.json(
      {
        ok: false,
        checkedAt: new Date().toISOString(),
        newChanges: 0,
        pending: 0,
        errorCount: 5,
        student: "",
        dispatched: false,
        deliveredNow: 0,
        error:
          err instanceof Error
            ? err.message
            : "Фоновая проверка завершилась ошибкой.",
      },
      { status: 500 }
    );
  }
}
