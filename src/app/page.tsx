import { GradesDashboard } from "@/components/GradesDashboard";
import { loadDashboard } from "@/lib/grades-service";
import type { DashboardPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{ student?: string | string[] }>;
}

export default async function HomePage({ searchParams }: PageProps) {
  let initialData: DashboardPayload | null = null;
  let initialError: string | null = null;

  try {
    const resolved = await searchParams;
    const rawStudent = Array.isArray(resolved.student)
      ? resolved.student[0]
      : resolved.student;
    const student =
      typeof rawStudent === "string" && rawStudent.trim().length > 0
        ? rawStudent.trim()
        : undefined;

    initialData = await loadDashboard({
      student,
      forceLive: false,
      persistSelectedStudent: Boolean(student),
    });
  } catch (err) {
    console.error("[HomePage] initial load error:", err);
    initialError =
      err instanceof Error
        ? `Не удалось загрузить ведомости: ${err.message}`
        : "Не удалось загрузить ведомости.";
  }

  return (
    <GradesDashboard initialData={initialData} initialError={initialError} />
  );
}
