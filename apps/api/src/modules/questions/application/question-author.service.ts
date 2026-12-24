import { Inject, Injectable } from "@nestjs/common";
import { type Database, tables } from "@qup/db";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";

import type { ActorContext } from "../../../common/actor.js";
import { DATABASE } from "../../../infrastructure/database/database.module.js";
import { publishabilityProblems, structuralProblems } from "../domain/content-rules.js";
import { QUESTION_STORE, type QuestionStore } from "../domain/ports.js";
import { blockAsText, type DraftContent, type RichContent } from "../domain/question-content.js";
import type { AssistedVersion, QuestionAuthor } from "../questions.contract.js";
import { PassagesService } from "./passages.service.js";
import { QuestionAssetsService } from "./question-assets.service.js";
import { QuestionsService } from "./questions.service.js";

const { questions, questionPassages, questionVersions, taxonomyVersions } = tables;

/** The questions module's write contract for other modules (QUESTION_AUTHOR). */
@Injectable()
export class QuestionAuthorService implements QuestionAuthor {
  constructor(
    private readonly questions: QuestionsService,
    private readonly passages: PassagesService,
    private readonly assets: QuestionAssetsService,
    @Inject(QUESTION_STORE) private readonly store: QuestionStore,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  contentProblems(content: DraftContent) {
    return [...structuralProblems(content), ...publishabilityProblems(content)];
  }

  async createDraft(content: DraftContent, actor: ActorContext, code?: string) {
    const version = await this.questions.create({ stableCode: code, content }, actor);
    return { questionId: version.questionId, versionId: version.id };
  }

  async stemTextsInExam(examId: string) {
    const rows = await this.db
      .select({
        questionId: questions.id,
        stem: questionVersions.stemContent,
        passage: questionPassages.content,
      })
      .from(questionVersions)
      .innerJoin(questions, eq(questions.id, questionVersions.questionId))
      .innerJoin(taxonomyVersions, eq(taxonomyVersions.id, questionVersions.taxonomyVersionId))
      .leftJoin(questionPassages, eq(questionPassages.id, questionVersions.passageId))
      .where(
        and(
          eq(taxonomyVersions.examId, examId),
          isNull(questions.archivedAt),
          ne(questionVersions.status, "ARCHIVED"),
        ),
      );
    return rows.map((row) => ({
      questionId: row.questionId,
      text: plainText(row.stem as RichContent),
      passage: row.passage ? plainText(row.passage as RichContent) : null,
    }));
  }

  async questionsByCode(codes: readonly string[]) {
    const found = new Map<string, { questionId: string; versionId: string }>();
    if (codes.length === 0) return found;
    const rows = await this.db
      .selectDistinctOn([questions.id], {
        code: questions.stableCode,
        questionId: questions.id,
        versionId: questionVersions.id,
      })
      .from(questions)
      .innerJoin(questionVersions, eq(questionVersions.questionId, questions.id))
      .where(inArray(questions.stableCode, [...new Set(codes)]))
      .orderBy(questions.id, desc(questionVersions.versionNumber));
    for (const { code, ...question } of rows) found.set(code, question);
    return found;
  }

  passageWithText(text: string, actor: ActorContext) {
    return this.passages.withText(text, actor);
  }

  imageIds(references: readonly string[]) {
    return this.assets.imageIds(references);
  }

  async assistedVersion(versionId: string): Promise<AssistedVersion | null> {
    const version = await this.store.findVersion(versionId);
    if (!version) return null;
    return {
      id: version.id,
      status: version.status,
      taxonomyVersionId: version.taxonomyVersionId,
      stem: plainText(version.stem),
      options: [...version.options]
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((option) => ({
          key: option.key,
          text: plainText(option.content),
          isCorrect: option.isCorrect,
        })),
    };
  }
}

/** Text and math sources in order: what a duplicate check compares, and what AI reads. */
function plainText(content: RichContent): string {
  return content.blocks.map(blockAsText).join(" ");
}
