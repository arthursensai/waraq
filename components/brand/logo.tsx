import { cn } from "@/lib/utils";

/**
 * Waraq brand marks.
 *
 * The symbol geometry below is the approved Waraq Glyph, copied verbatim from
 * public/brand/waraq-symbol.svg. Do not edit, redraw or recolor it.
 *
 * Colors are the approved brand values: brown #644A40 on light backgrounds,
 * cream #FFDFB5 on dark backgrounds (the `dark:` variant follows next-themes'
 * `.dark` class, same as the rest of the app).
 *
 * WORDMARK STATUS: the wordmark is live <text> set in Playfair Display Bold
 * (loaded globally in app/globals.css). It is provisional until the outlined
 * version is generated with the brand kit's `build_wordmark.py --font
 * PlayfairDisplay-Bold.ttf`; when that is done, replace the two <text>
 * elements below with the generated <path> data. Nothing else needs to change.
 */

const SYMBOL_PATH =
  "M0 46.6C11.5 49.6 20 52.6 28 60.6C51.5 83.6 84.5 158.1 103 191.6C112 208.6 128 230.6 148 230.6C163 230.6 186 190.6 207 157.6C221 180.6 243 230.6 273 230.6C307 230.6 344 172.6 359 142.6C363.5 133.6 372 109.6 367.5 101.6C365 97.6 363.3 95.6 359 95.6L309 95.6C297 95.3 290 93.2 286.3 89.1C285.5 95.6 291.5 102.6 301 104.1C319 106.1 336 106.1 340 120.6C344 131.6 339 149.6 333 162.6C328 177.6 321 191.6 309 191.6C299 191.6 285 169.6 277 155.6C268 139.6 256 118.6 246 102.6C234 80.6 208.5 51.1 165 46.6L118 46.6C129 49.9 137 52.6 145 58.6C166 74.6 187 120.1 200 144.6C203.8 151.6 185 182.6 174 179.6C163.6 176.9 158.8 167.6 154 159.6C143 139.6 132 118.1 121 98.6C101 61.6 80 46.6 55 46.6L0 46.6ZM286.5 0L286.5 70.6C286.5 82.6 291 88.1 302 89.6L347 89.6C360 89.8 367 91.1 371.5 96.6C371.5 92.6 369.5 88.6 366 84.1L286.5 0Z";

const SYMBOL_W = 372;
const SYMBOL_H = 231;

// Lockup geometry (units of the 150-unit wordmark em). Mirrors build_wordmark.py.
const F = 150;
const CAP = 0.708 * F;
const DESC = 0.24 * F;
const LOCKUP_H = (CAP + DESC) / 0.84;
const SCALE = LOCKUP_H / SYMBOL_H;
const SYMBOL_LOCKUP_W = SYMBOL_W * SCALE;
const BASELINE = 0.16 * LOCKUP_H + CAP;
const DIVIDER_X = SYMBOL_LOCKUP_W + 0.3 * LOCKUP_H;
const TEXT_X = DIVIDER_X + 0.22 * LOCKUP_H;
const TEXT_W = 2.85 * F; // estimated advance of "Waraq" in Playfair Display Bold
const LOCKUP_W = TEXT_X + TEXT_W + 0.02 * LOCKUP_H;

const WORDMARK_FONT = "'Playfair Display', Georgia, serif";
const BRAND_COLOR = "text-[#644A40] dark:text-[#FFDFB5]";

type MarkProps = {
  className?: string;
  /** Hide from assistive tech when a visible text label already names the brand. */
  decorative?: boolean;
  /** Accessible name; defaults to "Waraq". */
  title?: string;
};

const a11y = ({ decorative, title = "Waraq" }: MarkProps) =>
  decorative
    ? ({ "aria-hidden": true } as const)
    : ({ role: "img", "aria-label": title } as const);

/** The Waraq Glyph on its own. Size it with a height (e.g. `h-5 w-auto`). */
export const WaraqSymbol = (props: MarkProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox={`0 0 ${SYMBOL_W} ${SYMBOL_H}`}
    focusable="false"
    className={cn("block shrink-0", BRAND_COLOR, props.className)}
    {...a11y(props)}
  >
    <path fill="currentColor" d={SYMBOL_PATH} />
  </svg>
);

/** "Waraq" wordmark only. Size it with a height (e.g. `h-5 w-auto`). */
export const WaraqWordmark = (props: MarkProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox={`0 0 ${TEXT_W} ${CAP + DESC}`}
    focusable="false"
    overflow="visible"
    className={cn("block shrink-0", BRAND_COLOR, props.className)}
    {...a11y(props)}
  >
    <text
      x={0}
      y={CAP}
      fill="currentColor"
      fontFamily={WORDMARK_FONT}
      fontWeight={700}
      fontSize={F}
      letterSpacing={-0.01 * F}
    >
      Waraq
    </text>
  </svg>
);

/** Approved lockup: symbol, hairline divider, wordmark. Size it with a height. */
export const WaraqLogo = (props: MarkProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox={`0 0 ${LOCKUP_W} ${LOCKUP_H}`}
    focusable="false"
    overflow="visible"
    className={cn("block shrink-0", BRAND_COLOR, props.className)}
    {...a11y(props)}
  >
    <g transform={`scale(${SCALE})`}>
      <path fill="currentColor" d={SYMBOL_PATH} />
    </g>
    <line
      x1={DIVIDER_X}
      y1={0.04 * LOCKUP_H}
      x2={DIVIDER_X}
      y2={0.96 * LOCKUP_H}
      stroke="currentColor"
      strokeWidth={0.009 * LOCKUP_H}
      strokeLinecap="round"
    />
    <text
      x={TEXT_X}
      y={BASELINE}
      fill="currentColor"
      fontFamily={WORDMARK_FONT}
      fontWeight={700}
      fontSize={F}
      letterSpacing={-0.01 * F}
    >
      Waraq
    </text>
  </svg>
);
