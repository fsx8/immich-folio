'use client';

/**
 * LocationSheet — the app-style bottom sheet a marker click opens (#945
 * fork): cover photo, city heading, photo count and the location's albums.
 * Client state on the shell, no history entry — the map stays the base layer
 * and Back/Escape/swipe-down close it rather than leaving /explore.
 *
 * While an album panel is up (suppressed) the sheet is fully out of the way:
 * not rendered, no Escape listener — the panel owns the layer.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDictionary } from './I18nProvider';

/** What a marker click hands the shell — one /api/map location. */
export interface SelectedLocation {
  id: string;
  city: string;
  country: string;
  photoCount: number;
  coverUrl: string;
  albums: { name: string; url: string }[];
}

interface LocationSheetProps {
  location: SelectedLocation | null;
  onClose: () => void;
  /** True while an album panel owns the layer; the sheet renders nothing. */
  suppressed?: boolean;
  /**
   * The dialog's accessible name — the location it is about (city, or the
   * country when there is no city), not a generic "Map".
   */
  locationName?: string;
  /** The album card's CTA text. */
  openLabel: string;
  closeLabel: string;
}

/**
 * The sheet's small screen height, as `dvh` with a fallback. It never covers
 * the whole map: the globe stays visible behind it, which is the look that
 * separates this from a modal.
 */
const SHEET_HEIGHT = 'min(60dvh, 480px)';

export function LocationSheet({
  location,
  onClose,
  suppressed = false,
  locationName,
  openLabel,
  closeLabel,
}: LocationSheetProps) {
  const t = useDictionary();
  // Rendered while the close animation plays; null when fully closed.
  const [leaving, setLeaving] = useState<SelectedLocation | null>(null);
  const dragStateRef = useRef<{ startY: number; delta: number } | null>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setLeaving(location);
    onClose();
  }, [location, onClose]);

  const shown = location ?? leaving;
  const isLeaving = !location && !!leaving;

  // The leaving frame leaves: `leaving` is cleared when the exit finishes.
  // transitionend never fires without a transition (reduced motion and other
  // no-transition setups), so the timeout is the same one the close
  // animation would have run on — whichever signals first wins, and the
  // guard keeps an earlier exit's completion from hiding a sheet that has
  // already been re-opened. Without this the dismissed sheet stayed in the
  // DOM forever: aria-hidden="false", a dialog role and focusable album
  // links an offscreen frame kept in the tab order.
  useEffect(() => {
    if (!isLeaving) return;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      // An earlier exit must not clear a sheet opened since — only retire
      // the leaving frame when no new location has taken the layer.
      setLeaving((current) => (current && !location ? null : current));
    };
    // Only the sheet's own transform ending means the exit finished: child
    // transitions (an album card's border-color hover, say) bubble up too
    // and would retire the sheet mid-slide.
    const onEnd = (e: TransitionEvent) => {
      if (e.target === sheetRef.current && e.propertyName === 'transform') finish();
    };
    const el = sheetRef.current;
    el?.addEventListener('transitionend', onEnd);
    const timer = window.setTimeout(finish, 300);
    return () => {
      el?.removeEventListener('transitionend', onEnd);
      window.clearTimeout(timer);
    };
  }, [isLeaving, location]);

  // Move focus into the sheet on a real open transition (closed → open,
  // after mount). Focus *restoration* is the shell's job — it knows the
  // opener and restores after this component's DOM has settled. A plain
  // mount with the sheet already open moves no focus at all.
  const wasOpenRef = useRef<boolean | null>(null);
  useEffect(() => {
    // null = initial mount: record the state, move no focus.
    if (wasOpenRef.current === null) {
      wasOpenRef.current = !!location;
      return;
    }
    if (location && !wasOpenRef.current) {
      closeBtnRef.current?.focus();
    }
    wasOpenRef.current = !!location;
  }, [location]);

  // Escape closes. The map behind stays interactive for pointer users, but a
  // keyboard user must be able to dismiss the layer they opened. Not bound
  // while suppressed — the album panel owns the layer then.
  useEffect(() => {
    if (!location || suppressed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [location, suppressed, close]);

  // Touch drag-to-dismiss: translate the sheet with the finger; past a
  // threshold the close fires. The gesture lives on the grabber strip only
  // (touch-action: none there) so dragging sheet content scrolls the content
  // instead of fighting the dismiss.
  const onTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    dragStateRef.current = { startY: touch.clientY, delta: 0 };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const state = dragStateRef.current;
    if (!state) return;
    const touch = e.touches[0];
    state.delta = Math.max(0, touch.clientY - state.startY);
    if (sheetRef.current) {
      sheetRef.current.style.transform = `translateY(${state.delta}px)`;
      sheetRef.current.style.transition = 'none';
    }
  };
  const onTouchEnd = () => {
    const state = dragStateRef.current;
    dragStateRef.current = null;
    if (!state) return;
    if (sheetRef.current) {
      sheetRef.current.style.transform = '';
      sheetRef.current.style.transition = '';
    }
    if (state.delta > 80) close();
  };

  if (suppressed) return null;

  return (
    <section
      ref={sheetRef}
      className={`explore-sheet${shown ? ' explore-sheet--open' : ''}${isLeaving ? ' explore-sheet--leaving' : ''}`}
      style={{ height: shown ? SHEET_HEIGHT : undefined }}
      // Hidden while leaving too: the frame exists only to paint the exit,
      // and inert (below) plus aria-hidden keep its links out of the tab
      // order and the a11y tree while it does.
      aria-hidden={!shown || isLeaving}
      // While leaving, the offscreen sheet keeps its focusable links out of
      // the tab order and out of the accessibility tree — inert, so the map
      // behind stays interactive and no focus trap is needed.
      {...(isLeaving ? ({ inert: true } as React.HTMLAttributes<HTMLElement>) : {})}
      {...(shown
        ? {
            role: 'dialog' as const,
            'aria-modal': 'false',
            'aria-label': locationName ?? t.explore.home,
          }
        : {})}
    >
      {shown && (
        <>
          <div
            className="explore-sheet__grabber"
            aria-hidden="true"
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
          />
          <button
            ref={closeBtnRef}
            type="button"
            className="explore-sheet__close"
            onClick={close}
            aria-label={closeLabel}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
          {/* The cover mirrors the /map popup's plain <img>: /api/image URLs are
              dynamic per viewer, which next/image would have to allow for. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={shown.coverUrl}
            alt=""
            className="explore-sheet__cover"
            loading="lazy"
            decoding="async"
          />
          <div className="explore-sheet__body">
            <h2 className="explore-sheet__city">{shown.city || shown.country}</h2>
            {shown.city && <p className="explore-sheet__country">{shown.country}</p>}
            <p className="explore-sheet__count">{t.common.photos(shown.photoCount)}</p>
            <div className="explore-sheet__albums">
              {shown.albums.map((album: SelectedLocation['albums'][number]) => (
                // The album route under /explore. Client-side navigation:
                // the shell (and the globe with it) stays mounted, the album
                // panel slides in above the map, and this push is the history
                // entry the Back button consumes.
                <Link
                  key={album.url}
                  href={`/explore${album.url}`}
                  className="explore-sheet__album"
                >
                  <span className="explore-sheet__album-name">{album.name}</span>
                  <span className="explore-sheet__album-cta">{openLabel} →</span>
                </Link>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
