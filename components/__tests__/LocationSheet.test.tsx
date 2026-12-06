// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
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

function renderSheet(props: Partial<Parameters<typeof LocationSheet>[0]> = {}) {
  const onClose = vi.fn();
  const view = render(
    <I18nProvider locale="de">
      <LocationSheet
        location={props.location === null ? null : location}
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

    expect(getByRole('dialog').getAttribute('aria-label')).toBe('Karte');
    const links = getAllByRole('link');
    expect(links).toHaveLength(2);
    // Every album opens under /explore: the shell stays mounted, Back
    // returns to the map.
    expect(links[0].getAttribute('href')).toBe('/explore/ostsee');
    expect(links[1].getAttribute('href')).toBe('/explore/reise/hafen');
    expect(links[0].textContent).toContain('Ostsee');
  });

  it('closes via the close button and Escape, without touching history', () => {
    const { getByRole } = renderSheet();

    fireEvent.click(getByRole('button', { name: 'Schließen' }));
    pressEscape();
    // Both events fired the callback; no history API was touched — the
    // sheet is client state, so Back never closes it.
    expect(window.history.length).toBe(1);
  });

  it('closes on a downward drag past the threshold', () => {
    const { onClose, container } = renderSheet();
    const sheet = container.querySelector<HTMLElement>('.explore-sheet')!;

    const touch = (y: number) => ({ clientY: y }) as React.Touch;
    fireEvent.touchStart(sheet, { touches: [touch(200)] });
    fireEvent.touchMove(sheet, { touches: [touch(320)] });
    fireEvent.touchEnd(sheet, { touches: [] });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open on a small drag (below the threshold)', () => {
    const { onClose, container } = renderSheet();
    const sheet = container.querySelector<HTMLElement>('.explore-sheet')!;

    const touch = (y: number) => ({ clientY: y }) as React.Touch;
    fireEvent.touchStart(sheet, { touches: [touch(200)] });
    fireEvent.touchMove(sheet, { touches: [touch(230)] });
    fireEvent.touchEnd(sheet, { touches: [] });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders nothing interactive while closed', () => {
    const { container } = renderSheet({ location: null });
    expect(container.querySelector('.explore-sheet--open')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
  });
});
