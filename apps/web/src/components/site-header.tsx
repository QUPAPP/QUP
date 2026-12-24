"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { listPlanCatalog } from "@/lib/api";
import { isAdminPath, isWorkspacePath } from "@/lib/navigation";
import { hasAdminAccess, homePath } from "@/lib/permissions";
import { useMe } from "@/lib/session";
import { Brand } from "./brand";
import { Icon } from "./icon";

const sections = [
  { href: "/#why-qup", title: "لماذا QUP؟" },
  { href: "/#how-it-works", title: "كيف يعمل" },
  { href: "/#try", title: "جرّب سؤالًا" },
  { href: "/#questions", title: "أسئلة شائعة" },
  { href: "/tools/weighted-score", title: "حاسبة الموزونة" },
];

/** Shown only while something is on sale: the section it leads to is absent otherwise. */
const PRICING_SECTION = { href: "/#pricing", title: "الباقات" };

export function SiteHeader() {
  const { data: me } = useMe();
  const path = usePathname();
  // Sign-in pages carry the logo in their own photo panel.
  const hidden =
    isWorkspacePath(path) || isAdminPath(path) || path === "/login" || path === "/register";
  const plans = useQuery({
    queryKey: ["public-plan-catalog"],
    queryFn: listPlanCatalog,
    enabled: !hidden,
  });
  if (hidden) return null;
  const links = plans.data?.items.length ? [...sections, PRICING_SECTION] : sections;
  // On the home page the header floats over the hero photograph.
  const overlay = path === "/";
  return (
    <header className={`site-header ${overlay ? "site-header--overlay" : ""}`}>
      <div className="site-header__inner">
        <Brand tone={overlay ? "light" : "dark"} />
        <nav className="public-nav" aria-label="أقسام الصفحة">
          {links.map((section) => (
            <a key={section.href} href={section.href}>
              {section.title}
            </a>
          ))}
        </nav>
        <div className="site-header__actions">
          {me ? (
            <Link href={homePath(me)} className="btn btn--small">
              {hasAdminAccess(me) ? "لوحة الإدارة" : "مساحتي"} <Icon name="arrow" />
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="header-login"
                aria-current={path === "/login" ? "page" : undefined}
              >
                دخول
              </Link>
              <Link href="/register" className="btn btn--small">
                ابدأ مجانًا <Icon name="arrow" />
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
