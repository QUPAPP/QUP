/**
 * The few legal facts pages show outside the documents themselves. Kept apart
 * from lib/legal.ts so that the footer and the forms do not send every visitor
 * the full text of the terms.
 */

/** The version of the documents students agree to; it moves with any change to lib/legal.ts. */
export const LEGAL_UPDATED_AT = "2026-11-16";

/** A paid plan can be refunded in full within this window after activation. */
export const REFUND_WINDOW_HOURS = 48;

export const LEGAL_CONTACT = {
  email: "qupedu96@gmail.com",
  phone: "0566450544",
  phoneInternational: "+966566450544",
} as const;

export type LegalSlug = "terms" | "privacy" | "refund";

/** The order the documents appear in, wherever they are listed together. */
export const LEGAL_SLUGS: readonly LegalSlug[] = ["terms", "privacy", "refund"];

export const LEGAL_TITLES: Record<LegalSlug, string> = {
  terms: "الشروط والأحكام",
  privacy: "سياسة الخصوصية",
  refund: "سياسة الاسترجاع",
};
