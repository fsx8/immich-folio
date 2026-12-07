/**
 * (site) layout — the portfolio chrome for every gallery route: skip link,
 * header nav, main column, footer, plus the site-wide behaviours that ride
 * along (asset protection, analytics, scroll-to-top, dev toolbar).
 *
 * It lives one segment below the root layout because of what a root layout
 * is: shared by all routes, never re-rendered by client navigation. Chrome
 * keyed off request headers there froze with the request — loading /explore
 * directly and following its Home link stripped the header from home, and
 * entering Explore kept the old header above the map. Here the group wraps
 * exactly the routes that want the chrome; /explore, /gate and the fixed
 * bare routes simply live outside it.
 *
 * A site behind the password must not publish its shape: the gate is a page
 * (`app/gate/page.tsx`) that proxy.ts rewrites to, and a header listing
 * every subpage would give a locked site away — so the gate, the other
 * pages the proxy serves a locked site (UNGATED_PAGES in proxy.ts) and
 * /admin render bare, and the analytics tracker stays off (its own admin/
 * api exclusions aside, a gated visit is not a public page view to count).
 */

import { cookies, headers } from 'next/headers';
import { NavLink } from '@/components/NavLink';
import { SubpageNav } from '@/components/SubpageNav';
import { MobileNav } from '@/components/MobileNav';
import { ThemeToggle } from '@/components/ThemeToggle';
import { ScrollToTop } from '@/components/ScrollToTop';
import { Footer } from '@/components/Footer';
import { getConfigOrNull } from '@/lib/config';
import { isAdminPath } from '@/lib/admin/paths';
import { isInstallPath } from '@/lib/install';
import { isSiteUnlocked } from '@/lib/auth';
// DevToolbarLoader is a Client Component (ssr: false is only allowed there)
import { DevToolbarLoader } from '@/components/DevToolbarLoader';
import AssetProtection from '@/components/AssetProtection';
import AnalyticsTracker from '@/components/AnalyticsTracker';
import { resolveLocale, getDictionary } from '@/lib/i18n';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const config = getConfigOrNull();
  const requestHeaders = await headers();
  const pathname = requestHeaders.get('x-pathname');

  const isAdmin = isAdminPath(pathname);
  const cookieStore = await cookies();
  const siteGated =
    !isAdmin && !isInstallPath(pathname) && !isSiteUnlocked((name) => cookieStore.get(name)?.value);
  const t = getDictionary(resolveLocale(config?.lang));

  /*
   * Whether this render is the site-wide gate or a surface that renders
   * bare on purpose (/admin, the gate and the proxy's UNGATED_PAGES while
   * the site is locked). See the layout docstring for why these must not
   * carry the site header.
   */
  if (siteGated || isAdmin) {
    return <>{children}</>;
  }

  return (
    <>
      <a href="#main-content" className="skip-link">
        {t.nav.skipToContent}
      </a>
      <header className="header">
        <nav className="header__nav" aria-label={t.nav.mainNavAria}>
          {/* Brand wordmark — presets that show it pair it with the dot. */}
          <span className="header__wordmark" aria-hidden="true">
            {config?.siteTitle}
          </span>
          <MobileNav>
            <NavLink href="/">{t.nav.home}</NavLink>
            <SubpageNav />
          </MobileNav>
          <ThemeToggle />
        </nav>
      </header>
      <main id="main-content" tabIndex={-1} className="main">
        {children}
      </main>
      <Footer />
      {config?.scrollToTop && <ScrollToTop />}
      <AssetProtection
        disableRightClick={config?.protection?.disableRightClick}
        disableImageDrag={config?.protection?.disableImageDrag}
      />
      <AnalyticsTracker />
      {process.env.NODE_ENV === 'development' && <DevToolbarLoader />}
    </>
  );
}
