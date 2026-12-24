import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "نتيجة الاختبار المحاكي" };

export default function MockResultLayout({ children }: { children: ReactNode }) {
  return children;
}
