import { NextRequest, NextResponse } from "next/server";
import { acknowledgeChanges } from "@/lib/grades-service";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      student?: unknown;
      changeId?: unknown;
    };

    if (typeof body.student !== "string" || body.student.trim().length === 0) {
      return NextResponse.json(
        { error: "Не указан студент для подтверждения изменений." },
        { status: 400 }
      );
    }

    const changeId =
      typeof body.changeId === "number" && Number.isInteger(body.changeId)
        ? body.changeId
        : undefined;

    const result = await acknowledgeChanges(body.student.trim(), changeId);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[POST /api/changes/acknowledge] error:", err);
    const message =
      err instanceof Error
        ? err.message
        : "Не удалось сохранить отметку о просмотре.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
