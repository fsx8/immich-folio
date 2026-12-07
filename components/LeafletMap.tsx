'use client';

/**
 * LeafletMap — the Leaflet core shared by the /map page and journal map
 * blocks: tiles, markers from props, an optional line through them, fit to
 * bounds. It knows nothing about /api/map; MapView fetches and hands over.
 *
 * The Leaflet stylesheet is imported here rather than by each page, so a map
 * anywhere brings its own CSS. It comes from the npm package, bundled, not
 * from a CDN: no visitor request leaves this origin for it (#699). Marker
 * and popup styling lives in app/leaflet.css, loaded globally.
 */

import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import { useDictionary } from './I18nProvider';
import { escapeHtml } from '@/lib/escapeHtml';
import { getMapTileLayerOptions, type MapTilesConfig } from '@/lib/mapTiles';

export interface LeafletMarker {
  lat: number;
  lng: number;
  /** Inner HTML of the marker icon — already escaped by the caller. */
  html: string;
  /**
   * The marker's accessible name and hover title (plain text, not HTML).
   * Without it a screen reader announces only what the icon shows — for the
   * location map, a bare photo count like "12".
   */
  label?: string;
  popupHtml?: string;
}

interface LeafletMapProps {
  markers: LeafletMarker[];
  /** Draw a dashed line through the markers in the order given. */
  line?: boolean;
  className?: string;
  /** Cap the zoom fitBounds may pick — a single pin otherwise zooms to the rooftop. */
  fitMaxZoom?: number;
  /**
   * When true, the map is embedded in an article or story (#902).
   * Disables scrollWheelZoom so mouse wheel scrolls the page rather than trapping the reader.
   * On mobile, disables 1-finger dragging so vertical touch swipes scroll the page,
   * showing a short two-finger hint overlay if touched with one finger.
   */
  embedded?: boolean;
  /** Runtime tile-provider config from settings.yaml / CARTO_API_KEY (#853). */
  tileConfig?: MapTilesConfig;
  onReady?: () => void;
  onError?: (err: unknown) => void;
  /**
   * App-mode hook (#945 fork): when set, a marker click reports the marker
   * instead of opening a Leaflet popup, so the caller owns the response
   * (the /explore location sheet). Without it the classic popup behaviour
   * of the /map page is unchanged.
   */
  onMarkerSelect?: (index: number) => void;
  /**
   * The viewport-filling style the /explore shell mounts the engine with,
   * replacing the default `.map-container` box the /map page uses.
   */
  fill?: boolean;
}

export { escapeHtml } from '@/lib/escapeHtml';

/**
 * Leaflet's attribution prefix with its English link title swapped for
 * `title`. The rest — link, flag, name — is Leaflet's own markup, kept as is.
 */
export function localizedLeafletPrefix(prefix: string, title: string): string {
  return prefix.replace(/title="[^"]*"/, `title="${escapeHtml(title)}"`);
}

export function LeafletMap({
  markers,
  line = false,
  className,
  fitMaxZoom,
  embedded = false,
  tileConfig,
  onReady,
  onError,
  onMarkerSelect,
  fill = false,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [showTouchHint, setShowTouchHint] = useState(false);
  const hintTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Read inside the effect through a ref: the locale never changes on a
  // mounted page, and a new dictionary object must not rebuild the map.
  const t = useDictionary();
  const labelsRef = useRef(t.map);
  const tileOptions = getMapTileLayerOptions(tileConfig);

  // Callers rebuild the markers array on every render; the map is only
  // rebuilt when its content changes.
  const markersKey = JSON.stringify(markers);
  const markersRef = useRef(markers);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  const onMarkerSelectRef = useRef(onMarkerSelect);

  // The refs follow the latest render. An effect rather than assignments
  // during render, which React may run and then throw away; declared before
  // the map's own effect, so that one always reads this render's values.
  useEffect(() => {
    labelsRef.current = t.map;
    markersRef.current = markers;
    onReadyRef.current = onReady;
    onErrorRef.current = onError;
    onMarkerSelectRef.current = onMarkerSelect;
  });

  useEffect(() => {
    return () => {
      if (hintTimeoutRef.current) clearTimeout(hintTimeoutRef.current);
    };
  }, []);

  const handleTouch = (e: React.TouchEvent) => {
    if (!embedded) return;
    if (e.touches.length === 1) {
      setShowTouchHint(true);
      if (hintTimeoutRef.current) clearTimeout(hintTimeoutRef.current);
      hintTimeoutRef.current = setTimeout(() => {
        setShowTouchHint(false);
      }, 1500);
    } else if (e.touches.length >= 2) {
      if (hintTimeoutRef.current) clearTimeout(hintTimeoutRef.current);
      setShowTouchHint(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    async function init() {
      const L = (await import('leaflet')).default;
      if (cancelled || !containerRef.current || mapRef.current) return;

      // The zoom buttons' titles (which Leaflet also uses as their aria-label)
      // and the credit's link title are English in Leaflet; the site's
      // dictionary supplies them instead.
      const labels = labelsRef.current;
      const map = L.map(containerRef.current, {
        zoomControl: false,
        attributionControl: true,
        ...(embedded
          ? {
              scrollWheelZoom: false,
              dragging: !L.Browser.mobile,
              tap: false,
            }
          : {}),
      });
      mapRef.current = map;
      L.control.zoom({ zoomInTitle: labels.zoomIn, zoomOutTitle: labels.zoomOut }).addTo(map);
      const prefix = map.attributionControl.options.prefix;
      if (typeof prefix === 'string') {
        map.attributionControl.setPrefix(localizedLeafletPrefix(prefix, labels.leafletTitle));
      }

      // Referrer-Policy is set on the tiles themselves because a proxy in front
      // of the site can replace the page's Referrer-Policy with one that sends
      // nothing cross-origin (#851). Both OpenStreetMap (tile usage policy) and
      // domain-restricted CARTO keys rely on the Referer reaching the tile host.
      L.tileLayer(tileOptions.url, {
        attribution: tileOptions.attribution,
        maxZoom: tileOptions.maxZoom,
        referrerPolicy: 'strict-origin-when-cross-origin',
      }).addTo(map);

      const current = markersRef.current;
      if (current.length === 0) {
        // Nothing to place — world view
        map.setView([20, 0], 2);
      } else {
        const group = L.featureGroup(
          current.map((m) => {
            const marker = L.marker([m.lat, m.lng], {
              icon: L.divIcon({
                className: '',
                html: m.html,
                iconSize: [32, 32],
                iconAnchor: [16, 16],
                popupAnchor: [0, -20],
              }),
              ...(m.label ? { title: m.label } : {}),
            });
            // Leaflet makes the icon a focusable role="button"; the label
            // becomes its name once the element exists.
            if (m.label) {
              const label = m.label;
              marker.on('add', () => marker.getElement()?.setAttribute('aria-label', label));
            }
            if (onMarkerSelectRef.current) {
              // App mode: the caller owns the click, the engine opens no
              // popup of its own. The index is captured at bind time (see
              // GlobeMap for why not indexOf at click time).
              const index = current.indexOf(m);
              marker.on('add', () =>
                marker.getElement()?.addEventListener('click', () => {
                  if (index >= 0) onMarkerSelectRef.current?.(index);
                }),
              );
              // Leaflet translates Enter on a focused marker into a
              // `keypress` event only for listeners registered on it —
              // bindPopup registers one, and app mode has no popup, so
              // without this the marker is focusable (options.keyboard) but
              // Enter does nothing. Same keycode Leaflet's own popup handler
              // answers to; the click listener above keeps pointer input.
              marker.on('keypress', (e) => {
                if (e.originalEvent.key === 'Enter' && index >= 0)
                  onMarkerSelectRef.current?.(index);
              });
            } else if (m.popupHtml) {
              marker.bindPopup(m.popupHtml, { maxWidth: 260, minWidth: 200 });
            }
            return marker;
          }),
        ).addTo(map);

        if (line && current.length > 1) {
          const accent =
            getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() ||
            '#e60012';
          L.polyline(
            current.map((m) => [m.lat, m.lng] as [number, number]),
            { color: accent, weight: 2, opacity: 0.75, dashArray: '4 6' },
          ).addTo(map);
        }

        map.fitBounds(group.getBounds().pad(0.15), fitMaxZoom ? { maxZoom: fitMaxZoom } : {});
      }

      // Force Leaflet to recalculate the tile grid once laid out. The
      // 100 ms window also covers the /explore shell, where the engine can
      // mount before the stylesheet has settled the fullscreen box.
      setTimeout(() => map.invalidateSize(), 100);
      // …and again after fonts/CSS finish, for slow first paints.
      setTimeout(() => map.invalidateSize(), 600);
      onReadyRef.current?.();
    }

    init().catch((err) => {
      console.error('[Map] Init error:', err);
      if (!cancelled) onErrorRef.current?.(err);
    });

    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [
    markersKey,
    line,
    fitMaxZoom,
    embedded,
    tileOptions.id,
    tileOptions.url,
    tileOptions.attribution,
    tileOptions.maxZoom,
  ]);

  return (
    <div
      ref={containerRef}
      className={className ?? (fill ? 'map-fill' : 'map-container')}
      style={fill ? undefined : { position: 'relative' }}
      data-map-tile-provider={tileOptions.id}
      data-map-filter-tiles={tileOptions.filterTiles ? 'true' : 'false'}
      onTouchStart={handleTouch}
      onTouchMove={handleTouch}
    >
      {embedded && showTouchHint && (
        <div className="map-gesture-hint" aria-live="polite">
          {t.map.twoFingersHint}
        </div>
      )}
    </div>
  );
}
