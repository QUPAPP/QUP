/**
 * The idempotency key each plan's checkout is sent with. While one request is
 * on its way a second click reuses its key, so it cannot open two payments.
 * Once it has failed, or come back without a payment page, the key is dropped:
 * the API answers a used key with the same dead checkout for good.
 */
export class CheckoutKeys {
  private readonly keys = new Map<string, string>();

  constructor(private readonly createKey: () => string = () => crypto.randomUUID()) {}

  keyFor(planId: string): string {
    const key = this.keys.get(planId) ?? this.createKey();
    this.keys.set(planId, key);
    return key;
  }

  forget(planId: string): void {
    this.keys.delete(planId);
  }
}
