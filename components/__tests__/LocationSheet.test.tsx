// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useEffect, useRef, useState } from 'react';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { I18nProvider } from '@/components/I18nProvider';
import { LocationSheet } from '@/components/LocationSheet';

/**
 * The location sheet (#945 fork): the marker's bottom sheet renders the
 * location's albums as /explore links, Escape and the close button dismiss
 * it without touching history, and drag-to-dismiss fires past the
 * threshold.
 */

const pressEscape = () => fireEvent.keyDown(window, { key: 'Escape' });

const location = {
  id: 'Gdańsk|Polen',
  city: 'Gdańsk',
  country: 'Polen',
  photoCount: 12,
  coverUrl: '/api/image/cover?size=small',
  albums: [
    { name: 'Ostsee', url: '/ostsee' },
    { name: 'Hafen', url: '/reise/hafen' },
  ],
};

function renderSheet(
  props: Partial<Parameters<typeof LocationSheet>[0]> & { location?: unknown } = {},
) {
  const onClose = vi.fn();
  const view = render(
    <I18nProvider locale="de">
      <LocationSheet
        location={props.location === null ? null : location}
        locationName={location.city}
        onClose={onClose}
        openLabel="Album ansehen"
        closeLabel="Schließen"
        {...props}
      />
    </I18nProvider>,
  );
  return { onClose, ...view };
}

describe('LocationSheet', () => {
  afterEach(() => cleanup());

  it('renders the location with its albums as /explore links', () => {
    const { getByRole, getAllByRole } = renderSheet();

    // The dialog is named for the location it is about, not generically.
    expect(getByRole('dialog').getAttribute('aria-label')).toBe('Gdańsk');
    const links = getAllByRole('link');
    expect(links).toHaveLength(2);
    // Every album opens under /explore: the shell stays mounted, Back
    // returns to the map.
    expect(links[0].getAttribute('href')).toBe('/explore/ostsee');
    expect(links[1].getAttribute('href')).toBe('/explore/reise/hafen');
    expect(links[0].textContent).toContain('Ostsee');
  });

  it('moves focus into the sheet on open; the shell restores it on close', () => {
    // A stateful stand-in for ExploreShell's contract: record the opener at
    // select time, restore it in an effect after close (not synchronously —
    // the sheet's leaving-state re-render resets focus after a synchronous
    // restore).
    function Harness() {
      const [open, setOpen] = useState(false);
      const openerRef = useRef<HTMLElement | null>(null);
      const wasOpenRef = useRef(false);
      useEffect(() => {
        if (!open && wasOpenRef.current) openerRef.current?.focus?.();
        wasOpenRef.current = open;
      }, [open]);
      return (
        <I18nProvider locale="de">
          <button
            type="button"
            data-testid="opener"
            onClick={() => {
              openerRef.current = document.activeElement as HTMLElement | null;
              setOpen(true);
            }}
          >
            opener
          </button>
          <LocationSheet
            location={open ? location : null}
            locationName={location.city}
            onClose={() => setOpen(false)}
            openLabel="Album ansehen"
            closeLabel="Schließen"
          />
        </I18nProvider>
      );
    }

    const { getByTestId, getByRole } = render(<Harness />);

    // Keyboard flow: Tab to the marker, press Enter. The marker is the
    // activeElement at select time — exactly what the shell records.
    const opener = getByTestId('opener');
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(getByRole('button', { name: 'Schließen' }));

    // Close: focus restored to the opener — no drop to <body>.
    fireEvent.click(getByRole('button', { name: 'Schließen' }));
    expect(document.activeElement).toBe(opener);
  });

  it('does not steal focus when mounted with the sheet already open', () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();

    // A plain mount (no open transition) must not yank focus.
    const { getByRole } = renderSheet();
    expect(document.activeElement).toBe(opener);
    expect(getByRole('dialog')).not.toBeNull();
    opener.remove();
  });

  it('closes via Escape without touching history', () => {
    const { onClose } = renderSheet();

    pressEscape();
    expect(onClose).toHaveBeenCalled();
    // No history API was touched — the sheet is client state, so Back
    // never closes it.
    expect(window.history.length).toBe(1);
  });

  /**
   * The shell's contract: the sheet keeps its content while the close
   * animation plays (leaving), and the shell nulls `location` right away.
   * renderSheet alone cannot model that — its onClose is a bare spy — so
   * these tests render against a location that actually flips.
   */
  function renderLifecycle() {
    const onClose = vi.fn();
    const ui = (loc: typeof location | null) => (
      <I18nProvider locale="de">
        <LocationSheet
          location={loc}
          locationName={location.city}
          onClose={onClose}
          openLabel="Album ansehen"
          closeLabel="Schließen"
        />
      </I18nProvider>
    );
    const view = render(ui(location));
    return { ...view, rerender: (loc: typeof location | null) => view.rerender(ui(loc)) };
  }

  it('retires the dismissed sheet once the exit ends', () => {
    const { container, rerender } = renderLifecycle();

    pressEscape();
    rerender(null);

    // During the exit the frame keeps the sheet painted, but inert: its
    // links leave the tab order and the dialog leaves the a11y tree.
    const leaving = container.querySelector<HTMLElement>('.explore-sheet')!;
    expect(leaving.getAttribute('inert')).toBe('');
    expect(leaving.getAttribute('aria-hidden')).toBe('true');
    expect(leaving.getAttribute('role')).toBe('dialog');

    // A child's own transition (an album card's border-color hover bubbles
    // up) must not retire the sheet mid-slide.
    fireEvent.transitionEnd(leaving.querySelector('.explore-sheet__album')!, {
      propertyName: 'border-color',
    });
    expect(leaving.getAttribute('inert')).toBe('');

    // The exit's transform completes; nothing dialog-shaped remains.
    fireEvent.transitionEnd(leaving, { propertyName: 'transform' });
    const gone = container.querySelector('.explore-sheet')!;
    expect(gone.getAttribute('inert')).toBeNull();
    expect(gone.getAttribute('role')).toBeNull();
    expect(gone.getAttribute('aria-hidden')).toBe('true');
  });

  it('retires the dismissed sheet on a timeout when no transitionend fires', () => {
    // Reduced motion (or any no-transition setup) never sends
    // transitionend — the completion timeout is what ends the exit.
    vi.useFakeTimers();
    try {
      const { container, rerender } = renderLifecycle();

      pressEscape();
      rerender(null);
      expect(container.querySelector('.explore-sheet')!.getAttribute('inert')).toBe('');

      act(() => {
        vi.advanceTimersByTime(300);
      });
      const gone = container.querySelector('.explore-sheet')!;
      expect(gone.getAttribute('inert')).toBeNull();
      expect(gone.getAttribute('role')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a re-opened sheet when a stale exit completion arrives', () => {
    const { container, rerender } = renderLifecycle();

    pressEscape();
    rerender(null);
    // The visitor taps another marker before the exit finished.
    rerender(location);

    // The late completion signal from the earlier exit must not disturb
    // the sheet now open: it stays a real, interactive dialog.
    fireEvent.transitionEnd(container.querySelector('.explore-sheet')!, {
      propertyName: 'transform',
    });
    const sheet = container.querySelector('.explore-sheet')!;
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(sheet.getAttribute('inert')).toBeNull();
    expect(sheet.getAttribute('aria-hidden')).toBe('false');
  });

  it('is fully absent while suppressed (album panel owns the layer)', () => {
    const { container } = renderSheet({ suppressed: true });
    expect(container.querySelector('.explore-sheet')).toBeNull();
  });

  it('does not close on Escape while suppressed', () => {
    const { onClose } = renderSheet({ suppressed: true });
    pressEscape();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a downward drag past the threshold (gesture lives on the grabber)', () => {
    const { onClose, container } = renderSheet();
    const grabber = container.querySelector<HTMLElement>('.explore-sheet__grabber')!;

    const touch = (y: number) => ({ clientY: y }) as React.Touch;
    fireEvent.touchStart(grabber, { touches: [touch(200)] });
    fireEvent.touchMove(grabber, { touches: [touch(320)] });
    fireEvent.touchEnd(grabber, { touches: [] });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open on a small drag (below the threshold)', () => {
    const { onClose, container } = renderSheet();
    const grabber = container.querySelector<HTMLElement>('.explore-sheet__grabber')!;

    const touch = (y: number) => ({ clientY: y }) as React.Touch;
    fireEvent.touchStart(grabber, { touches: [touch(200)] });
    fireEvent.touchMove(grabber, { touches: [touch(230)] });
    fireEvent.touchEnd(grabber, { touches: [] });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders nothing interactive while closed', () => {
    const { container } = renderSheet({ location: null });
    expect(container.querySelector('.explore-sheet--open')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
  });
});
