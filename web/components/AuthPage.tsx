"use client";

import type { ReactNode } from "react";

import { FlatFlag, type FlagName } from "@/components/Flag";
import { Header } from "@/components/Header";
import type { Site } from "@/lib/api";

export function AuthPage({
  site,
  flag,
  caption,
  children,
}: {
  site: Site | null;
  flag: FlagName;
  caption: string;
  children: ReactNode;
}) {
  return (
    <div className="auth">
      <div className="auth-side">
        <Header site={site} />
        <main>{children}</main>
      </div>
      <figure>
        <FlatFlag name={flag} />
        <figcaption>{caption}</figcaption>
      </figure>
    </div>
  );
}
