import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { FastifyRequest } from "fastify";

import { actorFrom } from "../../../common/http/actor-context.js";
import { uuidParam } from "../../../common/validation/schemas.js";
import { ZodValidationPipe } from "../../../common/validation/zod-validation.pipe.js";
import { Permission } from "../../rbac/permissions.js";
import { RequirePermissions } from "../../rbac/require-permissions.js";
import { QuestionsService } from "../application/questions.service.js";
import {
  type BulkVersionsBody,
  bulkVersionsBody,
  type CreateQuestionBody,
  createQuestionBody,
  type DraftContentBody,
  draftContentBody,
  type ListQuestionsQuery,
  listQuestionsQuery,
  toDraftContent,
} from "./questions.dto.js";
import { toQuestionListItemView, toQuestionView, toVersionDetailView } from "./questions.views.js";

/**
 * API_CONTRACTS.md "Questions". Permissions (OPEN_QUESTIONS.md #14, decided):
 *   questions.create  — read, author                     (CONTENT_MANAGER, ADMIN)
 *   questions.publish — approve and publish, archive     (ADMIN only)
 *
 * The class-level permission is a floor: a route added later without its own
 * decorator is still closed to students. Method-level decorators override it
 * (the guard reads the handler first).
 */
@ApiTags("admin: questions")
@RequirePermissions(Permission.QuestionsCreate)
@Controller("admin")
export class AdminQuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  @Get("questions")
  @RequirePermissions(Permission.QuestionsCreate)
  @ApiOperation({ summary: "Questions, each described by its newest version. Paginated." })
  async list(@Query(new ZodValidationPipe(listQuestionsQuery)) query: ListQuestionsQuery) {
    const { items, total } = await this.questions.list(query);
    return {
      items: items.map(toQuestionListItemView),
      page: { limit: query.limit, offset: query.offset, total },
    };
  }

  @Post("questions")
  @RequirePermissions(Permission.QuestionsCreate)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Create a question and its first DRAFT version." })
  async create(
    @Body(new ZodValidationPipe(createQuestionBody)) body: CreateQuestionBody,
    @Req() request: FastifyRequest,
  ) {
    const version = await this.questions.create(
      { stableCode: body.stableCode, content: toDraftContent(body.content) },
      actorFrom(request),
    );
    return toVersionDetailView(version);
  }

  @Get("questions/:id")
  @RequirePermissions(Permission.QuestionsCreate)
  async get(@Param("id", new ZodValidationPipe(uuidParam)) questionId: string) {
    return toQuestionView(await this.questions.get(questionId));
  }

  @Post("questions/:id/versions")
  @RequirePermissions(Permission.QuestionsCreate)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Start the next version as a DRAFT copy of the newest one." })
  async createVersion(
    @Param("id", new ZodValidationPipe(uuidParam)) questionId: string,
    @Req() request: FastifyRequest,
  ) {
    return toVersionDetailView(
      await this.questions.createNextVersion(questionId, actorFrom(request)),
    );
  }

  @Post("questions/:id/archive")
  @RequirePermissions(Permission.QuestionsPublish)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Retire a question and all its versions. Audited." })
  async archive(
    @Param("id", new ZodValidationPipe(uuidParam)) questionId: string,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    await this.questions.archive(questionId, actorFrom(request));
  }

  @Post("question-versions/bulk/publish")
  @RequirePermissions(Permission.QuestionsPublish)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Approve and publish up to 100 versions (ADMIN). Each answers with its error or null, and is audited.",
  })
  async publishMany(
    @Body(new ZodValidationPipe(bulkVersionsBody)) body: BulkVersionsBody,
    @Req() request: FastifyRequest,
  ) {
    return { results: await this.questions.publishMany(body.versionIds, actorFrom(request)) };
  }

  @Get("question-versions/:id")
  @RequirePermissions(Permission.QuestionsCreate)
  @ApiOperation({ summary: "One version with options, answer key, mappings and reviews." })
  async getVersion(@Param("id", new ZodValidationPipe(uuidParam)) versionId: string) {
    return toVersionDetailView(await this.questions.getVersion(versionId));
  }

  @Put("question-versions/:id")
  @RequirePermissions(Permission.QuestionsCreate)
  @ApiOperation({ summary: "Replace the whole content of a DRAFT version." })
  async updateDraft(
    @Param("id", new ZodValidationPipe(uuidParam)) versionId: string,
    @Body(new ZodValidationPipe(draftContentBody)) body: DraftContentBody,
  ) {
    return toVersionDetailView(await this.questions.updateDraft(versionId, toDraftContent(body)));
  }

  @Post("question-versions/:id/publish")
  @RequirePermissions(Permission.QuestionsPublish)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      "Approve and publish a draft in one step (ADMIN). The question's previous live version is archived.",
  })
  async publish(
    @Param("id", new ZodValidationPipe(uuidParam)) versionId: string,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    await this.questions.publish(versionId, actorFrom(request));
  }
}
