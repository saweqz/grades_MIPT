import { NextResponse } from "next/server";
import { getNotificationStatus } from "@/lib/grades-service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getNotificationStatus();
    return NextResponse.json(status);
  } catch (err) {
    console.error("[GET /api/notifications/status] error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Не удалось получить состояние уведомлений.",
      },
      { status: 500 }
    );
  }
}
