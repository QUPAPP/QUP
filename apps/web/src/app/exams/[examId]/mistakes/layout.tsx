import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "مراجعة أخطائي" };

export default function MistakesLayout({ children }: { children: ReactNode }) {
  return children;
}
