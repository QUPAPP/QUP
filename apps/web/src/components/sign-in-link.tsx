"use client";

import Link from "next/link";

import { loginPath } from "@/lib/return-path";
import { useCurrentAddress } from "@/lib/session";

/** Signing in again after a session ended, and back to this page. */
export function SignInLink() {
  return (
    <Link href={loginPath(useCurrentAddress())} className="btn btn--small">
      تسجيل الدخول
    </Link>
  );
}
