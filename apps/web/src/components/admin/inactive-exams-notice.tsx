"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { listAuthoringTaxonomies } from "@/lib/question-api";

/**
 * A published question reaches students only once its exam is active. Names the
 * exams that are ready but still hidden, for the taxonomy in view or for all.
 */
export function InactiveExamsNotice({
  userId,
  taxonomyVersionId,
}: {
  userId: string;
  taxonomyVersionId?: string;
}) {
  const taxonomies = useQuery({
    queryKey: ["authoring-taxonomies", userId],
    queryFn: listAuthoringTaxonomies,
  });
  const inactive = (taxonomies.data?.items ?? []).filter(
    ({ exam, versions }) =>
      exam.status === "DRAFT" &&
      versions.some(
        (version) =>
          version.status === "PUBLISHED" &&
          (!taxonomyVersionId || version.id === taxonomyVersionId),
      ),
  );
  if (inactive.length === 0) return null;

  return (
    <div className="notice stack">
      <p>
        لن يرى الطلاب الأسئلة المنشورة قبل تفعيل اختبارها. افتح صفحة الاختبار واضغط «تفعيل
        الاختبار»:
      </p>
      <div className="row">
        {inactive.map(({ exam }) => (
          <Link
            key={exam.id}
            href={`/admin/exams/${exam.id}`}
            className="btn btn--small btn--ghost"
          >
            {`فتح ${exam.nameAr}`}
          </Link>
        ))}
      </div>
    </div>
  );
}
