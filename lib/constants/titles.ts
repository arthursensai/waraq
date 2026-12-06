export const staticTitles: Record<string, string> = {
  "/": "Waraq",
  "/dashboard": "Your Dashboard",

  "/dashboard/documents": "Documents",
  "/dashboard/documents/new": "Create a Document",

  "/dashboard/authors": "Authors",
  "/dashboard/authors/new": "Add an Author",

  "/dashboard/notes": "Notes",
  "/dashboard/notes/new": "Write a Note",
  "/dashboard/profile": "Your Profile",
};

const dynamicTitleRoutes: Array<{ pattern: RegExp; title: string }> = [
  {
    pattern: /^\/dashboard\/documents\/[^/]+\/read\/askAi$/,
    title: "Ask AI",
  },
  {
    pattern: /^\/dashboard\/documents\/[^/]+\/read$/,
    title: "Read Document",
  },
  {
    pattern: /^\/dashboard\/documents\/[^/]+$/,
    title: "Document Details",
  },
  {
    pattern: /^\/dashboard\/authors\/[^/]+$/,
    title: "Author Details",
  },
  {
    pattern: /^\/dashboard\/notes\/[^/]+$/,
    title: "Note Details",
  },
];

export function resolvePageTitle(pathname: string): string {
  const path =
    pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;

  const staticTitle = staticTitles[path];
  if (staticTitle) return staticTitle;

  const dynamicRoute = dynamicTitleRoutes.find(({ pattern }) =>
    pattern.test(path),
  );

  return dynamicRoute?.title ?? "Dashboard";
}

export function formatPageMetadataTitle(title: string): string {
  return `${title} | Waraq`;
}
