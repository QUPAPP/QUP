import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "نتيجة التشخيص المصغّر" };

export default function DiagnosticResultLayout({ children }: { children: ReactNode }) {
  return children;
}
