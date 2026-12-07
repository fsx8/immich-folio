// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, waitFor, act } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { I18nProvider } from '@/components/I18nProvider';
import { ExploreMap, type ExploreMarker } from '@/components/ExploreMap';
import type { LeafletMarker } from '@/components/LeafletMap';

/**
 * The /explore map-app contract (#945 fork): markers go to the engine
 * without popupHtml (the location sheet replaces engine popups), a marker
 * select reports the whole location with its stable id, and an API failure
 * renders the error surface instead of an empty map.
 *
 * Both engines are mocked at the module boundary: ExploreMap's job is the
 * data plumbing, and the engines' own click wiring is covered by their own
 * tests.
 */

interface CapturedProps {
  markers: LeafletMarker[];
  fill?: boolean;
  className?: string;
  onMarkerSelect?: (index: number) => void;
  onError?: () => void;
  tileConfig?: unknown;
}

const captured = vi.hoisted(() => [] as CapturedProps[]);

vi.mock('@/components/LeafletMap', () => ({
  LeafletMap: (props: CapturedProps) => {
    captured.push(props);
    return null;
  },
}));

// ExploreMap loads the globe with next/dynamic. Same minimal mock as
// MapViewRecovery.test.tsx: renders the fallback div until the loader
// settles, then swaps the module's component in — React's thrown-thenable
// suspension does not flush under the test renderer.
const globeProps = vi.hoisted(() => vi.fn());

vi.mock('next/dynamic', () => {
  const mockDynamic = (loader: () => Promise<unknown>) => {
    const fallback = () => <div className="map-fill" />;
    type ComponentFn = (props: Record<string, unknown>) => React.ReactElement | null;
    function DynamicComponent(props: Record<string, unknown>) {
      const [mod, setMod] = useState<null | ComponentFn>(null);
      useEffect(() => {
        if (mod) return;
        let alive = true;
        Promise.resolve()
          .then(loader)
          .then((m: unknown) => {
            const resolved = m as Record<string, unknown>;
            const Component = (resolved?.GlobeMap ?? resolved) as ComponentFn;
            if (alive && typeof Component === 'function') setMod(() => Component);
          });
        return () => {
          alive = false;
        };
      });
      if (!mod) return fallback();
      const C = mod;
      return <C {...props} />;
    }
    return DynamicComponent;
  };
  return { default: mockDynamic };
});

vi.mock('@/components/GlobeMap', () => ({
  GlobeMap: (props: CapturedProps) => {
    globeProps(props);
    return <div className="map-fill" data-testid="globe-map" />;
  },
}));

const location = (n: number) => ({
  city: `Stadt ${n}`,
  country: 'Polen',
  lat: 54.16,
  lng: 15.39,
  photoCount: n,
  coverUrl: `/api/image/cover-${n}?size=small`,
  albums: [{ name: `Album ${n}`, url: '/reise/album-1' }],
});

interface ApiResponse {
  ok: boolean;
  status?: number;
  json(): Promise<
    {
      city: string;
      country: string;
      lat: number;
      lng: number;
      photoCount: number;
      coverUrl: string;
      albums: { name: string; url: string }[];
    }[]
  >;
  text(): Promise<string>;
}

const fetchMock = vi.hoisted(() =>
  vi.fn<() => Promise<ApiResponse>>(async () => ({
    ok: true,
    json: async () => [],
    text: async () => '',
  })),
);

vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

// jsdom has no matchMedia; ExploreMap subscribes to prefers-reduced-motion
// the same way MapView does. The mock reads a writable store, so a test can
// flip the OS preference mid-flight and useSyncExternalStore re-reads it —
// the same pattern MapViewRecovery.test.tsx uses for MapView.
let reducedMotion = false;
const listeners: (() => void)[] = [];

vi.stubGlobal(
  'matchMedia',
  vi.fn((query: string) => ({
    matches: query.includes('reduce') ? reducedMotion : false,
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    removeEventListener: (_: string, listener: () => void) => {
      const i = listeners.indexOf(listener);
      if (i >= 0) listeners.splice(i, 1);
    },
  })),
);

function flipReducedMotion() {
  reducedMotion = !reducedMotion;
  for (const listener of listeners) listener();
}

function renderMap(
  onSelect: (m: ExploreMarker) => void,
  renderer: 'globe' | 'leaflet' = 'leaflet',
) {
  return render(
    <I18nProvider locale="de">
      <ExploreMap tileConfig={{ renderer } as never} onSelect={onSelect} />
    </I18nProvider>,
  );
}

describe('ExploreMap (app-mode marker contract)', () => {
  beforeEach(() => {
    captured.length = 0;
    globeProps.mockClear();
    reducedMotion = false;
    listeners.length = 0;
    fetchMock.mockClear();
    fetchMock.mockImplementation(async () => ({
      ok: true,
      json: async () => [location(1), location(2)],
      text: async () => '',
    }));
  });
  afterEach(() => {
    cleanup();
  });

  it('mounts the engine in the fill style, with app-mode markers that carry no popup', async () => {
    renderMap(vi.fn());

    await waitFor(() => expect(captured.length).toBe(1));
    const props = captured[0];

    // The viewport-filling mount: no className override, fill set — the
    // engine renders .map-fill instead of .map-container.
    expect(props.fill).toBe(true);
    expect(props.className).toBeUndefined();

    const markers = props.markers;
    expect(markers).toHaveLength(2);
    // App mode: the sheet is the popup — no popup HTML reaches the engine.
    expect(markers[0].popupHtml).toBeUndefined();
    // The accessible name survives: "Stadt 1, Polen, 1 Foto".
    expect(markers[0].label).toContain('Stadt 1');
    expect(markers[0].label).toContain('Polen');
    // The visible icon stays the themed count bubble.
    expect(markers[0].html).toContain('map-marker');
  });

  it('reports the clicked location with its stable aggregation id', async () => {
    const onSelect = vi.fn();
    renderMap(onSelect);

    await waitFor(() => expect(captured.length).toBe(1));
    const select = captured[0].onMarkerSelect;
    expect(select).toBeTypeOf('function');

    select?.(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith({
      id: 'Stadt 2|Polen',
      location: {
        id: 'Stadt 2|Polen',
        city: 'Stadt 2',
        country: 'Polen',
        photoCount: 2,
        coverUrl: '/api/image/cover-2?size=small',
        albums: [{ name: 'Album 2', url: '/reise/album-1' }],
      },
    });

    // An out-of-range index (a stale refetch between click and handler) is
    // dropped rather than selecting the wrong location.
    select?.(99);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('renders the error surface on an API failure instead of an empty map', async () => {
    fetchMock.mockImplementation(async () => ({
      ok: false,
      status: 503,
      // The error path never reads the body beyond .text().
      json: async () => [],
      text: async () => 'down',
    }));

    const { container } = renderMap(vi.fn());

    await waitFor(() => expect(container.querySelector('.explore-shell__error')).not.toBeNull());
    // The engine never mounts, so there is no half-built map to recover from.
    expect(captured.length).toBe(0);
    expect(container.textContent).toContain('503');
  });

  it('replaces the map with the error surface when the engine fails to init', async () => {
    const { container } = renderMap(vi.fn());

    await waitFor(() => expect(captured.length).toBe(1));
    // The engine reports an init failure (WebGL unavailable, blocked
    // import): the surface takes over, same message /map shows.
    const onError = captured[0].onError;
    expect(onError).toBeTypeOf('function');
    onError?.();

    await waitFor(() => expect(container.querySelector('.explore-shell__error')).not.toBeNull());
    expect(container.textContent).toContain('Karte konnte nicht initialisiert werden');

    // The failed engine is unmounted, not left half-built beneath the error.
    expect(captured.length).toBe(1);
  });

  it('keeps an API error when the renderer preference flips (no retry loop exists)', async () => {
    // An HTTP failure, not a rejection: the load() path that maps the status
    // to t.map.loadFailed(status). The rejection path lands on initFailed,
    // which is the message the engine-error test already covers. Starts from
    // the globe so the flip genuinely swaps the engines and reruns the
    // [renderer] effect — this test guards that the effect clears renderer
    // errors ONLY, so it must actually fire with an API error on screen.
    fetchMock.mockImplementation(async () => ({
      ok: false,
      status: 503,
      json: async () => [],
      text: async () => 'down',
    }));
    const { container } = renderMap(vi.fn(), 'globe');

    // The fetch failed before any engine mounted: the API error shows.
    await waitFor(() => expect(container.querySelector('.explore-shell__error')).not.toBeNull());
    expect(container.textContent).toContain('Kartendaten konnten nicht geladen werden (503)');
    expect(captured.length).toBe(0);
    expect(container.querySelector('[data-testid="globe-map"]')).toBeNull();

    // A mid-session flip re-runs the [renderer] effect — it must retire
    // renderer errors only. locations is still null and nothing refetches
    // /api/map, so clearing the API error would trade the message for a
    // loading notice that never resolves. Awaited act: the flip's re-render
    // and the effect must have settled before asserting (the flip is what
    // the fix targets — Greptile review).
    await act(async () => {
      flipReducedMotion();
    });

    expect(container.querySelector('.explore-shell__error')).not.toBeNull();
    expect(container.textContent).toContain('Kartendaten konnten nicht geladen werden (503)');
    // No engine mounted, so there is nothing to swap beneath the message.
    expect(captured.length).toBe(0);
    expect(container.querySelector('[data-testid="globe-map"]')).toBeNull();
  });

  it('clears a renderer error and swaps globe→leaflet when the preference flips', async () => {
    // The live counterpart: a real engine mounted, a real renderer error,
    // and a flip that must clear it and give the replacement a fresh init.
    // Without the awaited act the assertions would race the re-render
    // (same flush MapViewRecovery.test.tsx needed).
    const { container } = renderMap(vi.fn(), 'globe');

    await waitFor(() => expect(globeProps).toHaveBeenCalled());
    // The globe's init fails: the surface takes over the shell.
    const onError = globeProps.mock.calls[0][0].onError;
    expect(onError).toBeTypeOf('function');
    onError();
    await waitFor(() => expect(container.querySelector('.explore-shell__error')).not.toBeNull());
    expect(container.textContent).toContain('Karte konnte nicht initialisiert werden');

    // Reduced motion on mid-session: renderer becomes 'leaflet', the
    // [renderer] effect retires the renderer-sourced error, and Leaflet
    // mounts fresh beneath no error.
    await act(async () => {
      flipReducedMotion();
    });

    expect(container.querySelector('.explore-shell__error')).toBeNull();
    expect(captured.length).toBe(1);
    expect(container.textContent).not.toContain('Karte konnte nicht initialisiert werden');
  });

  it('shows the loading notice while /api/map is in flight', async () => {
    let resolveFetch: (v: ApiResponse) => void = () => {};
    fetchMock.mockImplementation(
      () =>
        new Promise<ApiResponse>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { container, unmount } = renderMap(vi.fn());
    await waitFor(() => expect(container.querySelector('.explore-shell__loading')).not.toBeNull());
    expect(container.textContent).toContain('Karte wird geladen');
    expect(captured.length).toBe(0);

    resolveFetch({ ok: true, json: async () => [location(1)], text: async () => '' });
    await waitFor(() => expect(captured.length).toBe(1));
    unmount();
  });
});
