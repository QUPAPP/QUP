"use client";

import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { getTaxonomyOutline, listAuthoringTaxonomies } from "@/lib/question-api";

export interface TaxonomyFilterValue {
  taxonomyVersionId: string;
  skillId: string;
}

/** Narrows a question list to one taxonomy version, then to one of its skills. "" is "all". */
export function TaxonomyFilter({
  userId,
  value,
  onChange,
}: {
  userId: string;
  value: TaxonomyFilterValue;
  onChange: (value: TaxonomyFilterValue) => void;
}) {
  const id = useId();
  const { taxonomyVersionId, skillId } = value;
  const taxonomies = useQuery({
    queryKey: ["authoring-taxonomies", userId],
    queryFn: listAuthoringTaxonomies,
  });
  const outline = useQuery({
    queryKey: ["taxonomy-outline", userId, taxonomyVersionId],
    queryFn: () => getTaxonomyOutline(taxonomyVersionId),
    enabled: taxonomyVersionId !== "",
  });

  return (
    <>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-taxonomy`}>
          نسخة التصنيف
        </label>
        <select
          id={`${id}-taxonomy`}
          className="field__input"
          value={taxonomyVersionId}
          onChange={(event) => onChange({ taxonomyVersionId: event.target.value, skillId: "" })}
        >
          <option value="">كل التصنيفات</option>
          {taxonomies.data?.items.map((item) => (
            <optgroup key={item.exam.id} label={item.exam.nameAr}>
              {item.versions.map((version) => (
                <option key={version.id} value={version.id}>
                  {`${item.exam.nameAr} — ${version.versionCode}`}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-skill`}>
          المهارة
        </label>
        <select
          id={`${id}-skill`}
          className="field__input"
          value={skillId}
          disabled={!outline.data}
          onChange={(event) => onChange({ taxonomyVersionId, skillId: event.target.value })}
        >
          <option value="">{outline.data ? "كل المهارات" : "اختر نسخة التصنيف أولًا"}</option>
          {outline.data?.domains.map((domain) => (
            <optgroup key={domain.id} label={domain.name}>
              {domain.skills.map((skill) => (
                <option key={skill.id} value={skill.id}>
                  {skill.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    </>
  );
}
