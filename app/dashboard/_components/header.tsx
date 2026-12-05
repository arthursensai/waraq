"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { resolvePageTitle } from "@/lib/constants/titles";
import { SidebarTrigger, useSidebar } from "../../../components/ui/sidebar";

const SafeSidebarTrigger = () => {
  try {
    useSidebar();
    return <SidebarTrigger />;
  } catch (error) {
    console.error(error);
    return null;
  }
};

export function usePageTitle() {
  const pathname = usePathname();
  return resolvePageTitle(pathname);
}

const HeaderContent = () => {
  const title = usePageTitle();

  return (
    <header className="w-full flex items-center gap-4 border-b border-b-foreground/10 h-16">
      <div className="p-2">
        <SafeSidebarTrigger />
      </div>
      <h1
        className={`font-bold text-lg ${
          title === "Waraq" ? "text-2xl text-primary" : ""
        }`}
      >
        {title}
      </h1>
    </header>
  );
};

const Header = () => {
  return (
    <Suspense
      fallback={
        <header className="w-full flex items-center gap-4 border-b border-b-foreground/10 h-16">
          <div className="p-2" />
        </header>
      }
    >
      <HeaderContent />
    </Suspense>
  );
};

export default Header;
