import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "الباقات" };

export default function SubscriptionsLayout({ children }: { children: ReactNode }) {
  return children;
}
