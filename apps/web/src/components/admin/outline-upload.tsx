"use client";

import { useState } from "react";
import { FilePicker } from "@/components/file-picker";
import { ErrorNotice } from "@/components/status";
import { addTaxonomyOutline, type TaxonomyOutlineInput } from "@/lib/admin-api";
import { readOutlineFile } from "@/lib/outline-file";
import { useTreeMutation } from "./tree-mutation";

/** Adds a whole prepared taxonomy (domains with their skills) from a JSON file. */
export function OutlineUpload({
  versionId,
  onDone,
  onStale,
}: {
  versionId: string;
  onDone: () => void;
  onStale: () => void;
}) {
  const [chosen, setChosen] = useState<TaxonomyOutlineInput | "INVALID" | null>(null);
  const add = useTreeMutation(
    (outline: TaxonomyOutlineInput) => addTaxonomyOutline(versionId, outline),
    { onDone, onStale },
  );
  const outline = chosen === "INVALID" ? null : chosen;

  return (
    <section className="card stack" aria-labelledby="outline-heading">
      <h2 id="outline-heading">إضافة شجرة جاهزة من ملف</h2>
      <p className="small muted">
        ملف JSON فيه المجالات ومهاراتها. تُضاف كلها معًا أو لا يُضاف شيء، ثم تعدّلها هنا قبل النشر.
      </p>
      <FilePicker
        id="outline-file"
        accept=".json,application/json"
        onChange={async (event) => {
          add.reset();
          const file = event.target.files?.[0];
          setChosen(file ? (readOutlineFile(await file.text()) ?? "INVALID") : null);
        }}
      />
      {chosen === "INVALID" ? (
        <p className="field__error" role="alert">
          هذا الملف ليس شجرة تصنيف: يلزم أن يحوي مجالات، وفي كل مجال مهارات.
        </p>
      ) : null}
      {outline ? (
        <ul className="problem-list">
          {outline.domains.map((domain) => (
            <li key={domain.code}>
              {`${domain.name}: ${domain.skills.map((skill) => skill.name).join("، ")}`}
            </li>
          ))}
        </ul>
      ) : null}
      {add.isError ? <ErrorNotice error={add.error} /> : null}
      <button
        type="button"
        className="btn"
        disabled={!outline || add.isPending}
        onClick={() => outline && add.mutate(outline)}
      >
        {add.isPending ? "جارٍ الإضافة…" : "إضافة الشجرة"}
      </button>
    </section>
  );
}
