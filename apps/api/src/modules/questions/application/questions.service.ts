import { randomBytes } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";

import type { ActorContext } from "../../../common/actor.js";
import { DomainError } from "../../../common/errors/domain-error.js";
import type { ValidationIssue } from "../../../common/validation/zod-validation.pipe.js";
import { CATALOG_LOOKUP, type CatalogLookup } from "../../catalog/catalog.contract.js";
import { publishabilityProblems, structuralProblems } from "../domain/content-rules.js";
import {
  QUESTION_STORE,
  type QuestionListFilter,
  type QuestionListItem,
  type QuestionStore,
  type QuestionSummary,
  type QuestionVersionDetail,
  type ReviewDecision,
} from "../domain/ports.js";
import { assetReferences, type DraftContent } from "../domain/question-content.js";
import {
  InvalidQuestionTransition,
  QuestionArchived,
  QuestionContentInvalid,
  QuestionNotFound,
  QuestionVersionNotFound,
  TaxonomyNotPublished,
} from "../domain/questions.errors.js";
import { PassagesService } from "./passages.service.js";
import { QuestionAssetsService } from "./question-assets.service.js";

const STABLE_CODE_RANDOM_BYTES = 6;
/** Versions moved at the same time by a bulk action; most database connections stay free. */
const BULK_AT_ONCE = 5;

/** What a bulk action did with one version: `error` is null when it moved, else why it did not. */
export interface BulkOutcome {
  versionId: string;
  error: string | null;
}

/**
 * Question bank workflow (WORKFLOWS.md §7, PRD §10–11):
 *
 *   create draft → edit → submit for review → review (approve / send back)
 *   → publish (ADMIN) → … → archive
 *   published edit: new version draft → review → publish (previous archived)
 *
 * Each step checks the version's status to give a clear error; the database
 * enforces the same lifecycle (migration 0007) as the backstop.
 */
@Injectable()
export class QuestionsService {
  constructor(
    @Inject(QUESTION_STORE) private readonly store: QuestionStore,
    @Inject(CATALOG_LOOKUP) private readonly taxonomy: CatalogLookup,
    private readonly assets: QuestionAssetsService,
    private readonly passages: PassagesService,
  ) {}

  async create(
    input: { stableCode: string | undefined; content: DraftContent },
    actor: ActorContext,
  ): Promise<QuestionVersionDetail> {
    await this.assertValidDraft(input.content);
    return this.store.createQuestion(
      { stableCode: input.stableCode ?? generateStableCode(), createdBy: actor.userId },
      input.content,
    );
  }

  list(filter: QuestionListFilter): Promise<{ items: QuestionListItem[]; total: number }> {
    return this.store.listQuestions(filter);
  }

  async get(questionId: string): Promise<QuestionSummary> {
    const question = await this.store.findQuestion(questionId);
    if (!question) throw new QuestionNotFound();
    return question;
  }

  async getVersion(versionId: string): Promise<QuestionVersionDetail> {
    const version = await this.store.findVersion(versionId);
    if (!version) throw new QuestionVersionNotFound();
    return version;
  }

  /** Starts the next version as a DRAFT copy of the newest one (WORKFLOWS.md §7). */
  async createNextVersion(questionId: string, actor: ActorContext): Promise<QuestionVersionDetail> {
    const question = await this.get(questionId);
    if (question.archivedAt) throw new QuestionArchived();
    const newest = question.versions[0];
    if (!newest) throw new QuestionNotFound();
    return this.store.createNextVersion(questionId, await this.getVersion(newest.id), actor.userId);
  }

  async updateDraft(versionId: string, content: DraftContent): Promise<QuestionVersionDetail> {
    const version = await this.getVersion(versionId);
    if (version.status !== "DRAFT") throw new InvalidQuestionTransition("edit", version.status);
    await this.assertValidDraft(content);
    await this.store.replaceDraftContent(versionId, content);
    return this.getVersion(versionId);
  }

  async submitForReview(versionId: string): Promise<void> {
    const version = await this.getVersion(versionId);
    if (version.status !== "DRAFT") {
      throw new InvalidQuestionTransition("submit for review", version.status);
    }
    assertPublishable(version);
    await this.store.transition(versionId, "DRAFT", "UNDER_REVIEW");
  }

  /**
   * APPROVED moves the version on; REJECTED and CHANGES_REQUESTED send it back
   * to DRAFT. The decision is recorded either way (content_reviews).
   */
  async review(
    versionId: string,
    decision: ReviewDecision,
    notes: string | null,
    actor: ActorContext,
  ): Promise<void> {
    const version = await this.getVersion(versionId);
    if (version.status !== "UNDER_REVIEW") {
      throw new InvalidQuestionTransition("review", version.status);
    }
    await this.store.recordReview(
      versionId,
      { reviewerId: actor.userId, decision, notes },
      decision === "APPROVED" ? "APPROVED" : "DRAFT",
    );
  }

  async publish(versionId: string, actor: ActorContext): Promise<void> {
    const version = await this.getVersion(versionId);
    if (version.status !== "APPROVED") {
      throw new InvalidQuestionTransition("publish", version.status);
    }
    const question = await this.get(version.questionId);
    if (question.archivedAt) throw new QuestionArchived();

    assertPublishable(version);
    if ((await this.taxonomy.versionStatus(version.taxonomyVersionId)) !== "PUBLISHED") {
      throw new TaxonomyNotPublished();
    }
    await this.store.publish(version, actor);
  }

  /**
   * Submitting and publishing are mechanical, so they may be done for many
   * versions at once, each checked as if alone. Approval is a person's
   * judgement of one question (PRD §11) and has no bulk form.
   */
  submitManyForReview(versionIds: readonly string[]): Promise<BulkOutcome[]> {
    return eachVersion(versionIds, (id) => this.submitForReview(id));
  }

  publishMany(versionIds: readonly string[], actor: ActorContext): Promise<BulkOutcome[]> {
    return eachVersion(versionIds, (id) => this.publish(id, actor));
  }

  async archive(questionId: string, actor: ActorContext): Promise<void> {
    const question = await this.get(questionId);
    if (question.archivedAt) return; // already archived: idempotent
    await this.store.archiveQuestion(questionId, actor);
  }

  /** Rules that hold for any saved draft: structure, and mappings into the right taxonomy. */
  private async assertValidDraft(content: DraftContent): Promise<void> {
    const problems: ValidationIssue[] = structuralProblems(content).map((problem) => ({
      path: "",
      ...problem,
    }));

    const status = await this.taxonomy.versionStatus(content.taxonomyVersionId);
    if (status === null) {
      problems.push({
        path: "taxonomyVersionId",
        rule: "TAXONOMY_VERSION_MISSING",
        message: "The taxonomy version does not exist.",
      });
    } else {
      const skillIds = content.mappings.flatMap((m) => (m.skillId ? [m.skillId] : []));
      const subskillIds = content.mappings.flatMap((m) => (m.subskillId ? [m.subskillId] : []));
      const found = await this.taxonomy.activeNodesInVersion(content.taxonomyVersionId, {
        skillIds,
        subskillIds,
      });
      content.mappings.forEach((mapping, index) => {
        const known = mapping.skillId
          ? found.skillIds.has(mapping.skillId)
          : mapping.subskillId !== null && found.subskillIds.has(mapping.subskillId);
        if (!known) {
          problems.push({
            path: `mappings.${index}`,
            rule: "MAPPING_OUTSIDE_VERSION",
            message: "Must be an active skill or subskill of the question's taxonomy version.",
          });
        }
      });
    }
    // An image or audio block must point at an uploaded file of that kind.
    const references = assetReferences(content);
    const kinds = await this.assets.kindsOf(references.map((r) => r.assetId));
    for (const reference of references) {
      if (kinds.get(reference.assetId) !== reference.kind) {
        problems.push({
          path: reference.path,
          rule: "ASSET_MISSING",
          message: `No uploaded ${reference.kind.toLowerCase()} with this id.`,
        });
      }
    }
    if (content.passageId !== null && !(await this.passages.exists(content.passageId))) {
      problems.push({
        path: "passageId",
        rule: "PASSAGE_MISSING",
        message: "No reading passage with this id.",
      });
    }
    if (problems.length > 0) throw new QuestionContentInvalid(problems);
  }
}

/** Runs the action on each version; a refused one is reported and never stops the others. */
async function eachVersion(
  versionIds: readonly string[],
  action: (versionId: string) => Promise<void>,
): Promise<BulkOutcome[]> {
  const outcomes: BulkOutcome[] = [];
  for (let start = 0; start < versionIds.length; start += BULK_AT_ONCE) {
    const slice = versionIds.slice(start, start + BULK_AT_ONCE);
    outcomes.push(
      ...(await Promise.all(
        slice.map(async (versionId): Promise<BulkOutcome> => {
          try {
            await action(versionId);
            return { versionId, error: null };
          } catch (error) {
            if (!(error instanceof DomainError)) throw error;
            return { versionId, error: error.code };
          }
        }),
      )),
    );
  }
  return outcomes;
}

function assertPublishable(version: QuestionVersionDetail): void {
  const problems = publishabilityProblems(version);
  if (problems.length > 0) {
    throw new QuestionContentInvalid(problems.map((problem) => ({ path: "", ...problem })));
  }
}

/** Human-typable when an import or author does not supply one, e.g. "Q-7F3A9C1B02D4". */
function generateStableCode(): string {
  return `Q-${randomBytes(STABLE_CODE_RANDOM_BYTES).toString("hex").toUpperCase()}`;
}
