/**
 * /explore/[...path] — an album opened from the map app (#945 fork).
 *
 * Same pipeline as the catch-all's album branch (immich.getAlbumBySlug →
 * password gates → toPhotoItems → PhotoGrid), rendered inside the explore
 * panel over the persistent map. Lightbox permalinks (?photo=<token>) work
 * exactly as on album pages because PhotoGrid manages them itself.
 *
 * The metadata discipline mirrors the catch-all (GHSA-fvgv-97g3-wjr7):
 * isLocked is checked before any album name is read, and every 200 response
 * carries an explicit noindex — the explore layout declares it for the whole
 * segment, and a page-level `robots: null` would strip it again.
 *
 * Reached by URL only — the sheet links to `/explore` + albumUrl. The root
 * layout drops the site chrome here, so the panel is the page.
 */

import { Suspense } from 'react';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { immich } from '@/lib/immich';
import { toPhotoItems } from '@/app/[...path]/photoItems';
import { PhotoGrid } from '@/app/[...path]/PhotoGrid';
import PasswordGate from '@/components/PasswordGate';
import {
  getConfig,
  hasExifPanelContent,
  normalizeSlug,
  resolveProofing,
  resolveZoom,
  type GridConfig,
} from '@/lib/config';
import { isProtected, isAuthenticated } from '@/lib/auth';
import { isLocked, routeExists } from '@/app/[...path]/routeExists';
import { getServerDictionary } from '@/lib/i18n/server';
import { encodeEmail } from '@/lib/emailObfuscation';
import { archiveUrl } from '@/lib/urls';

export const dynamic = 'force-dynamic';

interface ExploreAlbumProps {
  params: Promise<{ path: string[] }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

/**
 * Locked metadata — the dictionary's title, never the requested content's
 * name, with noindex. generateMetadata runs for any URL a visitor types, and
 * echoing a locked album's name here would put it in an unauthenticated
 * `<head>` (share cards, history, crawler snippets) — the exact leak the
 * catch-all's gate order exists to prevent (GHSA-fvgv-97g3-wjr7).
 */
function lockedMetadata(): Metadata {
  return { title: getServerDictionary().password.protectedPage, robots: { index: false } };
}

export async function generateMetadata({ params }: ExploreAlbumProps): Promise<Metadata> {
  const { path: rawPath } = await params;
  const path = rawPath?.map(normalizeSlug);
  const t = getServerDictionary();
  if (!path || path.length === 0 || path.length > 2) {
    return { title: t.explore.notFound, robots: { index: false } };
  }

  // isLocked first — before the album lookup, so a locked visitor neither
  // sees the album's name nor triggers its full asset fetch. Same order and
  // same trust level as the catch-all's album branch.
  if (path.length === 2) {
    if (await isLocked(path[0], 'subpage')) return lockedMetadata();
    const album = await immich.getAlbumBySlug(path[1], path[0]);
    if (!album) return { title: t.explore.notFound, robots: { index: false } };
    if (await isLocked(album.id, 'album')) return lockedMetadata();

    // A hidden subpage is out of the nav and sitemap; index, or follow into
    // it, would undo that — same rule as the catch-all's hidden branch.
    // The whole /explore segment is noindex regardless; follow parity with
    // the catch-all is what varies here.
    const config = getConfig();
    return {
      title: album.albumName,
      robots: { index: false, follow: !config.seo.noFollow },
    };
  }

  const album = await immich.getAlbumBySlug(path[0]);
  if (!album) return { title: t.explore.notFound, robots: { index: false } };
  if (await isLocked(album.id, 'album')) return lockedMetadata();

  // Standalone album: an unlisted one (hiddenAlbums) keeps its noindex.
  const config = getConfig();
  return {
    title: album.albumName,
    robots: { index: false, follow: !config.seo.noFollow },
  };
}

/** The panel's back link — history.back() is a no-op on a cold deep link. */
function BackToMap({ label }: { label: string }) {
  return (
    // A Link to the shell's home segment: client-side, the map never unmounts.
    <Link href="/explore" className="explore-panel__back">
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="15 18 9 12 15 6" />
      </svg>
      {label}
    </Link>
  );
}

/**
 * The album's grid override merged over the subpage's — per-property, exactly
 * the catch-all's mergeAlbumGrid: an album that only overrides `columns`
 * keeps the subpage's `gap`. Replacing instead of merging silently changed
 * spacing depending on the route a visitor came in by.
 */
function mergeAlbumGrid(
  config: ReturnType<typeof getConfig>,
  albumId: string,
  spGrid?: Partial<GridConfig>,
): Partial<GridConfig> | undefined {
  const albumGrid = config.albumGrids[albumId];
  if (!albumGrid) return spGrid;
  return { ...spGrid, ...albumGrid };
}

export default async function ExploreAlbumPage(props: ExploreAlbumProps) {
  const { path: rawPath } = await props.params;
  const path = rawPath?.map(normalizeSlug);
  // A real 404 status before anything streams — same reason the catch-all
  // asks routeExists() first: Next commits to the status with the first
  // byte, and a notFound() after the fallback renders can only produce a
  // soft 404. The album list here is one the nav render has already waited
  // for, so the check adds no Immich request.
  if (!(await routeExists(path))) notFound();

  return (
    <Suspense fallback={<ExploreAlbumSkeleton />}>
      <ExploreAlbumBody {...props} />
    </Suspense>
  );
}

/** The panel frame around a still-streaming album. */
function ExploreAlbumSkeleton() {
  return (
    <div className="explore-panel" aria-hidden="true">
      <header className="explore-panel__header">
        <div className="explore-panel__back" />
        <div className="explore-panel__heading">
          <div className="explore-skeleton__line explore-skeleton__line--title" />
        </div>
      </header>
      <div className="explore-skeleton__grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="explore-skeleton__tile" />
        ))}
      </div>
    </div>
  );
}

async function ExploreAlbumBody({ params }: ExploreAlbumProps) {
  const { path: rawPath } = await params;
  const path = rawPath?.map(normalizeSlug);
  if (!path || path.length === 0 || path.length > 2) notFound();

  const config = getConfig();
  const t = getServerDictionary();
  const cookieStore = await cookies();
  const getCookie = (name: string) => cookieStore.get(name)?.value;

  // Subpage/album or standalone album — the sheet's links always carry the
  // subpage when there is one, matching the /map popups' URLs.
  const [subpageSlug, albumSlug] = path.length === 2 ? path : [undefined, path[0]];

  const subpageData = subpageSlug ? await immich.getSubpageAlbums(subpageSlug) : null;
  if (subpageSlug && (!subpageData || subpageData.albums.length === 0)) notFound();

  const album = await immich.getAlbumBySlug(albumSlug, subpageSlug);
  if (!album) notFound();

  const gateFor = (key: string, type: 'subpage' | 'album', title: string) =>
    isProtected(key, type) && !isAuthenticated(key, getCookie, type) ? (
      <PasswordGate slug={key} title={title} type={type} />
    ) : null;

  // Gates render inside the panel frame so the Back-to-map header stays —
  // otherwise a locked visitor is trapped with only the browser Back.
  if (subpageSlug) {
    const gate = await gateFor(subpageSlug, 'subpage', subpageData!.subpage.title || subpageSlug);
    if (gate)
      return (
        <div className="explore-panel">
          <header className="explore-panel__header">
            <BackToMap label={t.explore.backToMap} />
          </header>
          {gate}
        </div>
      );
  }
  const albumGate = await gateFor(
    album.id,
    'album',
    subpageData ? subpageData.subpage.title || subpageSlug! : album.albumName,
  );
  if (albumGate)
    return (
      <div className="explore-panel">
        <header className="explore-panel__header">
          <BackToMap label={t.explore.backToMap} />
        </header>
        {albumGate}
      </div>
    );

  const gridFor = (overrides?: Partial<GridConfig>): React.CSSProperties => {
    const g = { ...config.grid, ...overrides };
    return {
      '--grid-columns': g.columns,
      ...(overrides?.gap != null || config.gridGapExplicit ? { '--grid-gap': `${g.gap}px` } : {}),
      '--grid-aspect-ratio': g.aspectRatio,
    } as React.CSSProperties;
  };

  const images = toPhotoItems(
    album.assets,
    config.exif.onHover && config.exif.camera,
    config.exif.caption,
    config.albumDownloads[album.id] ? album.id : undefined,
    resolveZoom(config, album.id, subpageData?.subpage) ? album.id : undefined,
  );

  const heading = subpageData
    ? subpageData.subpage.title || subpageData.subpage.name
    : album.albumName;

  const albumGrid = mergeAlbumGrid(config, album.id, subpageData?.subpage.grid);

  return (
    <div className="explore-panel">
      <header className="explore-panel__header">
        <BackToMap label={t.explore.backToMap} />
        <div className="explore-panel__heading">
          <h1 className="explore-panel__title">{album.albumName}</h1>
          {subpageData && (
            <p className="explore-panel__sub">
              {heading} · {t.common.photos(images.length)}
            </p>
          )}
          {!subpageData && <p className="explore-panel__sub">{t.common.photos(images.length)}</p>}
        </div>
      </header>
      <PhotoGrid
        assets={images}
        layout={albumGrid?.layout ?? config.grid.layout}
        gridStyle={gridFor(albumGrid)}
        watermark={config.watermark}
        showExifPanel={hasExifPanelContent(config.exif)}
        proofing={resolveProofing(subpageData?.subpage, config.proofing.enabled)}
        allowMailto={config.proofing.allowMailto}
        encodedMailto={config.proofing.email ? encodeEmail(config.proofing.email) : undefined}
        downloadArchiveUrl={config.albumDownloads[album.id] ? archiveUrl(album.id) : undefined}
        albumName={album.albumName}
      />
    </div>
  );
}
