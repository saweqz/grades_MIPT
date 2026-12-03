import { NextRequest, NextResponse } from "next/server";
import { loadDashboard } from "@/lib/grades-service";
import { ensureBackgroundChecker } from "@/lib/background-checker";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  ensureBackgroundChecker();
  try {
    const searchParams = request.nextUrl.searchParams;
    const student = searchParams.get("student") ?? undefined;
    const forceLive = searchParams.get("refresh") === "1";

    const payload = await loadDashboard({
      student,
      forceLive,
      persistSelectedStudent: true,
    });

    return NextResponse.json(payload);
  } catch (err) {
    console.error("[GET /api/grades] error:", err);
    const message =
      err instanceof Error ? err.message : "Не удалось завершить проверку.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  ensureBackgroundChecker();
  try {
    let body: { student?: unknown; forceLive?: unknown } = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const student =
      typeof body.student === "string" && body.student.trim().length > 0
        ? body.student.trim()
        : undefined;
    const forceLive = body.forceLive !== false;

    if (student && student.length > 160) {
      return NextResponse.json(
        { error: "Слишком длинное ФИО студента." },
        { status: 400 }
      );
    }

    const payload = await loadDashboard({
      student,
      forceLive,
      persistSelectedStudent: true,
    });

    return NextResponse.json(payload);
  } catch (err) {
    console.error("[POST /api/grades] error:", err);
    const message =
      err instanceof Error ? err.message : "Не удалось завершить проверку.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
