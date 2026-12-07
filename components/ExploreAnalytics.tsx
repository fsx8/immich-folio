'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * ExploreAnalytics — the /explore segment's view counter.
 *
 * AnalyticsTracker lives in the (site) layout, which /explore deliberately
 * sits outside (the chromeless map app must not carry the portfolio
 * header/footer, and a route group cannot be entered half-way). Without
 * this twin, direct loads and in-shell navigations of explore pages sent
 * no tracking request at all. Same exclusions, same endpoint.
 */
export default function ExploreAnalytics() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname || pathname.startsWith('/admin') || pathname.startsWith('/api')) return;

    fetch('/api/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathname }),
    }).catch(() => {
      // Ignore background tracking errors
    });
  }, [pathname]);

  return null;
}
