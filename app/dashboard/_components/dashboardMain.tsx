"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

interface DashboardMainProps {
  children: ReactNode;
  header: ReactNode;
  footer: ReactNode;
  toaster: ReactNode;
}

export default function DashboardMain({
  children,
  header,
  footer,
  toaster,
}: DashboardMainProps) {
  const pathname = usePathname();
  const isReaderRoute =
    /^\/dashboard\/documents\/[^/]+\/read(?:\/askAi)?$/.test(pathname);

  return (
    <main
      className={
        isReaderRoute
          ? "flex h-dvh min-h-0 flex-1 flex-col overflow-hidden"
          : "flex min-h-svh flex-1 min-w-0 flex-col"
      }
    >
      {header}
      <div
        className={
          isReaderRoute
            ? "min-h-0 flex-1 overflow-hidden"
            : "flex min-w-0 flex-1 flex-col p-4"
        }
      >
        {children}
      </div>
      {toaster}
      {!isReaderRoute && footer}
    </main>
  );
}
