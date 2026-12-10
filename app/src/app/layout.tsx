import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  applicationName: "TeXForge",
  description:
    "Local-first, browser-based LaTeX workbench with Git, bibliography, Zotero, SyncTeX, and review workflows.",
  title: {
    default: "TeXForge — Local-First LaTeX Workbench",
    template: "%s | TeXForge",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
