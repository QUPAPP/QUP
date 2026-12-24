import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "إنشاء حساب",
  description: "أنشئ حسابك في QUP وابدأ بتشخيص مصغّر مجاني يوضح لك أين تركّز.",
  alternates: { canonical: "/register" },
};

export default function RegisterLayout({ children }: { children: ReactNode }) {
  return children;
}
