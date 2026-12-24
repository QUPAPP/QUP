import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "الاختبار المحاكي" };

export default function MockExamLayout({ children }: { children: ReactNode }) {
  return children;
}
