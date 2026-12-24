"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { PageHeading } from "@/components/page-heading";
import { ErrorNotice, Loading } from "@/components/status";
import { getDashboard, listExams } from "@/lib/api";
import { examEntry } from "@/lib/next-step";
import { useRequireUser } from "@/lib/session";

export default function ExamsPage() {
  const user = useRequireUser();
  const exams = useQuery({
    queryKey: ["exams"],
    queryFn: listExams,
    enabled: user !== null,
  });
  const dashboard = useQuery({
    queryKey: ["dashboard", user?.id],
    queryFn: getDashboard,
    enabled: user !== null,
  });
  const progressOf = (examId: string) =>
    dashboard.data?.exams.find((entry) => entry.exam.id === examId);
  // What each row says depends on both answers; showing the list on the first would
  // tell a subscriber "not started yet" until the second arrives.
  const loading = exams.isPending || (dashboard.isPending && !exams.isError);

  return (
    <main id="main-content" className="page stack stack--loose">
      <PageHeading
        title="اختر اختبارك"
        description="التشخيص المصغّر مجاني لكل اختبار، ونتيجته المبدئية تظهر فور إكماله."
        action={
          <Link href="/dashboard" className="text-link">
            جلساتي السابقة <Icon name="chevron" />
          </Link>
        }
      />

      {loading ? <Loading /> : null}
      {exams.isError ? (
        <ErrorNotice error={exams.error} onRetry={() => void exams.refetch()} />
      ) : null}
      {dashboard.isError && exams.data ? (
        <ErrorNotice error={dashboard.error} onRetry={() => void dashboard.refetch()} />
      ) : null}
      {exams.data?.items.length === 0 ? (
        <EmptyState
          title="اختباراتك القادمة تبدأ من هنا"
          description="لا توجد اختبارات متاحة حاليًا. ستظهر هنا فور إتاحتها."
        />
      ) : null}

      {!loading && exams.data?.items.length ? (
        <ul className="exam-list">
          {exams.data.items.map((exam) => {
            const progress = progressOf(exam.id);
            const { status, link } = examEntry(
              exam.id,
              progress ?? (dashboard.data ? "NOT_STARTED" : "UNKNOWN"),
            );
            return (
              <li key={exam.id} className="exam-row">
                <div className="exam-row__body">
                  <h2>{exam.nameAr}</h2>
                  {exam.description ? <p className="muted">{exam.description}</p> : null}
                  {status ? (
                    <p className="exam-row__status" data-paid={progress?.hasAccess || undefined}>
                      {status}
                    </p>
                  ) : null}
                </div>
                <div className="exam-row__actions">
                  <Link href={link.href} className="btn">
                    {link.label} <Icon name="arrow" />
                  </Link>
                  {progress?.hasAccess ? (
                    <Link href={`/exams/${exam.id}/profile`} className="text-link">
                      ملف مهاراتي <Icon name="chevron" />
                    </Link>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </main>
  );
}
