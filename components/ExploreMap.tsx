'use client';

/**
 * ExploreMap — the /explore map itself: the same /api/map feed and engine
 * pair as the /map page, mounted with the viewport-filling `fill` style and
 * app-mode marker clicks (#945 fork).
 *
 * A marker click reports the whole location (not just an index) so the shell
 * can open the sheet without re-deriving it; the payload travels in the
 * marker's data. Popup rendering stays with the engines for the /map page.
 * Like the /map page, a visitor who asked the OS for less motion gets the
 * flat Leaflet renderer whatever settings.yaml says — the globe's rotation
 * and zoom animations are motion.
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { LeafletMap, type LeafletMarker } from './LeafletMap';
import { useDictionary } from './I18nProvider';
import type { MapTilesConfig } from '@/lib/mapTiles';
import { resolveRenderer } from '@/lib/mapTiles';
import type { SelectedLocation } from './LocationSheet';

const GlobeMap = dynamic(() => import('./GlobeMap').then((m) => m.GlobeMap), {
  ssr: false,
  loading: () => <div className="map-fill" />,
});

// Same pattern as MapView: subscribe to the OS motion preference so a change
// mid-session also lands, instead of reading it once on mount.
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onChange: () => void) {
  const mql = window.matchMedia(REDUCED_MOTION);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

/** True when the visitor asked the OS for less motion. False during SSR. */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

interface MapLocationPublic {
  city: string;
  country: string;
  lat: number;
  lng: number;
  photoCount: number;
  coverUrl: string;
  albums: { name: string; url: string }[];
}

/** What a marker hands the shell on click. */
export interface ExploreMarker {
  /** The aggregation key (city + country) — opaque, stable across refetches. */
  id: string;
  location: SelectedLocation;
}

/**
 * The marker id is the same city|country key mapService aggregates by —
 * opaque to the client, stable across refetches, and unique per marker.
 */
function locationId(loc: MapLocationPublic): string {
  return `${loc.city}|${loc.country}`;
}

export function ExploreMap({
  tileConfig,
  onSelect,
}: {
  tileConfig?: MapTilesConfig;
  onSelect: (marker: ExploreMarker) => void;
}) {
  const t = useDictionary();
  const reducedMotion = usePrefersReducedMotion();
  const renderer = reducedMotion ? 'leaflet' : resolveRenderer(tileConfig);
  const [locations, setLocations] = useState<MapLocationPublic[] | null>(null);
  // Where the failure came from: an API error persists (nothing refetches
  // /api/map, so clearing it would trade the message for a loading notice
  // that never ends), while a renderer error clears when the engine swaps —
  // the [renderer] effect below. Same split as MapView.
  const [error, setError] = useState<{ source: 'api' | 'renderer'; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const res = await fetch('/api/map');
      if (!res.ok) {
        let detail = '';
        try {
          detail = await res.text();
        } catch {
          /* ignore */
        }
        // eslint-disable-next-line no-console
        console.error('[ExploreMap] API error', res.status, detail);
        if (!cancelled) setError({ source: 'api', message: t.map.loadFailed(res.status) });
        return;
      }
      const data: MapLocationPublic[] = await res.json();
      if (!cancelled) setLocations(data);
    }

    load().catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[ExploreMap] Init error:', err);
      if (!cancelled) setError({ source: 'api', message: t.map.initFailed });
    });

    return () => {
      cancelled = true;
    };
  }, [t]);

  const markers = useMemo<LeafletMarker[]>(() => {
    return (locations ?? []).map((loc) => {
      const heading = loc.city || loc.country;
      const subheading = loc.city ? loc.country : '';
      return {
        lat: loc.lat,
        lng: loc.lng,
        html: `<div class="map-marker">${loc.photoCount}</div>`,
        label: [heading, subheading, t.common.photos(loc.photoCount)].filter(Boolean).join(', '),
        popupHtml: undefined,
      };
    });
  }, [locations, t]);

  // The shell owns the click response; the engines receive the location
  // through the marker's payload. Built per locations change so a refetch
  // rebinds ids.
  const onSelectRef = useMemo(() => {
    const byIndex = new Map<number, ExploreMarker>();
    (locations ?? []).forEach((loc, i) => {
      byIndex.set(i, {
        id: locationId(loc),
        location: {
          id: locationId(loc),
          city: loc.city,
          country: loc.country,
          photoCount: loc.photoCount,
          coverUrl: loc.coverUrl,
          albums: loc.albums,
        },
      });
    });
    return (index: number) => {
      const marker = byIndex.get(index);
      if (marker) onSelect(marker);
    };
  }, [locations, onSelect]);

  // A renderer swap (the reduced-motion hook is reactive, so a mid-session
  // OS preference flip changes it) must give the replacement engine a fresh
  // init instead of staring at the previous engine's failure — but only a
  // renderer failure may clear: an API error stays up, because nothing
  // refetches /api/map and clearing it would swap the message for a loading
  // notice that never resolves. Only ever clears — it cannot cascade.
  // Derived-state retirement, so setState-in-effect is warranted here (the
  // rule's own escape hatch).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the stale error is derived state being retired; see comment above
    setError((e) => (e?.source === 'renderer' ? null : e));
  }, [renderer]);

  if (error) {
    return (
      <div className="explore-shell__error" role="status">
        <p>{error.message}</p>
      </div>
    );
  }

  if (!locations) {
    // Same loading notice as MapView — an empty black box would read as a
    // broken globe during the /api/map fetch.
    return (
      <div className="map-fill explore-shell__loading">
        <p role="status">{t.map.loading}</p>
      </div>
    );
  }
  // onError wired for both engines: a globe/Leaflet init failure (WebGL
  // unavailable, blocked engine import) replaces the map with the same
  // message /map shows, instead of leaving an empty container. The success
  // path and marker wiring are unchanged.
  return renderer === 'globe' ? (
    <GlobeMap
      markers={markers}
      tileConfig={tileConfig}
      fill
      onMarkerSelect={onSelectRef}
      onError={() => setError({ source: 'renderer', message: t.map.initFailed })}
    />
  ) : (
    <LeafletMap
      markers={markers}
      tileConfig={tileConfig}
      fill
      onMarkerSelect={onSelectRef}
      onError={() => setError({ source: 'renderer', message: t.map.initFailed })}
    />
  );
}
