"use client";

import Link from "next/link";
import { track } from "@vercel/analytics";
import type { ComponentProps } from "react";

type Props = ComponentProps<typeof Link> & {
  /** Event name sent to Vercel Web Analytics (already used by the app). */
  event: string;
  eventData?: Record<string, string>;
};

/**
 * The only client-side piece of the blog's navigation: a Link that records a
 * custom event. No extra tracking script is introduced; @vercel/analytics is
 * already loaded in the root layout.
 */
export function TrackedLink({ event, eventData, onClick, ...props }: Props) {
  return (
    <Link
      {...props}
      onClick={(e) => {
        track(event, eventData);
        onClick?.(e);
      }}
    />
  );
}
