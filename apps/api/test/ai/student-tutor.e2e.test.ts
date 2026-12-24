import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { type AiCompletionRequest, FakeAiProvider } from "@qup/ai-gateway";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AI_PROVIDER } from "../../src/modules/ai/ai.contract.js";
import {
  deleteE2eUsers,
  E2E_DATABASE_URL,
  e2eEmail,
  e2eSql,
  purgeE2eCatalog,
} from "../support/e2e-database.js";
import { type LiveExam, liveExam } from "../support/live-exam.js";
import { TERMS_VERSION } from "../support/terms.js";
import { buildTestApp, testConfig } from "../support/test-app.js";

/** AI_INTEGRATION.md "Student Explanation": a student's own wrong answer, explained. */

const COOKIE = "qup_session";
const PASSWORD = "tutor passphrase";
const CORRECT = "B";
const WRONG = "A";

interface Student {
  token: string;
  id: string;
}

let app: NestFastifyApplication;

const config = (overrides: Record<string, string> = {}) =>
  testConfig({
    DATABASE_URL: E2E_DATABASE_URL,
    AUTH_RATE_LIMIT_PER_MINUTE: "10000",
    AI_STUDENT_EXPLANATIONS: "true",
    ...overrides,
  });

async function register(target: NestFastifyApplication, label: string): Promise<Student> {
  const response = await target.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: e2eEmail(label), password: PASSWORD, acceptedTermsVersion: TERMS_VERSION },
  });
  return {
    token: response.cookies.find((c) => c.name === COOKIE)?.value ?? "",
    id: response.json<{ user: { id: string } }>().user.id,
  };
}

function call(
  target: NestFastifyApplication,
  token: string | null,
  method: "GET" | "POST",
  url: string,
  payload?: object,
) {
  return target.inject({
    method,
    url: `/api/v1${url}`,
    ...(token === null ? {} : { cookies: { [COOKIE]: token } }),
    headers: url.includes("/items/") ? { "idempotency-key": randomUUID() } : {},
    ...(payload ? { payload: payload as Record<string, unknown> } : {}),
  });
}

const errorCode = (r: { json: () => unknown }) =>
  (r.json() as { error: { code: string } }).error.code;

/** A student with access who answered one training question wrong and one right. */
async function studentWithMistake(exam: LiveExam, label: string) {
  const student = await register(app, label);
  await e2eSql`
    INSERT INTO entitlements (student_id, exam_id, source, starts_at)
    VALUES (${student.id}, ${exam.examId}, 'ADMIN', now() - interval '1 day')`;
  await e2eSql`
    INSERT INTO student_mastery_states (student_id, exam_id, skill_id, alpha, beta, mastery_score,
      confidence_score, coverage_score, evidence_count, distinct_question_count, state,
      algorithm_version, config_version)
    VALUES (${student.id}, ${exam.examId}, ${exam.skillIds[0] ?? ""}, 3, 7, 0.3, 0.8, 1, 13, 3,
      'GAP', 'mastery-v1.0', 'mastery-config-v1.0')`;
  const sessionId = (
    await call(app, student.token, "POST", `/exams/${exam.examId}/assessments/training`)
  ).json<{ id: string }>().id;
  await call(app, student.token, "POST", `/assessments/${sessionId}/start`);
  const answerNext = async (optionKey: string) => {
    const current = (
      await call(app, student.token, "GET", `/assessments/${sessionId}/current-item`)
    ).json<{ item: { id: string } }>();
    await call(
      app,
      student.token,
      "POST",
      `/assessments/${sessionId}/items/${current.item.id}/answer`,
      {
        answer: { optionKey },
      },
    );
    return current.item.id;
  };
  await answerNext(WRONG);
  const rightItem = await answerNext(CORRECT);
  const [wrong] = await e2eSql<{ question_version_id: string }[]>`
    SELECT i.question_version_id FROM assessment_items i
    WHERE i.session_id = ${sessionId} AND i.ordinal = 1`;
  const [right] = await e2eSql<{ question_version_id: string }[]>`
    SELECT question_version_id FROM assessment_items WHERE id = ${rightItem}`;
  return {
    student,
    wrongQuestion: wrong?.question_version_id ?? "",
    rightQuestion: right?.question_version_id ?? "",
  };
}

/** Starts a planned session (mock exam, diagnostic) and answers its first question wrong. */
async function wrongAnswerIn(student: Student, exam: LiveExam, kind: string) {
  const created = await call(
    app,
    student.token,
    "POST",
    `/exams/${exam.examId}/assessments/${kind}`,
  );
  expect(created.statusCode, created.payload).toBe(201);
  const sessionId = created.json<{ id: string }>().id;
  await call(app, student.token, "POST", `/assessments/${sessionId}/start`);
  const current = (
    await call(app, student.token, "GET", `/assessments/${sessionId}/current-item`)
  ).json<{ item: { id: string; question: { questionVersionId: string } } }>();
  const answered = await call(
    app,
    student.token,
    "POST",
    `/assessments/${sessionId}/items/${current.item.id}/answer`,
    { answer: { optionKey: WRONG } },
  );
  expect(answered.statusCode, answered.payload).toBe(200);
  return { sessionId, questionVersionId: current.item.question.questionVersionId };
}

beforeAll(async () => {
  await purgeE2eCatalog();
  await deleteE2eUsers();
  ({ app } = await buildTestApp({ config: config() }));
});

afterAll(async () => {
  await app.close();
  await purgeE2eCatalog();
  await deleteE2eUsers();
  await e2eSql.end();
});

describe("personalised explanations of a student's mistakes", () => {
  let other: NestFastifyApplication | null = null;
  afterEach(async () => {
    await other?.close();
    other = null;
  });

  it("explains the student's own wrong answer once, then serves it again", async () => {
    const exam = await liveExam(10);
    const { student, wrongQuestion } = await studentWithMistake(exam, "tutor-own");
    const url = `/exams/${exam.examId}/mistakes/${wrongQuestion}/ai-explanation`;

    expect(
      (await call(app, student.token, "GET", `/me/ai-features?examId=${exam.examId}`)).json(),
    ).toEqual({
      mistakeExplanations: true,
      studyChat: true,
      subscribed: true,
      freeChatMessagesLeft: null,
    });
    const first = await call(app, student.token, "POST", url);
    expect(first.statusCode, first.payload).toBe(200);
    expect(first.json()).toMatchObject({
      explanation: { errorType: "UNKNOWN", cached: false },
    });
    const again = await call(app, student.token, "POST", url);
    expect(again.json()).toMatchObject({ explanation: { cached: true } });

    const runs = await e2eSql<{ task: string; requested_by: string }[]>`
      SELECT task, requested_by FROM ai_runs
      WHERE subject_type = 'student_mistake' AND subject_id = ${wrongQuestion}`;
    expect(runs).toEqual([{ task: "explain_mistake", requested_by: student.id }]);
  });

  it("refuses questions the student did not get wrong, and other students", async () => {
    const exam = await liveExam(10);
    const { student, wrongQuestion, rightQuestion } = await studentWithMistake(exam, "tutor-guard");
    const outsider = await register(app, "tutor-outsider");

    const right = await call(
      app,
      student.token,
      "POST",
      `/exams/${exam.examId}/mistakes/${rightQuestion}/ai-explanation`,
    );
    expect(right.statusCode).toBe(404);
    expect(errorCode(right)).toBe("MISTAKE_NOT_FOUND");

    const url = `/exams/${exam.examId}/mistakes/${wrongQuestion}/ai-explanation`;
    const foreign = await call(app, outsider.token, "POST", url);
    expect(foreign.statusCode).toBe(403);
    expect(errorCode(foreign)).toBe("AI_REQUIRES_SUBSCRIPTION");
    expect((await call(app, null, "POST", url)).statusCode).toBe(401);
  });

  it("explains a wrong mock exam answer once the exam is over, never while it runs", async () => {
    const exam = await liveExam(3);
    const student = await register(app, "tutor-mock");
    await e2eSql`
      INSERT INTO entitlements (student_id, exam_id, source, starts_at)
      VALUES (${student.id}, ${exam.examId}, 'ADMIN', now() - interval '1 day')`;
    const { sessionId, questionVersionId } = await wrongAnswerIn(student, exam, "mock-exam");
    const url = `/exams/${exam.examId}/mistakes/${questionVersionId}/ai-explanation`;

    // A running mock exam reveals nothing, so its mistakes are not explained yet.
    const running = await call(app, student.token, "POST", url);
    expect(running.statusCode).toBe(404);
    expect(errorCode(running)).toBe("MISTAKE_NOT_FOUND");

    await call(app, student.token, "POST", `/assessments/${sessionId}/complete`);
    const finished = await call(app, student.token, "POST", url);
    expect(finished.statusCode, finished.payload).toBe(200);
    expect(finished.json()).toMatchObject({ explanation: { cached: false } });
    // The mistakes review stays a review of training answers.
    expect(
      (await call(app, student.token, "GET", `/exams/${exam.examId}/mistakes`)).json(),
    ).toEqual({ items: [] });
  });

  it("never explains a diagnostic answer, whose key the student has not seen", async () => {
    const exam = await liveExam(1);
    const student = await register(app, "tutor-diagnostic");
    await e2eSql`
      INSERT INTO entitlements (student_id, exam_id, source, starts_at)
      VALUES (${student.id}, ${exam.examId}, 'ADMIN', now() - interval '1 day')`;
    const { questionVersionId } = await wrongAnswerIn(student, exam, "mini-diagnostic");
    const refused = await call(
      app,
      student.token,
      "POST",
      `/exams/${exam.examId}/mistakes/${questionVersionId}/ai-explanation`,
    );
    expect(refused.statusCode).toBe(404);
    expect(errorCode(refused)).toBe("MISTAKE_NOT_FOUND");
  });

  it("shows the model the reading passage the question is about", async () => {
    const prompts: AiCompletionRequest[] = [];
    const fake = new FakeAiProvider();
    const recording = {
      name: "fake",
      complete: (request: AiCompletionRequest, signal: AbortSignal) => {
        prompts.push(request);
        return fake.complete(request, signal);
      },
    };
    ({ app: other } = await buildTestApp({
      config: config(),
      overrides: [{ provide: AI_PROVIDER, useValue: recording }],
    }));
    const exam = await liveExam(10);
    const { student, wrongQuestion } = await studentWithMistake(exam, "tutor-passage");
    const content = { blocks: [{ type: "text", text: "تنمو النخلة في الواحات." }] };
    await e2eSql.begin(async (tx) => {
      // Published versions are frozen by trigger; this fixture is attached after publishing.
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`
        WITH passage AS (
          INSERT INTO question_passages (title, content, created_by)
          VALUES ('النخلة', ${tx.json(content)}, ${student.id}) RETURNING id)
        UPDATE question_versions SET passage_id = (SELECT id FROM passage)
        WHERE id = ${wrongQuestion}`;
    });

    const explained = await call(
      other,
      student.token,
      "POST",
      `/exams/${exam.examId}/mistakes/${wrongQuestion}/ai-explanation`,
    );
    expect(explained.statusCode, explained.payload).toBe(200);
    expect(prompts.at(-1)?.prompt).toContain("<passage>تنمو النخلة في الواحات.</passage>");
  });

  it("is for subscribers: an ended subscription ends the explanations", async () => {
    const exam = await liveExam(10);
    const { student, wrongQuestion } = await studentWithMistake(exam, "tutor-lapsed");
    await e2eSql`DELETE FROM entitlements WHERE student_id = ${student.id}`;
    const lapsed = await call(
      app,
      student.token,
      "POST",
      `/exams/${exam.examId}/mistakes/${wrongQuestion}/ai-explanation`,
    );
    expect(lapsed.statusCode).toBe(403);
    expect(errorCode(lapsed)).toBe("AI_REQUIRES_SUBSCRIPTION");
    expect(
      (await call(app, student.token, "GET", `/me/ai-features?examId=${exam.examId}`)).json(),
    ).toMatchObject({ subscribed: false });
  });

  it("stays off until the product owner turns it on", async () => {
    ({ app: other } = await buildTestApp({ config: config({ AI_STUDENT_EXPLANATIONS: "false" }) }));
    const exam = await liveExam(3);
    const student = await register(other, "tutor-off");
    expect((await call(other, student.token, "GET", "/me/ai-features")).json()).toEqual({
      mistakeExplanations: false,
      studyChat: true,
      subscribed: null,
      freeChatMessagesLeft: null,
    });
    const refused = await call(
      other,
      student.token,
      "POST",
      `/exams/${exam.examId}/mistakes/${randomUUID()}/ai-explanation`,
    );
    expect(refused.statusCode).toBe(503);
    expect(errorCode(refused)).toBe("AI_STUDENT_EXPLANATIONS_OFF");
  });
});
