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

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ExploreMap, type ExploreMarker } from './ExploreMap';
import { LocationSheet, type SelectedLocation } from './LocationSheet';
import { ThemeToggle } from './ThemeToggle';
import { useDictionary } from './I18nProvider';

export function ExploreShell({
  tileConfig,
  children,
}: {
  tileConfig?: import('@/lib/mapTiles').MapTilesConfig;
  children: ReactNode;
}) {
  const t = useDictionary();
  const [selected, setSelected] = useState<SelectedLocation | null>(null);
  // The album panel is "open" only when an album route is active. This
  // cannot be read off `children`: Next hands the layout a truthy route
  // element even when the /explore page itself renders null (the same RSC
  // streaming artifact that makes the wrapper always-mounted), so children
  // said "panel" on bare /explore — an opaque empty panel over the map and
  // a permanently suppressed sheet. The pathname follows client navigation
  // (usePathname), so Back to /explore closes the panel again.
  const pathname = usePathname();
  const panelOpen = pathname !== '/explore';
  // Where focus came from when the sheet opened: the element active the
  // moment a marker is selected (the marker itself). Restored in an effect
  // when the sheet closes — an effect, not inline in close(), because the
  // sheet's leaving-state re-render resets focus after a synchronous
  // restore, and a keyboard/SR visitor must not drop to <body> mid-page.
  const openerRef = useRef<HTMLElement | null>(null);
  const wasSelectedRef = useRef(false);

  // The marker carries exactly the /api/map payload this sheet renders;
  // ExploreMap has already resolved it per location. Selecting is the open
  // transition: record the opener, then let the sheet move focus in.
  const onSelect = useMemo(
    () => (marker: ExploreMarker) => {
      openerRef.current = document.activeElement as HTMLElement | null;
      setSelected(marker.location);
    },
    [],
  );

  const closeSheet = useCallback(() => setSelected(null), []);

  // Focus restore: after `selected` flips to null and React has settled the
  // sheet's leaving animation state, hand focus back to the opener (usually
  // the marker). A gone opener (refetch) makes focus() a no-op — fine.
  useEffect(() => {
    if (!selected && wasSelectedRef.current) {
      openerRef.current?.focus?.();
      openerRef.current = null;
    }
    wasSelectedRef.current = !!selected;
  }, [selected]);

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
      {/* Album routes mount here, over the map. The wrapper is always in
          the DOM; panelOpen above decides whether it may shadow the map —
          see explore.css for the attribute the CSS keys visibility off. */}
      <div className="explore-shell__panel" data-panel-open={panelOpen || undefined}>
        {children}
      </div>
      <LocationSheet
        location={selected}
        // An album page owns the layer while it is up: clearing the sheet
        // behind the panel keeps the two from stacking and stops Escape on
        // the panel from mutating a hidden layer. Back re-renders /explore
        // with the sheet cleared — the map is the state the visitor returns
        // to, which is the convention of every surface here.
        onClose={closeSheet}
        suppressed={panelOpen}
        locationName={selected ? selected.city || selected.country : undefined}
        openLabel={t.explore.viewAlbum}
        closeLabel={t.explore.close}
      />
    </div>
  );
}
