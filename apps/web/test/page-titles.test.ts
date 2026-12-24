import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { PUBLIC_PAGES } from "../src/lib/site";

const APP = path.resolve(import.meta.dirname, "../src/app");

const pages = readdirSync(APP, { recursive: true, encoding: "utf8" })
  .filter((file) => path.basename(file) === "page.tsx")
  .map((file) => path.dirname(file).replaceAll("\\", "/"))
  .filter((folder) => folder !== ".");

/** The page's own file and the layouts around it, nearest first; not the root layout. */
function metadataSources(folder: string): string[] {
  const files = [path.join(APP, folder, "page.tsx")];
  for (let at = folder; at !== "."; at = path.dirname(at)) {
    files.push(path.join(APP, at, "layout.tsx"));
  }
  return files.filter((file) => existsSync(file)).map((file) => readFileSync(file, "utf8"));
}

/**
 * Most pages are client components, which cannot name themselves: a layout
 * beside them does. Without one, every tab and history entry reads the same.
 */
describe("page titles", () => {
  it.each(pages)("%s has a title of its own", (folder) => {
    expect(metadataSources(folder).some((source) => /^\s*title:|\{ title:/m.test(source))).toBe(
      true,
    );
  });

  it("leaves the site name to the template", () => {
    const repeated = pages.filter((folder) =>
      metadataSources(folder).some((source) => /title: "[^"]*QUP/.test(source)),
    );
    expect(repeated).toEqual([]);
  });

  it.each(PUBLIC_PAGES.filter((page) => page.path !== "/").map((page) => page.path))(
    "%s names its one address for search engines",
    (address) => {
      const sources = metadataSources(address.slice(1));
      expect(sources.some((source) => source.includes(`canonical: "${address}"`))).toBe(true);
    },
  );
});
