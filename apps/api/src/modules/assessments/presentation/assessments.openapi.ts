import type { ApiResponseSchemaHost } from "@nestjs/swagger";

/**
 * Response schemas of the OpenAPI document, for the responses a client reads
 * field by field. The prose contract is API_CONTRACTS.md "Assessments".
 */
type Schema = ApiResponseSchemaHost["schema"];

const dateTime = { type: "string", format: "date-time" } satisfies Schema;
const integer = { type: "integer", minimum: 0 } satisfies Schema;

const codeAndLabel = {
  type: "object",
  required: ["code", "label"],
  properties: { code: { type: "string" }, label: { type: "string" } },
} satisfies Schema;

const ratedSkills = {
  type: "array",
  items: {
    type: "object",
    required: ["skill", "rating"],
    properties: { skill: { type: "string" }, rating: codeAndLabel },
  },
} satisfies Schema;

export const sessionDetailSchema = {
  type: "object",
  required: [
    "id",
    "examId",
    "type",
    "status",
    "startedAt",
    "completedAt",
    "progress",
    "serverTime",
  ],
  properties: {
    id: { type: "string", format: "uuid" },
    examId: { type: "string", format: "uuid" },
    type: { type: "string" },
    status: {
      type: "string",
      enum: ["CREATED", "IN_PROGRESS", "COMPLETED", "ABANDONED", "EXPIRED"],
    },
    startedAt: { ...dateTime, nullable: true },
    completedAt: { ...dateTime, nullable: true },
    progress: {
      type: "object",
      required: ["answered", "total"],
      properties: { answered: integer, total: integer },
    },
    deadline: {
      ...dateTime,
      description: "Timed sessions only, once started: when the clock runs out.",
    },
    serverTime: {
      ...dateTime,
      description: "The server's now, UTC. Count down to `deadline` from this clock.",
    },
  },
} satisfies Schema;

export const preliminaryResultSchema = {
  type: "object",
  required: ["kind", "score", "level", "levels", "strengths", "weaknesses", "nextStep"],
  properties: {
    kind: { type: "string", enum: ["PRELIMINARY"] },
    score: {
      type: "object",
      required: ["correct", "total", "percentage"],
      properties: { correct: integer, total: integer, percentage: integer },
    },
    level: codeAndLabel,
    levels: {
      type: "array",
      description: "The five diagnostic levels, lowest first. No percentage boundaries.",
      items: codeAndLabel,
    },
    strengths: ratedSkills,
    weaknesses: ratedSkills,
    nextStep: {
      type: "object",
      nullable: true,
      required: ["type", "message"],
      properties: { type: { type: "string" }, message: { type: "string" } },
    },
  },
} satisfies Schema;
