import "reflect-metadata";

import { existsSync } from "node:fs";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { NestFactory } from "@nestjs/core";

import { AppModule } from "../app.module.js";
import { InvalidConfigError, loadConfig } from "../config/app-config.js";
import { errorSummary } from "../infrastructure/logging/loggable-error.js";
import { AdminBootstrapService } from "../modules/auth/application/admin-bootstrap.service.js";
import { ExistingAccountUnverified } from "../modules/auth/domain/auth.errors.js";
import { adminCommand, parseAdminArgs } from "./admin-command.js";

/**
 * Creates (or promotes) an administrator.
 *
 *   pnpm admin:create --email admin@example.com
 *   pnpm admin:create --phone +966500000000
 *   pnpm admin:create --email admin@example.com --promote-existing
 *
 * An account that already exists is refused while its email is unverified
 * (a phone always is), because anyone could have registered it:
 * --promote-existing says you know whose account it is.
 *
 * The password is never taken as an argument — arguments end up in shell
 * history and process listings. It is read from QUP_ADMIN_PASSWORD, or typed
 * at a hidden prompt when running in a terminal.
 */

const localEnvFile = fileURLToPath(new URL("../../../../.env", import.meta.url));
if (existsSync(localEnvFile)) process.loadEnvFile(localEnvFile);

const PASSWORD_ENV = "QUP_ADMIN_PASSWORD";

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: stdin, output: stdout, terminal: true });
    // Suppress echo of typed characters; only the prompt itself is written.
    const writer = rl as unknown as { _writeToOutput: (text: string) => void };
    writer._writeToOutput = (text) => {
      if (text.includes(question)) stdout.write(text);
    };
    rl.question(question, (answer) => {
      rl.close();
      stdout.write("\n");
      resolve(answer);
    });
  });
}

async function readPassword(): Promise<string> {
  const fromEnv = process.env[PASSWORD_ENV];
  if (fromEnv) return fromEnv;
  if (!stdin.isTTY) {
    throw new Error(`No terminal to prompt in; set ${PASSWORD_ENV} instead.`);
  }
  const first = await promptHidden("Password: ");
  const second = await promptHidden("Repeat password: ");
  if (first !== second) throw new Error("Passwords do not match.");
  return first;
}

async function main(): Promise<void> {
  const args = parseAdminArgs(process.argv.slice(2));
  const command = adminCommand(args, await readPassword());

  const config = loadConfig({ ...process.env, LOG_LEVEL: process.env.LOG_LEVEL ?? "warn" });
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(config), {
    abortOnError: false,
    logger: false,
  });
  try {
    const result = await app.get(AdminBootstrapService).ensureAdmin(command);
    const messages = {
      created: "Administrator created.",
      promoted:
        "Existing account granted ADMIN and signed out everywhere. Its password was not changed.",
      "already-admin": "Account is already an administrator. Nothing changed.",
    } as const;
    console.log(`${messages[result.outcome]} (user id ${result.userId})`);
  } finally {
    await app.close();
  }
}

const UNVERIFIED_HINT = [
  "Anyone could have registered it, and would become an administrator. Either:",
  "  - verify its email first (sign in as its owner, or reset its password by email) and pass --email;",
  "  - or run this again with --promote-existing if you are sure whose account it is.",
].join("\n");

main().catch((error: unknown) => {
  // A failed insert's own message would print the password hash (loggable-error.ts).
  console.error(error instanceof InvalidConfigError ? error.message : errorSummary(error));
  if (error instanceof ExistingAccountUnverified) console.error(UNVERIFIED_HINT);
  process.exit(1);
});
