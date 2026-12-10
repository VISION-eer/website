/**
 * Base-aware URLs for the GitHub Pages project site.
 *
 * Astro's `base` (`/website` in astro.config.mjs) makes `import.meta.env.BASE_URL`
 * `/website/`. Internal paths in content stay root-relative (`/about`, `/data/...`);
 * prefix them with `withBase()` at render time so they resolve under the project
 * subpath in production and at the root in local dev if `base` is ever removed.
 */
const rawBase = import.meta.env.BASE_URL ?? '/';

export const baseUrl = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

/** Prefix a root-relative internal path with the deployed base. Leaves anchors, relative and absolute URLs untouched. */
export function withBase(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  return `${baseUrl}${path.slice(1)}`;
}
