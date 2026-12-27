import "@fontsource-variable/anek-devanagari/standard.css";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Muster",
  description: "An AI agent may only do what a person signed for.",
};

export const viewport: Viewport = { themeColor: "#14213d" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
