// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Suspense, isValidElement, type ReactElement } from 'react';

/**
 * The /explore album panel's contract at its two risk points, both from the
 * bot review of this PR:
 *
 * - Status: the preflight must accept only what ExploreAlbumBody can
 *   render — standalone albums and albums in enabled subpages. The catch-
 *   all's routeExists() would also pass classic subpages, content pages
 *   and (as admin) any path, all of which soft-404 here.
 * - Order: a locked subpage's password gate runs before any album lookup,
 *   so a visitor without the password cannot probe which album slugs
 *   exist behind it (existing slug → gate, guessed slug → 404 is a
 *   directory listing).
 */

const NOT_FOUND = new Error('NEXT_NOT_FOUND');

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw NOT_FOUND;
  },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));

const locked = vi.hoisted(() => ({ keys: new Set<string>() }));
vi.mock('@/lib/auth', () => ({
  isProtected: (key: string) => locked.keys.has(key),
  isAuthenticated: () => false,
}));

vi.mock('@/lib/i18n/server', async () => {
  const { getDictionary } = await import('@/lib/i18n');
  return { getServerDictionary: () => getDictionary('en') };
});

const ICELAND = {
  id: 'album-1',
  albumName: 'Iceland',
  slug: 'iceland',
  assets: [],
  albumThumbnailAssetId: null,
};

const immich = vi.hoisted(() => ({
  isSubpageSlug: vi.fn(),
  getSubpageAlbums: vi.fn(),
  findAlbumBySlug: vi.fn(),
  getAlbumBySlug: vi.fn(),
}));
vi.mock('@/lib/immich', () => ({ immich }));

import ExploreAlbumPage from '../page';

const call = (segments: string[]) => ({
  params: Promise.resolve({ path: segments }),
  searchParams: Promise.resolve({}),
});

beforeEach(() => {
  vi.clearAllMocks();
  locked.keys.clear();
  // `dubai` is enabled: false — every lookup skips it, like the catch-all's
  // fixture.
  immich.isSubpageSlug.mockImplementation(
    (slug: string) => slug === 'travel' || slug === 'vault' || slug === 'empty',
  );
  immich.getSubpageAlbums.mockImplementation(async (slug: string) => {
    if (slug === 'travel' || slug === 'vault') {
      return { subpage: { slug, name: slug, albumIds: ['album-1'] }, albums: [ICELAND] };
    }
    return null;
  });
  immich.findAlbumBySlug.mockImplementation(async (slug: string, subpage?: string) =>
    slug === 'iceland' && (subpage === undefined || subpage === 'travel' || subpage === 'vault')
      ? ICELAND
      : null,
  );
  immich.getAlbumBySlug.mockResolvedValue(ICELAND);
});

describe('explore album status (preflight before streaming)', () => {
  it.each([
    ['an unknown slug', ['nope']],
    ['a classic subpage', ['travel']],
    ['a two-segment path under a non-subpage slug', ['about-us', 'iceland']],
    ['a three-segment path', ['x', 'y', 'z']],
    ['an album a disabled subpage cannot claim', ['dubai', 'iceland']],
    ['an unknown album under a real subpage', ['travel', 'nope']],
  ])('404s before anything streams for %s', async (_, segments) => {
    await expect(ExploreAlbumPage(call(segments))).rejects.toBe(NOT_FOUND);
    // The decision came from the album list, not an asset fetch.
    expect(immich.getAlbumBySlug).not.toHaveBeenCalled();
  });

  it.each([
    ['a standalone album', ['iceland']],
    ['an album under a subpage', ['travel', 'iceland']],
  ])('streams %s behind the skeleton', async (_, segments) => {
    const element = (await ExploreAlbumPage(call(segments))) as ReactElement<{
      fallback: ReactElement;
    }>;
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(Suspense);
    expect(immich.getAlbumBySlug).not.toHaveBeenCalled();
  });
});

describe('locked-subpage probe resistance', () => {
  it('shows the gate for a known and an unknown album slug alike', async () => {
    locked.keys.add('vault');

    const known = await ExploreAlbumPage(call(['vault', 'iceland']));
    const unknown = await ExploreAlbumPage(call(['vault', 'no-such-album']));

    // Both render the streaming boundary; neither 404s. The body's gate
    // branch makes them visually identical — the preflight must not be the
    // place the difference leaks.
    expect((known as ReactElement).type).toBe(Suspense);
    expect((unknown as ReactElement).type).toBe(Suspense);
    expect(immich.getAlbumBySlug).not.toHaveBeenCalled();
  });
});

describe('ExploreAlbumBody gate order', () => {
  it('renders the subpage gate before any album lookup runs', async () => {
    locked.keys.add('vault');

    // Drive the streaming half: the outer component resolves to
    // <Suspense fallback skeleton><ExploreAlbumBody/></Suspense>. Rendering
    // an async function component makes React treat it as an async client
    // component, so the body element is awaited as the server would.
    const element = (await ExploreAlbumPage(call(['vault', 'iceland']))) as ReactElement<{
      children: ReactElement;
    }>;
    const bodyElement = element.props.children;
    const BodyFn = bodyElement.type as (props: unknown) => Promise<ReactElement>;
    const gateElement = await BodyFn(bodyElement.props);

    const { render } = await import('@testing-library/react');
    const view = render(gateElement);

    // The gate, not the album: getAlbumBySlug never answered behind the
    // locked subpage, so its slug list cannot be probed through this route.
    expect(immich.getAlbumBySlug).not.toHaveBeenCalled();
    expect(view.container.textContent).toContain('vault');
    expect(view.container.querySelector('.explore-panel__title')).toBeNull();
    view.unmount();
  });
});
