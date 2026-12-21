// A flow's fence (flows.json `allow`), as the page protocol's decodeCookies
// reads it from the fuzz_fence cookie: path patterns, a trailing * a prefix.

/** Whether `path` is inside `fence`. No fence (no cookie) or an empty one lets everything in. A query or hash on `path` is ignored. */
export const inFence = (fence: readonly string[] | null | undefined, path: string): boolean => {
  if (!fence?.length) return true;
  const pathname = path.replace(/[?#].*$/, '');
  return fence.some((p) => (p.endsWith('*') ? pathname.startsWith(p.slice(0, -1)) : pathname === p));
};

// Bombadil runs generators in its own engine (Boa), which has no URL: links
// are resolved by hand, against an http(s) page.
const ORIGIN = /^https?:\/\/[^/?#]*/i;

/** `path` with its `.` and `..` segments resolved. */
const removeDots = (path: string): string => {
  const out: string[] = [];
  const segments = path.split('/');
  segments.forEach((seg, i) => {
    const last = i === segments.length - 1;
    if (seg === '.' || seg === '..') {
      if (seg === '..' && out.length > 1) out.pop();
      if (last) out.push('');
    } else out.push(seg);
  });
  return out.join('/') || '/';
};

/**
 * Whether following a link to `href` from the page at `base` would leave the
 * fence: another origin, or a same-origin path outside it. With no fence
 * nothing leaves. What isn't an http(s) link (mailto:, javascript:, none) or
 * only moves within the page (`#top`) stays.
 */
export const linkLeavesFence = (fence: readonly string[] | null | undefined, href: string | null, base: string): boolean => {
  if (!fence?.length || !href) return false;
  const from = base.match(ORIGIN)?.[0];
  if (!from) return false;
  const link = href.trim();
  const basePath = base.slice(from.length).replace(/[?#].*$/, '') || '/';
  let path: string;
  if (link.startsWith('#')) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('//')) {
    const absolute = link.startsWith('//') ? `${from.slice(0, from.indexOf('//'))}${link}` : link;
    const origin = absolute.match(ORIGIN)?.[0];
    if (!origin) return false;
    if (origin.toLowerCase() !== from.toLowerCase()) return true;
    path = absolute.slice(origin.length) || '/';
  } else if (link.startsWith('/')) path = link;
  else if (link.startsWith('?') || link === '') path = basePath;
  else path = basePath.slice(0, basePath.lastIndexOf('/') + 1) + link;
  return !inFence(fence, removeDots(path.replace(/[?#].*$/, '')));
};
