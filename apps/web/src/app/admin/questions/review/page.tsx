"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { AdminGate } from "@/components/admin/admin-gate";
import { QuestionPreview } from "@/components/admin/question-preview";
import { ReviewPanel } from "@/components/admin/review-panel";
import { TaxonomyFilter, type TaxonomyFilterValue } from "@/components/admin/taxonomy-filter";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { PageHeading } from "@/components/page-heading";
import { ErrorNotice, Loading } from "@/components/status";
import { countText, QUESTIONS } from "@/lib/format";
import { ADMIN_PERMISSIONS } from "@/lib/permissions";
import { getQuestionVersion, getTaxonomyOutline, listQuestions } from "@/lib/question-api";

export default function ReviewQueuePage() {
  return (
    <AdminGate permission={ADMIN_PERMISSIONS.questionsReview}>
      {(me) => <ReviewQueue userId={me.user.id} />}
    </AdminGate>
  );
}

/**
 * Questions awaiting review, one after another. A decision takes the question
 * out of the queue, so the next one is at the same place; leaving one for
 * later moves past it. The questions of one passage come together.
 */
function ReviewQueue({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const [taxonomy, setTaxonomy] = useState<TaxonomyFilterValue>({
    taxonomyVersionId: "",
    skillId: "",
  });
  const [skipped, setSkipped] = useState(0);
  const queue = useQuery({
    queryKey: ["admin-questions", userId, "review-queue", taxonomy, skipped],
    queryFn: () =>
      listQuestions({
        status: "UNDER_REVIEW",
        order: "CODE",
        limit: 1,
        offset: skipped,
        ...(taxonomy.taxonomyVersionId ? { taxonomyVersionId: taxonomy.taxonomyVersionId } : {}),
        ...(taxonomy.skillId ? { skillId: taxonomy.skillId } : {}),
      }),
  });
  const current = queue.data?.items[0];
  const total = queue.data?.page.total ?? 0;
  const next = () => void queryClient.invalidateQueries({ queryKey: ["admin-questions", userId] });

  return (
    <main id="main-content" className="page stack stack--loose">
      <Link href="/admin/questions" className="text-link text-link--back">
        بنك الأسئلة <Icon name="arrow" />
      </Link>
      <PageHeading
        title="مراجعة متتابعة"
        description="حُلّ السؤال أولًا، ثم قارن حلك بالإجابة المعتمدة واقرأ الشرح قبل أن تقرر. بعد قرارك يظهر السؤال التالي."
      />
      <section className="card admin-form" aria-label="تصفية الأسئلة">
        <TaxonomyFilter
          userId={userId}
          value={taxonomy}
          onChange={(value) => {
            setTaxonomy(value);
            setSkipped(0);
          }}
        />
      </section>

      {queue.isPending ? <Loading /> : null}
      {queue.isError ? (
        <ErrorNotice error={queue.error}>
          <button type="button" className="btn btn--small" onClick={() => queue.refetch()}>
            إعادة المحاولة
          </button>
        </ErrorNotice>
      ) : null}
      {queue.data && !current ? (
        <EmptyState
          title={total > 0 ? "وصلت إلى آخر القائمة" : "لا شيء بانتظار المراجعة"}
          description={
            total > 0
              ? `تركت ${countText(total, QUESTIONS)} لوقت لاحق.`
              : "الأسئلة المرسلة للمراجعة تظهر هنا."
          }
        />
      ) : null}
      {queue.data && !current && total > 0 ? (
        <button type="button" className="btn" onClick={() => setSkipped(0)}>
          العودة إلى ما تركته
        </button>
      ) : null}
      {current ? (
        <QueuedQuestion
          key={current.latestVersion.id}
          userId={userId}
          versionId={current.latestVersion.id}
          code={current.stableCode}
          position={`${skipped + 1} من ${total}`}
          onDecided={next}
          onSkip={() => setSkipped((count) => count + 1)}
        />
      ) : null}
    </main>
  );
}

function QueuedQuestion({
  userId,
  versionId,
  code,
  position,
  onDecided,
  onSkip,
}: {
  userId: string;
  versionId: string;
  code: string;
  position: string;
  onDecided: () => void;
  onSkip: () => void;
}) {
  const version = useQuery({
    queryKey: ["admin-question-version", userId, versionId],
    queryFn: () => getQuestionVersion(versionId),
  });
  const taxonomyVersionId = version.data?.taxonomyVersionId ?? "";
  const outline = useQuery({
    queryKey: ["taxonomy-outline", userId, taxonomyVersionId],
    queryFn: () => getTaxonomyOutline(taxonomyVersionId),
    enabled: taxonomyVersionId !== "",
  });

  if (version.isPending) return <Loading />;
  if (version.isError) return <ErrorNotice error={version.error} />;
  return (
    <>
      <section className="card stack" aria-labelledby="queued-heading">
        <div className="history-toolbar">
          <h2 id="queued-heading">
            <bdi dir="ltr">{code}</bdi>
          </h2>
          <span className="small muted">{position}</span>
        </div>
        <QuestionPreview version={version.data} outline={outline.data} hideAnswer />
      </section>
      <section className="card stack" aria-labelledby="decision-heading">
        <h2 id="decision-heading">قرارك</h2>
        <ReviewPanel versionId={versionId} onDone={onDecided} onStale={onDecided} />
        <div className="row">
          <button type="button" className="btn btn--ghost btn--small" onClick={onSkip}>
            اتركه لوقت لاحق
          </button>
          <Link href={`/admin/question-versions/${versionId}`} className="text-link">
            صفحة النسخة <Icon name="chevron" />
          </Link>
        </div>
      </section>
    </>
  );
}
