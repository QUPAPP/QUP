"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";
import { AdminGate } from "@/components/admin/admin-gate";
import { BulkMove } from "@/components/admin/bulk-move";
import { StatusBadge } from "@/components/admin/status-badge";
import { TaxonomyFilter, type TaxonomyFilterValue } from "@/components/admin/taxonomy-filter";
import { DirectedPhrase } from "@/components/directed-text";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { PageHeading } from "@/components/page-heading";
import { ErrorNotice, Loading } from "@/components/status";
import type { Me } from "@/lib/api";
import { ADMIN_PERMISSIONS, hasPermission } from "@/lib/permissions";
import {
  BULK_FROM,
  type BulkAction,
  listQuestions,
  type QuestionVersionStatus,
} from "@/lib/question-api";
import { QUESTION_TYPES } from "@/lib/question-form";

const PAGE_SIZE = 20;

const STATUS_FILTERS: { value: QuestionVersionStatus | ""; label: string }[] = [
  { value: "", label: "كل الحالات" },
  { value: "DRAFT", label: "مسودة" },
  { value: "UNDER_REVIEW", label: "قيد المراجعة" },
  { value: "APPROVED", label: "معتمد" },
  { value: "PUBLISHED", label: "منشور" },
  { value: "ARCHIVED", label: "مؤرشف" },
];

const TYPE_LABEL = Object.fromEntries(QUESTION_TYPES.map((type) => [type.value, type.label]));

export default function AdminQuestionsPage() {
  return (
    <AdminGate permission={ADMIN_PERMISSIONS.questionsCreate}>
      {(me) => <QuestionBank me={me} />}
    </AdminGate>
  );
}

/** The bulk action that fits the status on screen, for someone allowed to do it. */
function bulkActionFor(status: QuestionVersionStatus | "", me: Me): BulkAction | null {
  if (status === BULK_FROM["submit-review"]) return "submit-review";
  if (status === BULK_FROM.publish && hasPermission(me, ADMIN_PERMISSIONS.questionsPublish)) {
    return "publish";
  }
  return null;
}

function QuestionBank({ me }: { me: Me }) {
  const userId = me.user.id;
  const queryClient = useQueryClient();
  const id = useId();
  const [status, setStatus] = useState<QuestionVersionStatus | "">("");
  const [taxonomy, setTaxonomy] = useState<TaxonomyFilterValue>({
    taxonomyVersionId: "",
    skillId: "",
  });
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);

  const filters = {
    ...(taxonomy.taxonomyVersionId ? { taxonomyVersionId: taxonomy.taxonomyVersionId } : {}),
    ...(taxonomy.skillId ? { skillId: taxonomy.skillId } : {}),
    ...(search ? { search } : {}),
  };
  const filtered = status !== "" || Object.keys(filters).length > 0;
  const questions = useQuery({
    queryKey: ["admin-questions", userId, status, filters, offset],
    queryFn: () =>
      listQuestions({
        limit: PAGE_SIZE,
        offset,
        ...(status ? { status } : {}),
        ...filters,
      }),
    placeholderData: keepPreviousData,
  });
  const page = questions.data?.page;
  const bulkAction = bulkActionFor(status, me);

  return (
    <main id="main-content" className="page stack stack--loose">
      <PageHeading
        title="بنك الأسئلة"
        description="اكتب السؤال، أرسله للمراجعة، ثم يُنشر بعد اعتماده. كل تعديل بعد النشر يكون في نسخة جديدة."
        action={
          <div className="row">
            {hasPermission(me, ADMIN_PERMISSIONS.questionsReview) ? (
              <Link href="/admin/questions/review" className="btn btn--ghost">
                <Icon name="check" /> مراجعة متتابعة
              </Link>
            ) : null}
            <Link href="/admin/questions/generate" className="btn btn--ghost">
              <Icon name="spark" /> توليد بالذكاء الاصطناعي
            </Link>
            <Link href="/admin/questions/new" className="btn">
              <Icon name="plus" /> سؤال جديد
            </Link>
          </div>
        }
      />

      <section className="card stack" aria-labelledby={`${id}-heading`}>
        <h2 id={`${id}-heading`}>الأسئلة</h2>
        <div className="admin-form">
          <div className="field">
            <label className="field__label" htmlFor={`${id}-status`}>
              الحالة
            </label>
            <select
              id={`${id}-status`}
              className="field__input"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as QuestionVersionStatus | "");
                setOffset(0);
              }}
            >
              {STATUS_FILTERS.map((filter) => (
                <option key={filter.value} value={filter.value}>
                  {filter.label}
                </option>
              ))}
            </select>
          </div>
          <TaxonomyFilter
            userId={userId}
            value={taxonomy}
            onChange={(value) => {
              setTaxonomy(value);
              setOffset(0);
            }}
          />
          <search>
            <form
              className="field"
              onSubmit={(event) => {
                event.preventDefault();
                setSearch(searchText.trim());
                setOffset(0);
              }}
            >
              <label className="field__label" htmlFor={`${id}-search`}>
                بحث برمز السؤال أو نصه
              </label>
              <span className="row">
                <input
                  id={`${id}-search`}
                  type="search"
                  className="field__input"
                  maxLength={200}
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                />
                <button type="submit" className="btn btn--small btn--ghost">
                  بحث
                </button>
              </span>
            </form>
          </search>
        </div>

        {questions.isPending ? <Loading /> : null}
        {questions.isError ? (
          <ErrorNotice error={questions.error}>
            <button type="button" className="btn btn--small" onClick={() => questions.refetch()}>
              إعادة المحاولة
            </button>
          </ErrorNotice>
        ) : null}
        {questions.data?.items.length === 0 ? (
          <EmptyState
            title="لا توجد أسئلة هنا"
            description={
              filtered ? "لا توجد أسئلة تطابق هذه التصفية." : "ابدأ بإضافة أول سؤال إلى البنك."
            }
          />
        ) : null}
        {bulkAction && page ? (
          <BulkMove
            key={`${bulkAction}-${JSON.stringify(filters)}`}
            action={bulkAction}
            filters={filters}
            total={page.total}
            onDone={() => {
              setOffset(0);
              void queryClient.invalidateQueries({ queryKey: ["admin-questions", userId] });
            }}
          />
        ) : null}
        {questions.data && questions.data.items.length > 0 ? (
          <ul className="list" aria-busy={questions.isFetching}>
            {questions.data.items.map((question) => (
              <li key={question.id} className="admin-row question-row">
                <Link
                  href={`/admin/question-versions/${question.latestVersion.id}`}
                  className="admin-row__main"
                >
                  <strong>
                    <DirectedPhrase
                      text={question.latestVersion.stemPreview || "(سؤال بلا نص بعد)"}
                    />
                  </strong>
                  <span className="small muted">
                    <span dir="ltr">{question.stableCode}</span>
                    {` · ${TYPE_LABEL[question.latestVersion.questionType]} · النسخة ${question.latestVersion.versionNumber}`}
                  </span>
                </Link>
                <StatusBadge
                  status={question.archivedAt ? "ARCHIVED" : question.latestVersion.status}
                />
              </li>
            ))}
          </ul>
        ) : null}

        {page && page.total > PAGE_SIZE ? (
          <nav className="row" aria-label="صفحات الأسئلة">
            <button
              type="button"
              className="btn btn--small btn--ghost"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              السابق
            </button>
            <span className="small muted">
              {`${page.offset + 1}–${Math.min(page.offset + page.limit, page.total)} من ${page.total}`}
            </span>
            <button
              type="button"
              className="btn btn--small btn--ghost"
              disabled={offset + PAGE_SIZE >= page.total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              التالي
            </button>
          </nav>
        ) : null}
      </section>
    </main>
  );
}
