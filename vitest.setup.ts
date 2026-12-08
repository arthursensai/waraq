import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

// React Testing Library doesn't auto-cleanup outside of the
// jest/vitest globals integration, so do it explicitly.
afterEach(() => {
  cleanup();
});

// Server-side tests opt out of jsdom with `// @vitest-environment node`
// (real sockets, fetch and AbortSignal); the DOM polyfills below only apply
// when a DOM exists.
const isDom = typeof window !== "undefined";

// Radix UI primitives (Select, AlertDialog, Dropdown, etc.) rely on a few
// browser APIs jsdom doesn't implement. Polyfill the minimum needed so
// components using them don't throw during render/interaction in tests.

if (isDom && !window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

if (isDom && !("ResizeObserver" in window)) {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  // @ts-expect-error jsdom has no ResizeObserver implementation
  window.ResizeObserver = ResizeObserverStub;
}

if (isDom && !Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
}
if (isDom && !Element.prototype.releasePointerCapture) {
  Element.prototype.releasePointerCapture = () => {};
}
if (isDom && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}
