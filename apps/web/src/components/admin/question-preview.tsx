"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { optionRowDirection, optionScriptOf } from "@/lib/diagnostics";
import { getPassage, type QuestionVersion, type TaxonomyOutline } from "@/lib/question-api";
import { DIFFICULTY_PRESETS, QUESTION_TYPES } from "@/lib/question-form";
import { QuestionPassage } from "../question-passage";
import { RichContent } from "../rich-content";
import { ErrorNotice, Loading } from "../status";

const ROLE_LABEL = { PRIMARY: "أساسية", SECONDARY: "ثانوية" } as const;

/** Node id → readable name from the version's outline ("skill ← subskill"). */
function nodeNames(outline: TaxonomyOutline | undefined): Map<string, string> {
  const names = new Map<string, string>();
  for (const domain of outline?.domains ?? []) {
    for (const skill of domain.skills) {
      names.set(skill.id, skill.name);
      for (const subskill of skill.subskills) {
        names.set(subskill.id, `${skill.name} ← ${subskill.name}`);
      }
    }
  }
  return names;
}

/**
 * A version as an admin reviews it: the question as a student would read it,
 * plus what students never see — the answer key, explanation, mappings,
 * difficulty and source. Content is rendered as text, never HTML. With
 * `hideAnswer` the reviewer solves it first and then uncovers the key.
 */
export function QuestionPreview({
  version,
  outline,
  hideAnswer = false,
}: {
  version: QuestionVersion;
  outline: TaxonomyOutline | undefined;
  hideAnswer?: boolean;
}) {
  const rowDirection = optionRowDirection(optionScriptOf(version));
  const [uncovered, setUncovered] = useState(false);
  const showAnswer = !hideAnswer || uncovered;
  const names = nodeNames(outline);
  const preset = DIFFICULTY_PRESETS.find((p) => p.value === version.difficulty);
  const type = QUESTION_TYPES.find((t) => t.value === version.questionType);
  const options = [...version.options].sort((a, b) => a.displayOrder - b.displayOrder);

  return (
    <div className="question-preview stack">
      <p className="small muted">{type?.label}</p>
      {version.passageId ? <PassageOf passageId={version.passageId} /> : null}
      <p className="question-preview__stem">
        {version.stem.blocks.length > 0 ? <RichContent content={version.stem} /> : "(بلا نص)"}
      </p>
      {options.length === 0 ? (
        <p className="small muted">لا توجد خيارات.</p>
      ) : (
        <ol className="question-preview__options">
          {options.map((option) => (
            <li
              key={option.key}
              dir={rowDirection}
              className={
                option.isCorrect && showAnswer
                  ? "question-preview__option is-correct"
                  : "question-preview__option"
              }
            >
              <span className="question-preview__key" dir="ltr">
                {option.key}
              </span>
              <span>
                <RichContent content={option.content} />
              </span>
              {option.isCorrect && showAnswer ? (
                <strong className="small">✓ إجابة صحيحة</strong>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {showAnswer ? null : (
        <button
          type="button"
          className="btn btn--small btn--ghost"
          onClick={() => setUncovered(true)}
        >
          أظهر الإجابة والشرح
        </button>
      )}

      <dl className="question-preview__meta">
        {showAnswer ? (
          <>
            <dt>الشرح</dt>
            <dd>
              {version.explanation ? <RichContent content={version.explanation} /> : "لا يوجد"}
            </dd>
          </>
        ) : null}
        <dt>المهارات</dt>
        <dd>
          {version.mappings.length === 0 ? (
            "لم تُربط بعد"
          ) : (
            <ul className="problem-list">
              {version.mappings.map((mapping) => {
                const id = mapping.skillId ?? mapping.subskillId ?? "";
                return (
                  <li key={id}>
                    {`${names.get(id) ?? "مهارة غير متاحة في الشجرة الحالية"} — ${ROLE_LABEL[mapping.role]} (الوزن ${mapping.attributionWeight})`}
                    {mapping.rationale ? ` · ${mapping.rationale}` : ""}
                  </li>
                );
              })}
            </ul>
          )}
        </dd>
        <dt>الصعوبة</dt>
        <dd>{preset ? preset.label : `مخصص (${version.difficulty})`}</dd>
        <dt>المصدر</dt>
        <dd>
          {[version.sourceType, version.sourceReference].filter(Boolean).join(" · ") || "غير محدد"}
        </dd>
      </dl>
    </div>
  );
}

/** The passage the question is about: without it a reading question cannot be judged. */
function PassageOf({ passageId }: { passageId: string }) {
  const passage = useQuery({
    queryKey: ["admin-passage", passageId],
    queryFn: () => getPassage(passageId),
  });
  if (passage.isPending) return <Loading />;
  if (passage.isError) return <ErrorNotice error={passage.error} />;
  return <QuestionPassage passage={passage.data} />;
}
