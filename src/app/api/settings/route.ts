import { NextRequest, NextResponse } from "next/server";
import { getOrCreateSettings, updateSettings } from "@/lib/grades-service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getOrCreateSettings();
    return NextResponse.json({
      selectedStudent: settings.selectedStudent,
      autoRefresh: settings.autoRefresh,
      lastCheckedAt: settings.lastCheckedAt?.toISOString() ?? null,
      lastErrorCount: settings.lastErrorCount,
    });
  } catch (err) {
    console.error("[GET /api/settings] error:", err);
    return NextResponse.json(
      { error: "Не удалось загрузить настройки." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      selectedStudent?: unknown;
      autoRefresh?: unknown;
    };

    const selectedStudent =
      typeof body.selectedStudent === "string"
        ? body.selectedStudent.trim()
        : undefined;
    const autoRefresh =
      typeof body.autoRefresh === "boolean" ? body.autoRefresh : undefined;

    if (selectedStudent !== undefined && selectedStudent.length > 160) {
      return NextResponse.json(
        { error: "Слишком длинное ФИО студента." },
        { status: 400 }
      );
    }

    const updated = await updateSettings({ selectedStudent, autoRefresh });
    return NextResponse.json({
      selectedStudent: updated.selectedStudent,
      autoRefresh: updated.autoRefresh,
      lastCheckedAt: updated.lastCheckedAt?.toISOString() ?? null,
      lastErrorCount: updated.lastErrorCount,
    });
  } catch (err) {
    console.error("[PATCH /api/settings] error:", err);
    return NextResponse.json(
      { error: "Не удалось сохранить настройки." },
      { status: 500 }
    );
  }
}
