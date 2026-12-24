import { Inject, Injectable } from "@nestjs/common";
import { InjectPinoLogger, PinoLogger } from "nestjs-pino";

import type { ActorContext } from "../../../common/actor.js";
import { DomainError } from "../../../common/errors/domain-error.js";
import { CATALOG_LOOKUP, type CatalogLookup } from "../../catalog/catalog.contract.js";
import {
  blockAsText,
  DEFAULT_ATTRIBUTION_WEIGHT,
  type DraftContent,
  QUESTION_AUTHOR,
  type QuestionAuthor,
  type RichContent,
} from "../../questions/questions.contract.js";
import { type SuggestedMapping, suggestMapping } from "../domain/column-suggestions.js";
import { questionFingerprint } from "../domain/fingerprint.js";
import {
  ImportAlreadyImported,
  ImportItemNotFound,
  ImportItemNotResolvable,
  ImportMappingInvalid,
  ImportNotFound,
  ImportNotProcessed,
  ImportTaxonomyVersionNotFound,
} from "../domain/import.errors.js";
import { DRAFTS_AT_ONCE, DRAFTS_PER_CALL, PARSER_VERSION } from "../domain/import-limits.js";
import {
  IMPORT_FILE_STORAGE,
  IMPORT_STORE,
  type ImportBatch,
  type ImportFileStorage,
  type ImportItem,
  type ImportItemStatus,
  type ImportStore,
  type ImportTotals,
  type ItemUpdate,
} from "../domain/ports.js";
import {
  type AnswerStyle,
  answerStyleOf,
  type ImportMapping,
  type ImportOutline,
  type NormalisedRow,
  normaliseRow,
} from "../domain/row-normaliser.js";
import { parseTabular } from "../domain/tabular.js";

/** Provenance written on every imported draft (QUESTION_BANK_IMPORT.md "Provenance"). */
const IMPORT_SOURCE_TYPE = "IMPORT";
/** The first data row of a file is its second row: the first names the columns. */
const FIRST_DATA_ROW = 2;
const REQUIRED_FIELDS = ["stem", "correctAnswer", "skill"] as const;
const OPTIONAL_FIELDS = [
  "code",
  "passage",
  "image",
  "imageAlt",
  "subskill",
  "questionType",
  "explanation",
  "difficulty",
  "source",
] as const;

/** A repeated code is certain, so unlike a repeated wording a person cannot include it. */
const DUPLICATE_CODE_ERRORS = ["DUPLICATE_CODE_IN_BANK", "DUPLICATE_CODE_IN_FILE"];
const CODE_TAKEN = "QUESTION_CODE_TAKEN";

export type ResolveAction = "SKIP" | "INCLUDE";

/** What every row of a file is read against. */
interface ReadingContext {
  batch: ImportBatch;
  mapping: ImportMapping;
  taxonomyVersionId: string;
  outline: ImportOutline;
  answerStyle: AnswerStyle;
  /** Uploaded images by the reference a row gives. */
  images: ReadonlyMap<string, string>;
}

/**
 * Structured question import (QUESTION_BANK_IMPORT.md "Structured Import"):
 * upload → map columns → validate and find duplicates → a person reviews →
 * DRAFT questions with provenance. Nothing imported is ever published here:
 * drafts enter the same review as hand-written ones (WORKFLOWS.md §7).
 */
@Injectable()
export class ImportsService {
  constructor(
    @Inject(IMPORT_STORE) private readonly store: ImportStore,
    @Inject(IMPORT_FILE_STORAGE) private readonly files: ImportFileStorage,
    @Inject(CATALOG_LOOKUP) private readonly catalog: CatalogLookup,
    @Inject(QUESTION_AUTHOR) private readonly author: QuestionAuthor,
    @InjectPinoLogger(ImportsService.name) private readonly logger: PinoLogger,
  ) {}

  list(page: { limit: number; offset: number }) {
    return this.store.listBatches(page);
  }

  async get(batchId: string): Promise<{ batch: ImportBatch; suggestedMapping: SuggestedMapping }> {
    const batch = await this.found(batchId);
    return { batch, suggestedMapping: suggestMapping(batch.headers) };
  }

  items(batchId: string, filter: { status?: ImportItemStatus; limit: number; offset: number }) {
    return this.found(batchId).then(() => this.store.items(batchId, filter));
  }

  /** Reads the file under IMPORT_LIMITS, keeps the original privately, one PENDING item per row. */
  async upload(input: { filename: string; bytes: Uint8Array }, actor: ActorContext) {
    const table = parseTabular(input);
    const objectKey = await this.files.save(input.bytes);
    const rows = table.rows.map((cells, index) => ({
      locator: `row ${index + FIRST_DATA_ROW}`,
      raw: Object.fromEntries(table.headers.map((header, column) => [header, cells[column] ?? ""])),
    }));
    const batch = await this.store.createBatch({
      uploadedBy: actor.userId,
      originalFilename: input.filename,
      detectedType: table.type,
      objectKey,
      parserVersion: PARSER_VERSION,
      headers: table.headers,
      rows,
      totals: totalsOf(rows.map(() => ({ status: "PENDING" as const, errors: [] }))),
    });
    this.logger.info({ batchId: batch.id, type: table.type, rows: rows.length }, "Import uploaded");
    return { batch, suggestedMapping: suggestMapping(batch.headers) };
  }

  /**
   * Validates every row against the mapping and taxonomy version, and marks
   * duplicates of the bank and of earlier rows: the same code, or the same
   * wording about the same passage (layer 1: normalised exact hash). Can run again with another mapping until drafts exist; a person's
   * earlier SKIP / INCLUDE choices are reset with it.
   */
  async process(batchId: string, input: { taxonomyVersionId: string; mapping: ImportMapping }) {
    const batch = await this.found(batchId);
    const items = await this.store.allItems(batchId);
    if (items.some((item) => item.status === "IMPORTED")) throw new ImportAlreadyImported();

    const status = await this.catalog.versionStatus(input.taxonomyVersionId);
    const outline =
      status && status !== "ARCHIVED"
        ? await this.catalog.activeOutline(input.taxonomyVersionId)
        : null;
    if (!outline) throw new ImportTaxonomyVersionNotFound();
    assertMappingFits(input.mapping, batch.headers);

    const { mapping } = input;
    const cells = (column: string | undefined) =>
      column ? items.map((item) => (item.payload.raw[column] ?? "").trim()) : [];
    const context: ReadingContext = {
      batch,
      mapping,
      taxonomyVersionId: input.taxonomyVersionId,
      outline: { skills: outline.domains.flatMap((domain) => domain.skills) },
      answerStyle: answerStyleOf(cells(mapping.correctAnswer)),
      images: await this.author.imageIds(cells(mapping.image).map((cell) => cell.toLowerCase())),
    };
    const bank = new Map<string, string>();
    for (const question of await this.author.stemTextsInExam(outline.version.examId)) {
      bank.set(questionFingerprint(question), question.questionId);
    }
    const codesInBank = await this.author.questionsByCode(
      cells(mapping.code).map((cell) => cell.toUpperCase()),
    );
    const seen = { codes: new Set<string>(), fingerprints: new Set<string>() };
    const updates = items.map((item): ItemUpdate & { id: string } => {
      const outcome = this.validate(item, context);
      if (outcome.status !== "VALID") return { id: item.id, ...outcome };
      const code = outcome.payload.row?.code ?? null;
      const fingerprint = outcome.payload.fingerprint ?? "";
      const sameCode = code === null ? undefined : codesInBank.get(code)?.questionId;
      const sameText = bank.get(fingerprint);
      const error = sameCode
        ? "DUPLICATE_CODE_IN_BANK"
        : code !== null && seen.codes.has(code)
          ? "DUPLICATE_CODE_IN_FILE"
          : sameText
            ? "DUPLICATE_IN_BANK"
            : seen.fingerprints.has(fingerprint)
              ? "DUPLICATE_IN_FILE"
              : null;
      if (code !== null) seen.codes.add(code);
      seen.fingerprints.add(fingerprint);
      if (!error) return { id: item.id, ...outcome };
      return {
        id: item.id,
        ...outcome,
        status: "DUPLICATE",
        errors: [error],
        duplicateOfQuestionId: sameCode ?? sameText ?? null,
      };
    });

    await this.store.saveProcessing(batchId, { ...input, items: updates });
    return this.refreshTotals(batchId);
  }

  /** SKIP any row not yet imported; INCLUDE a duplicate a person judged distinct, or undo a skip. */
  async resolve(itemId: string, action: ResolveAction): Promise<ImportItem> {
    const item = await this.store.findItem(itemId);
    if (!item) throw new ImportItemNotFound();
    let update: Omit<ItemUpdate, "duplicateOfQuestionId">;
    if (action === "SKIP" && item.status !== "IMPORTED" && item.status !== "SKIPPED") {
      update = {
        status: "SKIPPED",
        payload: { ...item.payload, skippedFrom: item.status },
        errors: item.errors,
      };
    } else if (
      action === "INCLUDE" &&
      item.status === "DUPLICATE" &&
      !item.errors.some((error) => DUPLICATE_CODE_ERRORS.includes(error))
    ) {
      update = { status: "VALID", payload: item.payload, errors: item.errors };
    } else if (action === "INCLUDE" && item.status === "SKIPPED" && item.payload.skippedFrom) {
      const { skippedFrom, ...payload } = item.payload;
      update = { status: skippedFrom, payload, errors: item.errors };
    } else {
      throw new ImportItemNotResolvable(item.status, action);
    }
    const updated = await this.store.updateItem(itemId, update);
    await this.refreshTotals(item.batchId);
    return updated;
  }

  /**
   * One DRAFT per VALID row, through the question bank's own validation, at
   * most DRAFTS_PER_CALL of them: `remainingDrafts` says whether to call again.
   *
   * Each row is claimed before its draft is written, and the draft's code is
   * fixed per row, so concurrent or repeated calls never import a row twice. A
   * row claimed by a call that was cut off is taken up again by the next one.
   */
  async createDrafts(
    batchId: string,
    actor: ActorContext,
  ): Promise<{ batch: ImportBatch; remainingDrafts: number }> {
    const batch = await this.found(batchId);
    const { taxonomyVersionId } = batch;
    if (!taxonomyVersionId || !batch.mapping) throw new ImportNotProcessed();

    const open = (await this.store.allItems(batchId)).filter(needsDraft);
    const slice = open.slice(0, DRAFTS_PER_CALL);
    // One at a time and before any draft: questions written together may share a passage.
    const passageIds = new Map<string, string>();
    for (const text of new Set(slice.flatMap(({ payload }) => payload.row?.passage ?? []))) {
      passageIds.set(text, await this.author.passageWithText(text, actor));
    }
    const importRow = async (item: ImportItem) => {
      const { row } = item.payload;
      if (!row) return;
      if (item.status === "VALID" && !(await this.store.claimForImport(item.id))) return;
      const content = toDraftContent(row, {
        taxonomyVersionId,
        passageId: passageIds.get(row.passage ?? "") ?? null,
        fallbackSource: sourceOf(item, batch),
      });
      await this.writeDraft(item.id, row.code ?? codeOf(item.id), content, actor);
    };
    for (let start = 0; start < slice.length; start += DRAFTS_AT_ONCE) {
      await Promise.all(slice.slice(start, start + DRAFTS_AT_ONCE).map(importRow));
    }

    const items = await this.store.allItems(batchId);
    const remainingDrafts = Math.max(0, open.length - DRAFTS_PER_CALL);
    if (remainingDrafts > 0) {
      const unfinished = await this.store.updateBatch(batchId, { totals: totalsOf(items) });
      return { batch: unfinished, remainingDrafts };
    }
    const rejected = items.some((item) => item.errors.includes("DRAFT_REJECTED"));
    const finished = await this.store.updateBatch(batchId, {
      status: rejected ? "PARTIALLY_FAILED" : "COMPLETED",
      totals: totalsOf(items),
      completed: true,
    });
    this.logger.info({ batchId, totals: finished.totals }, "Import drafts created");
    return { batch: finished, remainingDrafts };
  }

  /** Writes a claimed row's draft, or finds the one an interrupted call already wrote. */
  private async writeDraft(
    itemId: string,
    code: string,
    content: DraftContent,
    actor: ActorContext,
  ): Promise<void> {
    try {
      const draft = await this.author.createDraft(content, actor, code);
      await this.store.recordImported(itemId, draft.versionId);
    } catch (error) {
      // The bank refused it (e.g. a skill archived since processing): the row says so.
      if (!(error instanceof DomainError)) throw error;
      const written =
        error.code === CODE_TAKEN
          ? (await this.author.questionsByCode([code])).get(code)?.versionId
          : undefined;
      if (written && !(await this.store.importedByAnotherRow(written, itemId))) {
        await this.store.recordImported(itemId, written);
      } else {
        await this.store.recordRejected(itemId, ["DRAFT_REJECTED", error.code]);
      }
    }
  }

  private validate(item: ImportItem, context: ReadingContext): ItemUpdate {
    const { raw } = item.payload;
    const invalid = (errors: string[]): ItemUpdate => ({
      payload: { raw },
      duplicateOfQuestionId: null,
      status: "INVALID",
      errors,
    });
    const normalised = normaliseRow(raw, context.mapping, context.outline, context.answerStyle);
    if (!normalised.ok) return invalid(normalised.errors);

    const { row } = normalised;
    if (row.image) {
      const assetId = context.images.get(row.image.reference);
      if (!assetId) return invalid(["IMAGE_NOT_UPLOADED"]);
      row.image = { ...row.image, reference: assetId };
    }
    const content = toDraftContent(row, {
      taxonomyVersionId: context.taxonomyVersionId,
      passageId: null,
      fallbackSource: sourceOf(item, context.batch),
    });
    const problems = this.author.contentProblems(content);
    if (problems.length > 0) return invalid([...new Set(problems.map((p) => p.rule))]);
    return {
      payload: {
        raw,
        row,
        fingerprint: questionFingerprint({
          text: content.stem.blocks.map(blockAsText).join(" "),
          passage: row.passage,
        }),
      },
      duplicateOfQuestionId: null,
      status: "VALID",
      errors: [],
    };
  }

  private async refreshTotals(batchId: string): Promise<ImportBatch> {
    return this.store.updateBatch(batchId, {
      totals: totalsOf(await this.store.allItems(batchId)),
    });
  }

  private async found(batchId: string): Promise<ImportBatch> {
    const batch = await this.store.findBatch(batchId);
    if (!batch) throw new ImportNotFound();
    return batch;
  }
}

/** Every mapped column must exist; the required fields must be mapped; options 2–6, distinct. */
function assertMappingFits(mapping: ImportMapping, headers: readonly string[]): void {
  const known = new Set(headers);
  const bad: string[] = [];
  for (const field of REQUIRED_FIELDS) {
    if (!known.has(mapping[field])) bad.push(field);
  }
  const optionsOk =
    mapping.options.length >= 2 &&
    new Set(mapping.options).size === mapping.options.length &&
    mapping.options.every((column) => known.has(column));
  if (!optionsOk) bad.push("options");
  for (const field of OPTIONAL_FIELDS) {
    const column = mapping[field];
    if (column !== undefined && !known.has(column)) bad.push(field);
  }
  if (bad.length > 0) throw new ImportMappingInvalid(bad);
}

function sourceOf(item: ImportItem, batch: ImportBatch): string {
  return `${batch.originalFilename} · ${item.sourceLocator}`;
}

/** VALID rows, and rows an interrupted call claimed without recording a draft. */
function needsDraft(item: ImportItem): boolean {
  return (
    item.status === "VALID" ||
    (item.status === "IMPORTED" && item.resultingQuestionVersionId === null)
  );
}

/** The code of a row that brings none: always the same for the row, so a retry cannot duplicate it. */
const codeOf = (itemId: string) => `Q-${itemId.replaceAll("-", "").toUpperCase()}`;

const textContent = (text: string): RichContent => ({ blocks: [{ type: "text", text }] });

function toDraftContent(
  row: NormalisedRow,
  target: { taxonomyVersionId: string; passageId: string | null; fallbackSource: string },
): DraftContent {
  const stem = textContent(row.stem);
  if (row.image) {
    stem.blocks.unshift({ type: "image", assetId: row.image.reference, alt: row.image.alt });
  }
  return {
    questionType: row.questionType,
    stem,
    explanation: row.explanation ? textContent(row.explanation) : null,
    difficulty: row.difficulty,
    taxonomyVersionId: target.taxonomyVersionId,
    passageId: target.passageId,
    sourceType: IMPORT_SOURCE_TYPE,
    sourceReference: row.source ?? target.fallbackSource,
    options: row.options.map((option, index) => ({
      key: option.key,
      content: textContent(option.text),
      isCorrect: option.isCorrect,
      displayOrder: index,
    })),
    mappings: [
      {
        skillId: row.skillId,
        subskillId: row.subskillId,
        role: "PRIMARY",
        attributionWeight: DEFAULT_ATTRIBUTION_WEIGHT.PRIMARY,
        rationale: null,
      },
    ],
  };
}

function totalsOf(items: readonly { status: ImportItemStatus; errors: string[] }[]): ImportTotals {
  const count = (status: ImportItemStatus) => items.filter((item) => item.status === status).length;
  const errors: Record<string, number> = {};
  for (const item of items) {
    if (item.status === "IMPORTED" || item.status === "VALID") continue;
    for (const code of item.errors) errors[code] = (errors[code] ?? 0) + 1;
  }
  return {
    detected: items.length,
    valid: count("VALID"),
    invalid: count("INVALID"),
    duplicate: count("DUPLICATE"),
    imported: count("IMPORTED"),
    skipped: count("SKIPPED"),
    errors,
  };
}
