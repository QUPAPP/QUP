"use client";

import Link from "next/link";
import { useState } from "react";
import type { RichContent as RichContentData } from "@/lib/api";
import { optionLabel, optionRowDirection, optionScriptOf } from "@/lib/diagnostics";
import { TRY_QUESTIONS, type TryQuestion as TryQuestionData } from "@/lib/try-questions";
import { Icon } from "./icon";
import { RichContent } from "./rich-content";

const text = (value: string): RichContentData => ({ blocks: [{ type: "text", text: value }] });

/**
 * A question from each exam, answered on the landing page without an account.
 * It is drawn with the real question's styles, so what a visitor tries is what
 * a student gets. Nothing is sent or stored.
 */
export function TryQuestion() {
  const [examIndex, setExamIndex] = useState(0);
  const question = TRY_QUESTIONS[examIndex];
  if (!question) return null;
  return (
    <section className="try" id="try" aria-labelledby="try-title">
      <div className="try__inner">
        <div className="try__intro">
          <p className="eyebrow">جرّب الآن</p>
          <h2 id="try-title">سؤال واحد، وشرح تفهم منه أين أخطأت.</h2>
          <p className="muted">
            اختر اختبارك وأجب. هكذا يظهر لك السؤال والشرح في التدريب، مع اسم المهارة التي يقيسها.
          </p>
          <fieldset className="chip-group">
            <legend className="visually-hidden">اختر الاختبار</legend>
            {TRY_QUESTIONS.map((item, index) => (
              <button
                key={item.exam}
                type="button"
                className="chip"
                aria-pressed={index === examIndex}
                onClick={() => setExamIndex(index)}
              >
                {item.exam}
              </button>
            ))}
          </fieldset>
          <p className="small muted">أسئلة توضيحية من إعداد QUP، وليست من اختبارات رسمية.</p>
        </div>
        <SampleQuestion key={question.exam} question={question} />
      </div>
    </section>
  );
}

function SampleQuestion({ question }: { question: TryQuestionData }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const answered = chosen !== null;
  const correct = chosen === question.correctIndex;
  const script = optionScriptOf({
    stem: text(question.stem),
    options: question.options.map((option) => ({ content: text(option) })),
  });

  const stateOf = (index: number) => {
    if (!answered) return "";
    if (index === question.correctIndex) return " option--correct";
    return index === chosen ? " option--wrong" : "";
  };

  return (
    <div className="card question-card try__card">
      <div className="question-meta">
        <span>
          يقيس: <bdi>{question.skill}</bdi>
        </span>
        <span className="sample-tag">سؤال توضيحي</span>
      </div>
      <div className="try__stem" id="try-stem">
        <RichContent content={text(question.stem)} />
      </div>
      <ul className="try__options" aria-labelledby="try-stem">
        {question.options.map((option, index) => (
          <li key={option}>
            {/* Stays focusable once answered, so a keyboard user keeps their place. */}
            <button
              type="button"
              className={`option${stateOf(index)}`}
              dir={optionRowDirection(script)}
              aria-disabled={answered}
              aria-pressed={index === chosen}
              onClick={() => {
                if (!answered) setChosen(index);
              }}
            >
              <span className="option__content">
                <RichContent content={text(option)} />
              </span>
              {answered && index === question.correctIndex ? (
                <span className="visually-hidden">الإجابة الصحيحة</span>
              ) : null}
              <span className="option-key" aria-hidden="true">
                {optionLabel(index, script)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="try__outcome" aria-live="polite">
        {answered ? (
          <>
            <p className="try__verdict" data-correct={correct}>
              {correct ? "إجابة صحيحة." : "إجابة غير صحيحة، وهذا سبب الصحيحة:"}
            </p>
            <div className="review">
              <RichContent content={text(question.explanation)} />
            </div>
            <Link href="/register" className="btn">
              ابدأ التشخيص المجاني <Icon name="arrow" />
            </Link>
          </>
        ) : null}
      </div>
    </div>
  );
}
