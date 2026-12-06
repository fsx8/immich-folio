/**
 * /explore — the map app's home: the fullscreen map and nothing else (#945
 * fork). The shell renders the map, top bar and location sheet; this page
 * contributes no panel of its own.
 */

import { getServerDictionary } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return { title: getServerDictionary().explore.home };
}

export default function ExplorePage() {
  return null;
}
