// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { I18nProvider } from '@/components/I18nProvider';
import { LeafletMap } from '@/components/LeafletMap';

/**
 * App-mode markers (#945 fork): with `onMarkerSelect`, a marker click
 * reports its index to the caller and the engine opens no popup of its own.
 * Without the hook the classic popup behaviour is byte-for-byte unchanged —
 * the /map page and journal blocks depend on it.
 *
 * Real engines, real DOM: Leaflet and MapLibre both place real marker
 * elements in jsdom (MapLibre mocked the way its own test mocks it).
 */

afterEach(() => cleanup());

const marker = (n: number) => ({
  lat: 54.16,
  lng: 15.39,
  html: `<div class="map-marker">${n}</div>`,
  label: `Stadt ${n}, Polen, ${n} Fotos`,
  popupHtml: `<div class="map-popup"><h3 class="map-popup__city">Stadt ${n}</h3></div>`,
});

describe('LeafletMap app mode', () => {
  it('reports marker clicks and opens no popup', async () => {
    const onMarkerSelect = vi.fn();
    const { container } = render(
      <I18nProvider locale="de">
        <LeafletMap markers={[marker(1), marker(2)]} onMarkerSelect={onMarkerSelect} />
      </I18nProvider>,
    );

    const icons = await waitFor(() => {
      const els = container.querySelectorAll<HTMLElement>('.leaflet-marker-icon');
      if (els.length < 2) throw new Error('markers not placed yet');
      return [...els];
    });

    // App mode announces the marker as activatable, as popups did.
    expect(icons[0].getAttribute('role')).toBe('button');

    fireEvent.click(icons[1]);
    expect(onMarkerSelect).toHaveBeenCalledTimes(1);
    expect(onMarkerSelect).toHaveBeenCalledWith(1);

    // No engine popup: clicking did not add popup markup.
    expect(container.querySelector('.leaflet-popup')).toBeNull();
    // And none of the marker's popupHtml reached the DOM anywhere.
    expect(container.innerHTML).not.toContain('map-popup__city');
  });

  it('activates on Enter via Leaflet keypress, without a popup', async () => {
    const onMarkerSelect = vi.fn();
    const { container } = render(
      <I18nProvider locale="de">
        <LeafletMap markers={[marker(1), marker(2)]} onMarkerSelect={onMarkerSelect} />
      </I18nProvider>,
    );

    const icons = await waitFor(() => {
      const els = container.querySelectorAll<HTMLElement>('.leaflet-marker-icon');
      if (els.length < 2) throw new Error('markers not placed yet');
      return [...els];
    });

    // Leaflet makes the icon focusable itself (options.keyboard); the app
    // must supply the Enter behaviour bindPopup would otherwise carry.
    expect(icons[0].tabIndex).toBe(0);

    // A real key press on the focused marker: browsers translate Enter on a
    // focused element into the legacy `keypress` DOM event, which Leaflet
    // forwards to the layer — the same event bindPopup answers to.
    icons[1].focus();
    fireEvent.keyPress(icons[1], { key: 'Enter', keyCode: 13, which: 13, charCode: 13 });
    expect(onMarkerSelect).toHaveBeenCalledTimes(1);
    expect(onMarkerSelect).toHaveBeenCalledWith(1);

    // Still no popup markup anywhere.
    expect(container.querySelector('.leaflet-popup')).toBeNull();

    // Space is not Enter: Leaflet's own popup contract answers Enter only.
    fireEvent.keyPress(icons[1], { key: ' ', keyCode: 32, which: 32, charCode: 32 });
    expect(onMarkerSelect).toHaveBeenCalledTimes(1);
  });

  it('keeps the classic popup when no onMarkerSelect is given', async () => {
    const { container } = render(
      <I18nProvider locale="de">
        <LeafletMap markers={[marker(1)]} />
      </I18nProvider>,
    );

    const icon = await waitFor(() => {
      const el = container.querySelector<HTMLElement>('.leaflet-marker-icon');
      if (!el) throw new Error('marker not placed yet');
      return el;
    });

    fireEvent.click(icon);
    const popup = container.querySelector('.leaflet-popup');
    expect(popup).not.toBeNull();
    expect(container.innerHTML).toContain('map-popup__city');
  });

  it('mounts in the fill style for the explore shell', () => {
    const { container } = render(
      <I18nProvider locale="de">
        <LeafletMap markers={[]} fill />
      </I18nProvider>,
    );
    expect(container.querySelector('.map-fill')).not.toBeNull();
    expect(container.querySelector('.map-container')).toBeNull();
  });
});
