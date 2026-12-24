import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "التدريب التكيفي" };

export default function TrainingLayout({ children }: { children: ReactNode }) {
  return children;
}
