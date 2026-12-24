import type { Metadata } from "next";
import type { ReactNode } from "react";
import { nestedTitle } from "@/lib/site";

export const metadata: Metadata = {
  title: nestedTitle("الاختبارات"),
};

export default function ExamsLayout({ children }: { children: ReactNode }) {
  return children;
}
