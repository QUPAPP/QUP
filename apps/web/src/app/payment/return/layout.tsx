import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "حالة الدفع" };

export default function PaymentReturnLayout({ children }: { children: ReactNode }) {
  return children;
}
