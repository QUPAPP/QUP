"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

import { Icon, type IconName } from "@/components/icon";
import { ErrorNotice, Loading } from "@/components/status";
import { getDashboard, isApiError, listExams, startMiniDiagnostic } from "@/lib/api";
import { diagnosticEntry } from "@/lib/diagnostic-entry";
import { useRequireUser } from "@/lib/session";

/** What a student should know before the one free diagnostic (OPEN_QUESTIONS.md #10a, #10c). */
const facts: { icon: IconName; title: string; body: string }[] = [
  {
    icon: "target",
    title: "مرة واحدة لكل اختبار",
    body: "خذه في وقت تقدر تركّز فيه، حتى تعبّر النتيجة عن مستواك.",
  },
  {
    icon: "clock",
    title: "بلا مؤقت",
    body: "خذ وقتك. كل إجابة تؤكدها تُحفظ، وتقدر تتوقف وتكمل لاحقًا من حيث وصلت.",
  },
  {
    icon: "alert",
    title: "السؤال الذي تتخطاه يُحسب غير صحيح",
    body: "كما في الاختبار الحقيقي. اقرأ السؤال جيدًا قبل أن تتخطاه.",
  },
  {
    icon: "chart",
    title: "نتيجتك فور الانتهاء",
    body: "مستواك التشخيصي، وأبرز نقاط قوتك، وأكثر المهارات حاجة إلى تدريب.",
  },
];

/**
 * The step before the free diagnostic: it can be taken once, so it starts when
 * the student says so. One already begun or finished skips straight to it.
 */
export default function DiagnosticPage() {
  const { examId } = useParams<{ examId: string }>();
  const router = useRouter();
  const user = useRequireUser();
  const exams = useQuery({ queryKey: ["exams"], queryFn: listExams, enabled: user !== null });
  const dashboard = useQuery({
    queryKey: ["dashboard", user?.id],
    queryFn: getDashboard,
    enabled: user !== null,
  });
  const start = useMutation({
    mutationFn: () => startMiniDiagnostic(examId),
    onSuccess: (session) => router.replace(`/assessments/${session.id}`),
    onError: (error) => {
      const finished = finishedSessionId(error);
      if (finished) router.replace(`/assessments/${finished}/result`);
    },
  });

  const progress = dashboard.data?.exams.find((entry) => entry.exam.id === examId);
  const entry = diagnosticEntry(progress?.nextStep);
  const resumeId = entry.type === "RESUME" ? entry.sessionId : null;
  const { mutate, isIdle } = start;
  useEffect(() => {
    if (resumeId) router.replace(`/assessments/${resumeId}`);
    // Finished already: asking to start creates nothing and answers with the finished session.
    else if (entry.type === "FINISHED" && isIdle) mutate();
  }, [resumeId, entry.type, isIdle, mutate, router]);

  const leaving =
    entry.type !== "INTRO" || start.isSuccess || finishedSessionId(start.error) !== undefined;
  const failed = start.isError && finishedSessionId(start.error) === undefined;
  const examName = exams.data?.items.find((exam) => exam.id === examId)?.nameAr;

  if (user === null || dashboard.isPending || (leaving && !failed)) {
    return (
      <main id="main-content" className="page page--focused stack stack--loose">
        <h1>التشخيص المصغّر</h1>
        <Loading label="جارٍ تجهيز التشخيص…" />
      </main>
    );
  }

  return (
    <main id="main-content" className="page page--focused stack stack--loose">
      <div className="stack">
        <p className="eyebrow">{examName ? `${examName} · مجاني` : "مجاني"}</p>
        <h1>التشخيص المصغّر</h1>
        <p className="muted">
          أسئلة قليلة مختارة من أقسام الاختبار، تعطيك قراءة أولى لمستواك. هذا ما تحتاج معرفته قبل أن
          تبدأ.
        </p>
      </div>
      <ul className="intro-facts">
        {facts.map((fact) => (
          <li key={fact.title}>
            <Icon name={fact.icon} />
            <div>
              <h2>{fact.title}</h2>
              <p>{fact.body}</p>
            </div>
          </li>
        ))}
      </ul>
      {failed ? <ErrorNotice error={start.error} /> : null}
      <div className="row">
        <button
          type="button"
          className="btn btn--large"
          disabled={start.isPending}
          onClick={() => start.mutate()}
        >
          {start.isPending ? "جارٍ التجهيز…" : "ابدأ التشخيص"} <Icon name="arrow" />
        </button>
        <Link href="/exams" className="text-link">
          ليس الآن
        </Link>
      </div>
    </main>
  );
}

function finishedSessionId(error: unknown): string | undefined {
  return isApiError(error, "MINI_DIAGNOSTIC_ALREADY_COMPLETED")
    ? (error.details as { sessionId?: string } | undefined)?.sessionId
    : undefined;
}
