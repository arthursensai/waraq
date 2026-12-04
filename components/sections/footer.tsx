import { ThemeSwitcher } from "../buttons/theme-switcher";
import Link from "next/link";
import { Github } from "lucide-react";
import { WaraqWordmark } from "@/components/brand/logo";

const Footer = () => {
  return (
    <footer className="relative border-t border-border bg-muted/20">

      <div className="mx-auto max-w-6xl px-6 py-6">
        <div className="flex items-center justify-between">

          {/* Left: Credit */}
          <p className="text-xs text-muted-foreground flex gap-4 items-center justify-center">
            Built by{" "}
            <Link
              href="https://github.com/arthursensai"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-foreground hover:text-primary transition-colors duration-200"
            >
              <Github className="h-3 w-3" />
              Mohammed Ait Sidi Bah
            </Link>
          </p>

          {/* Center: Brand */}
          <span className="absolute left-1/2 -translate-x-1/2">
            <WaraqWordmark className="h-5 w-auto" />
          </span>

          {/* Right: Legal link + Theme switcher */}
          <div className="flex items-center gap-4">
            <Link
              href="/data-safety"
              className="text-xs text-muted-foreground hover:text-primary transition-colors duration-200"
            >
              Data Safety
            </Link>
            <ThemeSwitcher />
          </div>

        </div>
      </div>
    </footer>
  );
};

export default Footer;