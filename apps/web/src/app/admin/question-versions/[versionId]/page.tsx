"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AdminGate } from "@/components/admin/admin-gate";
import { InactiveExamsNotice } from "@/components/admin/inactive-exams-notice";
import { ContentErrorNotice } from "@/components/admin/question-editor/content-error";
import { QuestionEditor } from "@/components/admin/question-editor/question-editor";
import { QuestionPreview } from "@/components/admin/question-preview";
import { StatusBadge } from "@/components/admin/status-badge";
import { useSingleFlight } from "@/components/admin/use-single-flight";
import { Icon } from "@/components/icon";
import { PageHeading } from "@/components/page-heading";
import { ErrorNotice, Loading } from "@/components/status";
import { isApiError, type Me } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { ADMIN_PERMISSIONS, hasPermission } from "@/lib/permissions";
import {
  getQuestion,
  getQuestionVersion,
  getTaxonomyOutline,
  publishVersion,
  type QuestionVersion,
} from "@/lib/question-api";

const DECISION_LABEL = {
  APPROVED: "اعتُمدت",
  CHANGES_REQUESTED: "طُلبت تعديلات",
  REJECTED: "رُفضت",
} as const;

export default function QuestionVersionPage() {
  const { versionId } = useParams<{ versionId: string }>();
  return (
    <AdminGate permission={ADMIN_PERMISSIONS.questionsCreate}>
      {(me) => <VersionAdmin me={me} versionId={versionId} />}
    </AdminGate>
  );
}

function VersionAdmin({ me, versionId }: { me: Me; versionId: string }) {
  const userId = me.user.id;
  const queryClient = useQueryClient();
  const versionKey = ["admin-question-version", userId, versionId];
  const version = useQuery({ queryKey: versionKey, queryFn: () => getQuestionVersion(versionId) });

  if (version.isPending) {
    return (
      <main id="main-content" className="page">
        <Loading />
      </main>
    );
  }
  if (version.isError) {
    return (
      <main id="main-content" className="page">
        <ErrorNotice error={version.error}>
          <Link href="/admin/questions" className="btn btn--small">
            بنك الأسئلة
          </Link>
        </ErrorNotice>
      </main>
    );
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: versionKey });
    void queryClient.invalidateQueries({
      queryKey: ["admin-question", userId, version.data.questionId],
    });
    void queryClient.invalidateQueries({ queryKey: ["admin-questions", userId] });
  };

  return <VersionDetails me={me} version={version.data} refresh={refresh} />;
}

function VersionDetails({
  me,
  version,
  refresh,
}: {
  me: Me;
  version: QuestionVersion;
  refresh: () => void;
}) {
  const userId = me.user.id;
  const question = useQuery({
    queryKey: ["admin-question", userId, version.questionId],
    queryFn: () => getQuestion(version.questionId),
  });
  const outline = useQuery({
    queryKey: ["taxonomy-outline", userId, version.taxonomyVersionId],
    queryFn: () => getTaxonomyOutline(version.taxonomyVersionId),
  });
  const [unsaved, setUnsaved] = useState(false);

  // Another person moved the version on: show what it is now.
  const refreshIfStale = (error: unknown) => {
    if (isApiError(error, "QUESTION_VERSION_CHANGED")) refresh();
    if (isApiError(error, "INVALID_QUESTION_TRANSITION")) refresh();
  };
  const sendPublish = useSingleFlight(() => publishVersion(version.id));
  const publish = useMutation({
    mutationFn: sendPublish,
    onSuccess: refresh,
    onError: refreshIfStale,
  });

  const archived = question.data?.archivedAt != null;
  const canPublish = hasPermission(me, ADMIN_PERMISSIONS.questionsPublish);
  const code = question.data?.stableCode;
  const published = version.status === "PUBLISHED" && !archived;
  const unpublished = !archived && version.status !== "PUBLISHED" && version.status !== "ARCHIVED";

  return (
    <main id="main-content" className="page stack stack--loose">
      <Link href={`/admin/questions/${version.questionId}`} className="text-link text-link--back">
        {code ? `السؤال ${code}` : "صفحة السؤال"} <Icon name="arrow" />
      </Link>
      <PageHeading
        title={`النسخة ${version.versionNumber}${code ? ` من ${code}` : ""}`}
        description={`آخر تعديل ${formatDateTime(version.updatedAt)}`}
        action={<StatusBadge status={archived ? "ARCHIVED" : version.status} />}
      />

      {published ? (
        <p className="notice notice--success" role="status">
          السؤال منشور.
        </p>
      ) : null}
      {canPublish && (published || unpublished) ? (
        <InactiveExamsNotice userId={userId} taxonomyVersionId={version.taxonomyVersionId} />
      ) : null}

      <section className="card stack" aria-labelledby="preview-heading">
        <h2 id="preview-heading">السؤال</h2>
        <QuestionPreview version={version} outline={outline.data} />
        {unpublished && !canPublish ? <p className="muted">ينشره مدير المنصة حين يكتمل.</p> : null}
        {unpublished && canPublish ? (
          <>
            {publish.isError ? <ContentErrorNotice error={publish.error} /> : null}
            {unsaved ? (
              <p className="notice" role="status">
                احفظ التغييرات أولًا؛ يُنشر ما حُفظ فقط.
              </p>
            ) : null}
            <div className="row">
              <button
                type="button"
                className="btn"
                disabled={unsaved || publish.isPending}
                onClick={() => publish.mutate(undefined)}
              >
                <Icon name="check" />
                {publish.isPending ? "جارٍ النشر…" : "اعتماد ونشر"}
              </button>
              <span className="small muted">يظهر للطلاب مباشرة في التدريب والاختبارات.</span>
            </div>
          </>
        ) : null}
      </section>

      {version.status === "DRAFT" && !archived ? (
        <details className="card edit-panel">
          <summary>
            <h2>تعديل السؤال</h2>
          </summary>
          <QuestionEditor
            mode="edit"
            version={version}
            userId={userId}
            onSaved={refresh}
            onStale={refresh}
            onDirtyChange={setUnsaved}
          />
        </details>
      ) : null}

      {version.status === "PUBLISHED" || version.status === "ARCHIVED" || archived ? (
        <p className="small muted">
          هذه النسخة للقراءة فقط. لأي تعديل أنشئ نسخة جديدة من{" "}
          <Link href={`/admin/questions/${version.questionId}`}>صفحة السؤال</Link>.
        </p>
      ) : null}

      {version.reviews.length > 0 ? (
        <section className="card stack" aria-labelledby="history-heading">
          <h2 id="history-heading">سجل الاعتماد</h2>
          <ol className="list">
            {[...version.reviews].reverse().map((review) => (
              <li key={`${review.createdAt}-${review.decision}`} className="admin-row review-entry">
                <span className="admin-row__main">
                  <strong>{DECISION_LABEL[review.decision]}</strong>
                  <span className="small muted">{formatDateTime(review.createdAt)}</span>
                  {review.notes ? (
                    <span className="review-entry__notes">{review.notes}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </main>
  );
}
