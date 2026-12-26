"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorNotice } from "@/components/status";
import { ApiError } from "@/lib/api";
import { countText, QUESTIONS } from "@/lib/format";
import { errorMessage } from "@/lib/messages";
import { type BulkFilters, countUnpublished, publishAll } from "@/lib/question-api";
import { ConfirmAction } from "./confirm-action";
import { useSingleFlight } from "./use-single-flight";

/** One line per reason; the question's own page lists the broken rules in full. */
const refusalText = (code: string) =>
  code === "QUESTION_CONTENT_INVALID"
    ? "تنقصها إجابة صحيحة أو مهارة أساسية."
    : errorMessage(new ApiError(422, code, code, null));

/** Publishes every unpublished question the filters match at once, and reports what was refused. */
export function BulkPublish({
  userId,
  filters,
  onDone,
}: {
  userId: string;
  filters: BulkFilters;
  onDone: () => void;
}) {
  const [published, setPublished] = useState(0);
  const unpublished = useQuery({
    queryKey: ["admin-questions", userId, "unpublished", filters],
    queryFn: () => countUnpublished(filters),
  });
  const send = useSingleFlight(() => publishAll(filters, setPublished));
  const publish = useMutation({
    mutationFn: send,
    onMutate: () => setPublished(0),
    // Also after a failure: the slices before it were published.
    onSettled: onDone,
  });
  const total = unpublished.data ?? 0;
  const refused = Object.entries(publish.data?.refused ?? {});
  const filtered = Object.keys(filters).length > 0;

  return (
    <div className="stack">
      {unpublished.isError ? <ErrorNotice error={unpublished.error} /> : null}
      {publish.isError ? (
        <ErrorNotice error={publish.error}>
          <p>ما نُشر قبل التوقف محفوظ. اضغط الزر مرة أخرى ليُنشر الباقي.</p>
        </ErrorNotice>
      ) : null}
      {publish.isPending ? (
        <p className="small muted" role="status">
          {`نُشر حتى الآن: ${countText(published, QUESTIONS)}. لا تغلق الصفحة حتى يكتمل.`}
        </p>
      ) : null}
      {publish.isSuccess ? (
        <div className="notice notice--success" role="status">
          <p>{`اكتمل النشر: ${countText(publish.data?.published ?? 0, QUESTIONS)}.`}</p>
          {refused.length > 0 ? (
            <>
              <p>بقيت هذه مسودات. افتح السؤال منها واضغط «اعتماد ونشر» لترى ما ينقصه:</p>
              <ul className="problem-list">
                {refused.map(([code, count]) => (
                  <li key={code}>{`${countText(count, QUESTIONS)}: ${refusalText(code)}`}</li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
      {total > 0 || publish.isPending ? (
        <ConfirmAction
          label={`اعتماد ونشر ${filtered ? "المطابق للتصفية" : "كل الأسئلة"} (${countText(total, QUESTIONS)})`}
          description={
            filtered
              ? "تُنشر دفعة واحدة كل الأسئلة غير المنشورة المطابقة للتصفية الحالية، وتصبح متاحة للطلاب مباشرة."
              : "تُنشر دفعة واحدة كل الأسئلة غير المنشورة في كل الاختبارات، وتصبح متاحة للطلاب مباشرة. لنشر اختبار واحد فقط اختره من التصفية أولًا."
          }
          confirmLabel="نعم، اعتمد وانشر"
          primary
          pending={publish.isPending}
          onConfirm={() => publish.mutate(undefined)}
        />
      ) : null}
    </div>
  );
}
