import { z } from "zod";

import type { TaxonomyOutlineInput } from "./admin-api";

// Only the shape needed to show what the file holds; every rule about codes,
// weights and limits is the API's, so other fields pass through untouched.
const node = z.looseObject({ code: z.string(), name: z.string() });
const outlineFile = z.object({
  domains: z.array(node.extend({ skills: z.array(node).min(1) })).min(1),
});

/** The prepared taxonomy in a JSON file, or null when the file is something else. */
export function readOutlineFile(text: string): TaxonomyOutlineInput | null {
  try {
    const parsed = outlineFile.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    // Not JSON at all: the caller tells the person the file is not a taxonomy.
    return null;
  }
}
