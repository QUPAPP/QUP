import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "التشخيص الكامل" };

export default function FullDiagnosticLayout({ children }: { children: ReactNode }) {
  return children;
}
