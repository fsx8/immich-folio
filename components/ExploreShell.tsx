'use client';

/**
 * ExploreShell — the persistent fullscreen map the /explore route group
 * mounts once and keeps mounted across album navigation (#945 fork).
 *
 * The album routes render as `children` into a panel above the map, so
 * navigating deeper never tears down the engine: the globe does not rebuild,
 * the camera does not reset, and the browser's Back really is "back to the
 * map" because each album push is a history entry. The layout keeps state
 * across child navigations — that property is the whole point of this shell.
 *
 * Data flows through the same pipes as the /map page: ExploreMap fetches
 * /api/map and builds the markers; a click selects that location into this
 * shell's sheet. The sheet is client state — no history entry — and it
 * yields to the album panel when one mounts, so the two layers never stack.
 */

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ExploreMap, type ExploreMarker } from './ExploreMap';
import { LocationSheet, type SelectedLocation } from './LocationSheet';
import { ThemeToggle } from './ThemeToggle';
import { useDictionary } from './I18nProvider';
export type { SelectedLocation };

export function ExploreShell({
  tileConfig,
  children,
}: {
  tileConfig?: import('@/lib/mapTiles').MapTilesConfig;
  children: ReactNode;
}) {
  const t = useDictionary();
  const [selected, setSelected] = useState<SelectedLocation | null>(null);

  // The marker carries exactly the /api/map payload this sheet renders;
  // ExploreMap has already resolved it per location.
  const onSelect = useMemo(() => (marker: ExploreMarker) => setSelected(marker.location), []);

  return (
    <div className="explore-shell">
      <ExploreMap tileConfig={tileConfig} onSelect={onSelect} />
      <header className="explore-shell__bar">
        {/* Client-side: navigating home never unmounts the shell below. */}
        <Link href="/" className="explore-shell__wordmark" aria-label={t.nav.home}>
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
        </Link>
        <span className="explore-shell__title">{t.explore.home}</span>
        <ThemeToggle />
      </header>
      {/* Album routes mount here, over the map. The wrapper is always in the
          DOM (RSC streaming comments make `children` truthy even for a null
          page), so layering is done in CSS: the empty wrapper passes pointer
          events through to the map and the sheet; an album page's
          .explore-panel re-enables them. */}
      <div className="explore-shell__panel">{children}</div>
      <LocationSheet
        location={selected}
        onClose={() => setSelected(null)}
        openLabel={t.explore.viewAlbum}
        closeLabel={t.explore.close}
      />
    </div>
  );
}
