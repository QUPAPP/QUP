/**
 * Errors as they may be written down — in a log line or on an outbox row.
 *
 * A failed query carries the values it was given: Drizzle puts them in the
 * error's message, stack and `params`, and PostgreSQL quotes them in `detail`
 * and in some messages. For a sign-up those are an email address and a
 * password hash (SECURITY.md "Never log"). So database errors are described by
 * what cannot hold a value: the SQL text with its placeholders, the error code
 * and the names of the table and constraint. Any other error is kept whole.
 *
 * Errors are recognised by shape, not class: they are wrapped by drivers and
 * may come from another copy of a library.
 */

/** Causes nested deeper than this are not followed; also ends an error that is its own cause. */
const MAX_DEPTH = 5;

const SQLSTATE = /^[0-9A-Z]{5}$/;
/** SQLSTATE class 22, "data exception": the message quotes the value PostgreSQL could not use. */
const DATA_EXCEPTION_CLASS = "22";
/** Of PostgreSQL's error fields, those that name things. `detail`, `where` and the rest quote rows. */
const NAMING_FIELDS = [
  "severity",
  "code",
  "schema_name",
  "table_name",
  "column_name",
  "constraint_name",
  "routine",
] as const;

/** Described by hand below, or already part of the description. */
const DESCRIBED_KEYS: ReadonlySet<string> = new Set([
  "type",
  "message",
  "stack",
  "cause",
  "errors",
]);

type ErrorLike = { message: string; stack?: unknown; cause?: unknown; errors?: unknown } & Record<
  string,
  unknown
>;

interface DatabaseFailure {
  kind: "QUERY" | "POSTGRES";
  message: string;
  facts: Record<string, unknown>;
}

/** The log serializer for errors: a plain object, causes nested under `cause`. */
export function loggableError(value: unknown): unknown {
  return describe(value, 0);
}

/** One line for a column or a terminal: the reason first, so a cut line still says why. */
export function errorSummary(value: unknown): string {
  return summarize(value, 0);
}

function describe(value: unknown, depth: number): unknown {
  const error = unwrapped(value);
  if (!isErrorLike(error)) return value;

  const failure = databaseFailure(error);
  const follow = depth < MAX_DEPTH;
  return {
    type: error.constructor?.name ?? "Error",
    message: failure?.message ?? error.message,
    stack: failure ? framesOf(error) : error.stack,
    ...(failure?.facts ?? ownFacts(error, depth)),
    ...(follow && Array.isArray(error.errors)
      ? { aggregateErrors: error.errors.map((nested) => describe(nested, depth + 1)) }
      : {}),
    ...(follow && error.cause !== undefined ? { cause: describe(error.cause, depth + 1) } : {}),
  };
}

function summarize(value: unknown, depth: number): string {
  const error = unwrapped(value);
  if (!isErrorLike(error)) return String(error);

  const failure = databaseFailure(error);
  const code = failure?.facts.code;
  const message = failure?.message ?? error.message;
  const own = code === undefined ? message : `${String(code)}: ${message}`;
  if (error.cause === undefined || depth >= MAX_DEPTH) return own;

  const cause = summarize(error.cause, depth + 1);
  // The SQL can be longer than the space for the line; why it failed cannot be found again.
  return failure?.kind === "QUERY" ? `${cause} — ${own}` : `${own}: ${cause}`;
}

/** pino-http serializes an error before handing it on, and keeps the original under `raw`. */
function unwrapped(value: unknown): unknown {
  if (value instanceof Error || typeof value !== "object" || value === null) return value;
  const { raw } = value as { raw?: unknown };
  return isErrorLike(raw) ? raw : value;
}

function isErrorLike(value: unknown): value is ErrorLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { message?: unknown }).message === "string"
  );
}

function databaseFailure(error: ErrorLike): DatabaseFailure | null {
  // drizzle-orm's DrizzleQueryError.
  if (typeof error.query === "string" && Array.isArray(error.params)) {
    return { kind: "QUERY", message: `Failed query: ${error.query}`, facts: {} };
  }
  // postgres.js's PostgresError: the server's error fields, assigned onto an Error.
  const { code, severity } = error;
  if (typeof code === "string" && SQLSTATE.test(code) && typeof severity === "string") {
    return {
      kind: "POSTGRES",
      message: code.startsWith(DATA_EXCEPTION_CLASS)
        ? "PostgreSQL could not use a value (its message quotes the value, so it is withheld)"
        : error.message,
      facts: Object.fromEntries(
        NAMING_FIELDS.filter((field) => error[field] !== undefined).map((f) => [f, error[f]]),
      ),
    };
  }
  return null;
}

/** Where the error was thrown. A stack opens with the message, which may span lines: cut it off. */
function framesOf(error: ErrorLike): string | undefined {
  if (typeof error.stack !== "string") return undefined;
  const start = error.stack.indexOf(error.message);
  return start < 0 ? undefined : error.stack.slice(start + error.message.length).trimStart();
}

/** What an ordinary error carries beside its message, such as a provider's status. */
function ownFacts(error: ErrorLike, depth: number): Record<string, unknown> {
  const facts: Record<string, unknown> = {};
  for (const key in error) {
    if (DESCRIBED_KEYS.has(key)) continue;
    const value = error[key];
    if (!isErrorLike(value)) facts[key] = value;
    else if (depth < MAX_DEPTH) facts[key] = describe(value, depth + 1);
  }
  return facts;
}
