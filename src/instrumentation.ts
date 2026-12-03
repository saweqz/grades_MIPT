export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  try {
    const { ensureBackgroundChecker } = await import(
      "@/lib/background-checker"
    );
    ensureBackgroundChecker();
  } catch (err) {
    console.error("[instrumentation] background checker failed to start:", err);
  }
}
