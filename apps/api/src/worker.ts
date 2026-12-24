import "reflect-metadata";

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";

import { disabledFeatures, InvalidConfigError, loadConfig } from "./config/app-config.js";
import { loggableError } from "./infrastructure/logging/loggable-error.js";
import { OutboxRelay } from "./infrastructure/outbox/outbox-relay.js";
import { MaintenanceScheduler } from "./worker/maintenance-scheduler.js";
import { WorkerModule } from "./worker/worker.module.js";

// Local development convenience only, as in main.ts.
const localEnvFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(localEnvFile)) process.loadEnvFile(localEnvFile);

/**
 * Drains the outbox and runs the periodic jobs until SIGTERM / SIGINT, then
 * finishes the current batch and exits.
 */
async function run(): Promise<void> {
  const config = loadConfig(process.env);
  for (const warning of disabledFeatures(config)) console.warn(`[config] ${warning}`);
  const context = await NestFactory.createApplicationContext(WorkerModule.forRoot(config), {
    bufferLogs: true,
  });
  context.useLogger(context.get(Logger));
  context.enableShutdownHooks();

  const stop = new AbortController();
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => stop.abort());
  }
  await Promise.all([
    context.get(OutboxRelay).run(stop.signal),
    context.get(MaintenanceScheduler).run(stop.signal),
  ]);
  await context.close();
}

run().catch((error: unknown) => {
  console.error(error instanceof InvalidConfigError ? error.message : loggableError(error));
  process.exit(1);
});
