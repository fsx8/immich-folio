/**
 * /explore/[...path] — an album opened from the map app (#945 fork).
 *
 * Same pipeline as the catch-all's album branch (immich.getAlbumBySlug →
 * password gates → toPhotoItems → PhotoGrid), rendered inside the explore
 * panel over the persistent map. Lightbox permalinks (?photo=<token>) work
 * exactly as on album pages because PhotoGrid manages them itself.
 *
 * Reached by URL only — the sheet links to `/explore` + albumUrl. The root
 * layout drops the site chrome here, so the panel is the page.
 */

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
import { getServerDictionary } from '@/lib/i18n/server';
import { encodeEmail } from '@/lib/emailObfuscation';
import { archiveUrl } from '@/lib/urls';

export const dynamic = 'force-dynamic';

interface ExploreAlbumProps {
  params: Promise<{ path: string[] }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ params }: ExploreAlbumProps): Promise<Metadata> {
  const { path: rawPath } = await params;
  const path = rawPath?.map(normalizeSlug);
  const t = getServerDictionary();
  if (!path || path.length === 0 || path.length > 2) {
    return { title: t.explore.notFound, robots: null };
  }
  const subpageSlug = path.length === 2 ? path[0] : undefined;
  const album = await immich.getAlbumBySlug(path[path.length - 1], subpageSlug);
  if (!album) return { title: t.explore.notFound, robots: null };
  return { title: album.albumName, robots: null };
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

export default async function ExploreAlbumPage(props: ExploreAlbumProps) {
  const { path: rawPath } = await props.params;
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

  if (subpageSlug) {
    const gate = await gateFor(subpageSlug, 'subpage', subpageData!.subpage.title || subpageSlug);
    if (gate) return <div className="explore-panel">{gate}</div>;
  }
  const albumGate = await gateFor(
    album.id,
    'album',
    subpageData ? subpageData.subpage.title || subpageSlug! : album.albumName,
  );
  if (albumGate) return <div className="explore-panel">{albumGate}</div>;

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
        layout={
          config.albumGrids[album.id]?.layout ??
          subpageData?.subpage.grid?.layout ??
          config.grid.layout
        }
        gridStyle={gridFor(config.albumGrids[album.id] ?? subpageData?.subpage.grid)}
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
