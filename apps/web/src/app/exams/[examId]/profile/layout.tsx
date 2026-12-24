import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "ملف المهارات" };

export default function ProfileLayout({ children }: { children: ReactNode }) {
  return children;
}
