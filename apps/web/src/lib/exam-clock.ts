/**
 * The mock exam's countdown runs on the server's clock (OPEN_QUESTIONS.md):
 * a device set five minutes wrong must not show five minutes more or less.
 */

/**
 * How far this device's clock is behind the server's, in milliseconds.
 * `receivedAt` is this device's time when the answer carrying `serverTime`
 * arrived. An older API sends no time; then the device's clock is all there is.
 */
export function serverClockOffset(serverTime: string | undefined, receivedAt: number): number {
  const server = serverTime === undefined ? Number.NaN : Date.parse(serverTime);
  return Number.isNaN(server) ? 0 : server - receivedAt;
}

/**
 * At zero the page asks the server to close the exam. One question may go
 * unanswered or arrive a moment early, so it asks again for a minute, then
 * leaves the hand-in button to the student.
 */
export const TIME_UP_RECHECK_MS = 5_000;
export const TIME_UP_CHECKS = 12;
