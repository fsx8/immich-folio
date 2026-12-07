// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { I18nProvider } from '@/components/I18nProvider';
import { GlobeMap } from '@/components/GlobeMap';

/**
 * App-mode markers on the globe (#945 fork): with `onMarkerSelect`, a
 * marker click reports its index and no MapLibre Popup is ever constructed.
 * The mock records popups the way GlobeMap.test.tsx does.
 */

const maplibregl = vi.hoisted(() => {
  interface MockMarkerShape {
    popup?: { html?: string };
    element: HTMLElement;
  }
  const markers: MockMarkerShape[] = [];
  const popups: { html?: string }[] = [];

  class MockPopup {
    html?: string;
    constructor(public options?: { maxWidth?: string }) {
      popups.push(this);
    }
    setHTML(html: string) {
      this.html = html;
      return this;
    }
  }

  class MockMarker {
    popup?: MockPopup;
    element: HTMLElement;
    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
      markers.push(this);
    }
    setLngLat() {
      return this;
    }
    addTo(map: { getCanvasContainer?: () => HTMLElement }) {
      const host = map.getCanvasContainer?.() ?? document.querySelector('.map-container');
      host?.appendChild(this.element);
      return this;
    }
    setPopup(popup: MockPopup) {
      this.popup = popup;
      return this;
    }
  }

  class MockLngLatBounds {
    extend() {}
  }

  class MockMap {
    removed = false;
    constructor(public options: Record<string, unknown>) {}
    on() {}
    once() {}
    addControl() {}
    jumpTo() {}
    fitBounds() {}
    resize() {}
    remove() {
      this.removed = true;
    }
  }

  return {
    markers,
    popups,
    setWorkerUrl: () => {},
    Map: MockMap,
    Marker: MockMarker,
    Popup: MockPopup,
    LngLatBounds: MockLngLatBounds,
    NavigationControl: class {
      _zoomInButton = document.createElement('button');
      _zoomOutButton = document.createElement('button');
    },
    GlobeControl: class {},
  };
});

vi.mock('maplibre-gl', () => maplibregl);

const { markers, popups } = maplibregl;

const marker = (n: number) => ({
  lat: 54.16,
  lng: 15.39,
  html: `<div class="map-marker">${n}</div>`,
  label: `Stadt ${n}, Polen, ${n} Fotos`,
  popupHtml: `<div class="map-popup"><h3 class="map-popup__city">Stadt ${n}</h3></div>`,
});

beforeEach(() => {
  markers.length = 0;
  popups.length = 0;
});

afterEach(() => cleanup());

describe('GlobeMap app mode', () => {
  it('reports marker clicks and never builds a Popup', async () => {
    const onMarkerSelect = vi.fn();
    const { container } = render(
      <I18nProvider locale="de">
        <GlobeMap markers={[marker(1), marker(2), marker(3)]} onMarkerSelect={onMarkerSelect} />
      </I18nProvider>,
    );

    const els = await waitFor(() => {
      const found = container.querySelectorAll<HTMLElement>('.map-marker-wrapper');
      if (found.length < 3) throw new Error('markers not placed yet');
      return [...found];
    });

    expect(els[0].getAttribute('role')).toBe('button');

    fireEvent.click(els[2]);
    expect(onMarkerSelect).toHaveBeenCalledTimes(1);
    expect(onMarkerSelect).toHaveBeenCalledWith(2);

    // The sheet replaces the engine popup: none was ever constructed.
    expect(popups).toHaveLength(0);
  });

  it('is a keyboard tab stop that activates on Enter and Space', async () => {
    const onMarkerSelect = vi.fn();
    const { container } = render(
      <I18nProvider locale="de">
        <GlobeMap markers={[marker(1), marker(2)]} onMarkerSelect={onMarkerSelect} />
      </I18nProvider>,
    );

    const els = await waitFor(() => {
      const found = container.querySelectorAll<HTMLElement>('.map-marker-wrapper');
      if (found.length < 2) throw new Error('markers not placed yet');
      return [...found];
    });

    // A tab stop: MapLibre manages tabindex only for popup/draggable
    // markers, so app mode must set it itself.
    expect(els[0].tabIndex).toBe(0);

    // Key presses, not synthesized clicks — the wrapper carries role=button,
    // and a keyboard visitor gets Enter/Space activation for free with it.
    fireEvent.keyDown(els[1], { key: 'Enter' });
    expect(onMarkerSelect).toHaveBeenCalledTimes(1);
    expect(onMarkerSelect).toHaveBeenCalledWith(1);

    fireEvent.keyDown(els[0], { key: ' ' });
    expect(onMarkerSelect).toHaveBeenCalledTimes(2);
    expect(onMarkerSelect).toHaveBeenCalledWith(0);

    // Other keys do not select.
    fireEvent.keyDown(els[0], { key: 'ArrowLeft' });
    expect(onMarkerSelect).toHaveBeenCalledTimes(2);
  });

  it('keeps popups when no onMarkerSelect is given', async () => {
    const { container } = render(
      <I18nProvider locale="de">
        <GlobeMap markers={[marker(1)]} />
      </I18nProvider>,
    );

    await waitFor(() => expect(container.querySelectorAll('.map-marker-wrapper')).toHaveLength(1));
    expect(popups).toHaveLength(1);
    expect(popups[0].html).toContain('map-popup__city');
  });

  it('mounts in the fill style for the explore shell', () => {
    const { container } = render(
      <I18nProvider locale="de">
        <GlobeMap markers={[]} fill />
      </I18nProvider>,
    );
    expect(container.querySelector('.map-fill')).not.toBeNull();
    expect(container.querySelector('.map-container')).toBeNull();
  });
});
