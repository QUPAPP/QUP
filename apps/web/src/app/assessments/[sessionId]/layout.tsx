import type { Metadata } from "next";
import type { ReactNode } from "react";
import { nestedTitle } from "@/lib/site";

export const metadata: Metadata = {
  title: nestedTitle("جلسة الأسئلة"),
};

export default function AssessmentLayout({ children }: { children: ReactNode }) {
  return children;
}
