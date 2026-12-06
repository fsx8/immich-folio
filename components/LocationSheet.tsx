'use client';

/**
 * LocationSheet — the app-style bottom sheet a marker click opens (#945
 * fork): cover photo, city heading, photo count and the location's albums.
 * Client state on the shell, no history entry — the map stays the base layer
 * and Back/Escape/swipe-down close it rather than leaving /explore.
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
  /** The album card's accessible name, and the sheet's own aria labels. */
  openLabel: string;
  closeLabel: string;
}

/**
 * The sheet's small screen height, as `dvh` with a fallback. It never covers
 * the whole map: the globe stays visible behind it, which is the look that
 * separates this from a modal.
 */
const SHEET_HEIGHT = 'min(60dvh, 480px)';

export function LocationSheet({ location, onClose, openLabel, closeLabel }: LocationSheetProps) {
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

  // Escape closes. The map behind stays interactive for pointer users, but a
  // keyboard user must be able to dismiss the layer they opened.
  useEffect(() => {
    if (!location) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [location, close]);

  // Focus lands on the close button when the sheet opens, and returns to the
  // marker layer when it closes.
  useEffect(() => {
    if (location) closeBtnRef.current?.focus();
  }, [location]);

  // Touch drag-to-dismiss: translate the sheet with the finger; past a
  // threshold the close fires. Pointer events only — the map behind never
  // sees this gesture.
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

  const shown = location ?? leaving;
  const isLeaving = !location && !!leaving;

  return (
    <section
      ref={sheetRef}
      className={`explore-sheet${shown ? ' explore-sheet--open' : ''}${isLeaving ? ' explore-sheet--leaving' : ''}`}
      style={{ height: shown ? SHEET_HEIGHT : undefined }}
      aria-hidden={!shown}
      {...(shown
        ? { role: 'dialog' as const, 'aria-modal': 'false', 'aria-label': t.explore.home }
        : {})}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      {shown && (
        <>
          <div className="explore-sheet__grabber" aria-hidden="true" />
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
