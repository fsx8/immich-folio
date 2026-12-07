/**
 * Explore layout — the persistent fullscreen map shell for the /explore
 * route group (#945 fork).
 *
 * Layouts keep their state across child navigations: this component mounts
 * ExploreShell (map, top bar, location sheet) once, and every album route
 * below renders as `children` into the shell's panel. Navigating map →
 * album → photo never tears down the engine — the globe does not rebuild
 * and the camera does not reset — and each push is a history entry, so the
 * browser's Back is "back to the map".
 *
 * This segment is reached only when config.explore is on: the root layout
 * drops the site chrome for /explore, and proxy.ts 404s the route otherwise.
 * `viewport-fit: cover` is the mobile fullscreen gesture — the map runs
 * under the notch and the shell pads by env(safe-area-inset-*).
 */

import type { Viewport } from 'next';
import { notFound } from 'next/navigation';
import { getConfig } from '@/lib/config';
import { ExploreShell } from '@/components/ExploreShell';
import ExploreAnalytics from '@/components/ExploreAnalytics';
import './explore.css';

export const dynamic = 'force-dynamic';

export const viewport: Viewport = {
  viewportFit: 'cover',
};

export const metadata = {
  robots: { index: false, follow: false },
};

export default async function ExploreLayout({ children }: { children: React.ReactNode }) {
  const config = getConfig();
  if (!config.explore) notFound();

  return (
    <div className="explore">
      {/* View tracking rides along: the (site) layout's AnalyticsTracker is
          chrome-bound and /explore is chrome-less, so the segment carries
          its own — same exclusions, same endpoint. */}
      <ExploreAnalytics />
      <ExploreShell tileConfig={config.mapTiles}>{children}</ExploreShell>
    </div>
  );
}
