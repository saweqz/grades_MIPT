import { NextResponse } from "next/server";
import { sendTestNotification } from "@/lib/notify";

export const dynamic = "force-dynamic";

/**
 * Sends a test message to every configured external channel so the user can verify
 * delivery with certainty before relying on it.
 */
export async function POST() {
  try {
    const result = await sendTestNotification();
    return NextResponse.json({
      sent: result.sent,
      channels: result.channels,
    });
  } catch (err) {
    console.error("[POST /api/notifications/test] error:", err);
    return NextResponse.json(
      {
        sent: false,
        channels: [],
        error:
          err instanceof Error
            ? err.message
            : "Не удалось отправить тестовое уведомление.",
      },
      { status: 500 }
    );
  }
}
