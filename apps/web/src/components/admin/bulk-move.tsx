"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorNotice } from "@/components/status";
import { ApiError } from "@/lib/api";
import { countText, QUESTIONS } from "@/lib/format";
import { errorMessage } from "@/lib/messages";
import { type BulkAction, moveAllVersions } from "@/lib/question-api";
import { ConfirmAction } from "./confirm-action";
import { useSingleFlight } from "./use-single-flight";

const TEXT: Record<BulkAction, { label: (count: string) => string; description: string }> = {
  "submit-review": {
    label: (count) => `إرسال ${count} للمراجعة`,
    description:
      "تُرسل كل المسودات المطابقة للتصفية الحالية، ويُقفل محتواها حتى تُراجع. الاعتماد يبقى سؤالًا سؤالًا.",
  },
  publish: {
    label: (count) => `نشر ${count}`,
    description:
      "تُنشر كل الأسئلة المعتمدة المطابقة للتصفية الحالية، فتصبح متاحة للطلاب في الاختبارات والتدريب.",
  },
};

const codeMessage = (code: string) => errorMessage(new ApiError(422, code, code, null));

/** Submits or publishes everything the current filters match, and reports what was refused. */
export function BulkMove({
  action,
  filters,
  total,
  onDone,
}: {
  action: BulkAction;
  filters: Parameters<typeof moveAllVersions>[1];
  total: number;
  onDone: () => void;
}) {
  const [moved, setMoved] = useState(0);
  const send = useSingleFlight(() => moveAllVersions(action, filters, setMoved));
  const move = useMutation({
    mutationFn: send,
    onMutate: () => setMoved(0),
    // Also after a failure: the slices before it did move.
    onSettled: onDone,
  });
  const refused = Object.entries(move.data?.refused ?? {});

  return (
    <div className="stack">
      {move.isError ? <ErrorNotice error={move.error} /> : null}
      {move.isPending ? (
        <p className="small muted" role="status">{`تم حتى الآن: ${countText(moved, QUESTIONS)}`}</p>
      ) : null}
      {move.isSuccess ? (
        <div className="notice" role="status">
          <p>{`اكتمل: ${countText(move.data?.moved ?? 0, QUESTIONS)}.`}</p>
          {refused.length > 0 ? (
            <ul className="problem-list">
              {refused.map(([code, count]) => (
                <li key={code}>{`${countText(count, QUESTIONS)}: ${codeMessage(code)}`}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {total > 0 || move.isPending ? (
        <ConfirmAction
          label={TEXT[action].label(countText(total, QUESTIONS))}
          description={TEXT[action].description}
          pending={move.isPending}
          onConfirm={() => move.mutate(undefined)}
        />
      ) : null}
    </div>
  );
}
