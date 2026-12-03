"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useAppShellState } from "@/components/app-shell-state";
import { useFinancePermissions } from "@/components/finance/finance-permission-provider";
import { useLocale } from "@/components/locale-provider";
import { normalizeSavedPages, recordRecentPage, resolveHistoryPage, type NavigationIcon, type SavedPage } from "@/lib/navigation-history";
import { navigationGroupIsExpanded, navigationItemIsActive, routeIsActive } from "@/lib/navigation-matching";
import { filterNavigationGroups, isNavigationHrefAccessible, workspaceNavigation, type EffectiveNavigationAccess, type NavigationItem } from "@/lib/workspace-navigation";

const favoritesStorageKey = (userKey: string) => `babe:favorites:v1:${userKey}`;
const recentStorageKey = (userKey: string) => `babe:recent:v1:${userKey}`;
const maxRecentPages = 3;

function readStorageValue(key: string, description: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
  } catch (error) {
    console.error(`Could not read ${description} from local storage.`, error);
    return [];
  }
}

function writeStorageValue(key: string, value: unknown, description: string) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Could not save ${description} to local storage.`, error);
  }
}

function storageUserKey(value: string) {
  let hash = 2166136261;
  for (const character of value.trim().toLowerCase()) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

const iconPaths: Record<string, ReactNode> = {
  dashboard: <><rect x="3" y="3" width="6" height="6" rx="1" /><rect x="11" y="3" width="6" height="6" rx="1" /><rect x="3" y="11" width="6" height="6" rx="1" /><rect x="11" y="11" width="6" height="6" rx="1" /></>,
  clients: <><circle cx="7" cy="7" r="3" /><path d="M2.5 17c.4-2.7 2-4 4.5-4s4.1 1.3 4.5 4M13 4.5a3 3 0 0 1 0 5.8m1 2.7c2.1.4 3.2 1.7 3.5 4" /></>,
  contentPlanner: <><rect x="3" y="4" width="14" height="13" rx="2" /><path d="M6 8h8M6 11h5m-5 3h7" /></>,
  approvalCenter: <><circle cx="10" cy="10" r="7" /><path d="m6.5 10 2.2 2.2 4.8-4.8" /></>,
  performance: <><path d="M3 16.5h14" /><path d="M5 14V9h2v5m3 0V5h2v9m3 0V7h2v7" /></>,
  reports: <><path d="M5 2.5h7l4 4V17H5z" /><path d="M12 2.5v4h4M7.5 10h6m-6 3h2m2 0h2" /></>,
  documents: <><path d="M3 6h5l1.5 2H17v8H3z" /><path d="M3 8h14" /></>,
  operations: <><rect x="3" y="5" width="14" height="12" rx="2" /><path d="M7 3v4m6-4v4M3 9h14m-9 4 2 2 4-4" /></>,
  studio: <><path d="M3 9.5 10 4l7 5.5V17H3z" /><path d="M7.5 17v-5h5v5M3 9.5h14" /></>,
  planner: <><rect x="3" y="5" width="14" height="12" rx="2" /><path d="M7 3v4m6-4v4M3 9h14m-9 4 2 2 4-4" /></>,
  creative: <><path d="M4 4h12v12H4z" /><path d="m7 12 2-2 1.7 1.5L14 8" /><path d="M7 7h.01M7 14h6" /></>,
  growth: <><path d="M3 16.5h14" /><path d="M5 14V9h2v5m3 0V5h2v9m3 0V7h2v7" /></>,
  finance: <><rect x="3" y="5" width="14" height="11" rx="2" /><path d="M3 9h14M7 13h3" /><path d="M6 3v2m8-2v2" /></>,
  packages: <><path d="m3 7 7-3 7 3v7l-7 3-7-3z" /><path d="m3 7 7 3 7-3M10 10v7" /></>,
  resources: <><path d="M3 6h5l1.5 2H17v8H3z" /><path d="M3 8h14" /></>,
  settings: <><circle cx="10" cy="10" r="3" /><path d="m10 2 .7 1.8 1.8.7 1.8-.7 1.4 1.4-.7 1.8.7 1.8 1.8.7v2l-1.8.7-.7 1.8.7 1.8-1.4 1.4-1.8-.7-1.8.7L10 18l-.7-1.8-1.8-.7-1.8.7-1.4-1.4.7-1.8-.7-1.8-1.8-.7v-2l1.8-.7.7-1.8-.7-1.8 1.4-1.4 1.8.7 1.8-.7z" /></>,
  leader: <><path d="M3 16h14M5 13l3-3 2 2 5-6"/><circle cx="5" cy="13" r="1"/><circle cx="8" cy="10" r="1"/><circle cx="10" cy="12" r="1"/><circle cx="15" cy="6" r="1"/></>,
};

function NavIcon({ name }: { name: string }) {
  return <svg className="nav-icon" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">{iconPaths[name]}</svg>;
}

function itemIsActive(pathname: string, item: Pick<NavigationItem, "href" | "exact" | "matchPaths" | "excludePaths">) {
  return navigationItemIsActive(pathname, item);
}

function PageMemoryIcon({ kind, icon }: { kind: "favorite" | "recent"; icon?: NavigationIcon }) {
  return kind === "favorite"
    ? <svg className="sidebar-memory-icon sidebar-memory-icon-favorite" aria-hidden="true" viewBox="0 0 20 20"><path d="m10 2.7 2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7L10 2.7Z" /></svg>
    : icon ? <svg className="sidebar-memory-icon sidebar-memory-icon-recent" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">{iconPaths[icon]}</svg>
    : <svg className="sidebar-memory-icon sidebar-memory-icon-recent" aria-hidden="true" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7" /><path d="M10 5.8v4.5l3 1.8" /></svg>;
}

export function SidebarNavigation({ userKey, pageTitle }: { userKey: string; pageTitle: string }) {
  const pathname = usePathname();
  const isLeaderRoute = pathname === "/leader" || pathname.startsWith("/leader/");
  const { collapsed, setCollapsed } = useAppShellState();
  const { t } = useLocale();
  const { snapshot } = useFinancePermissions();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [intentPrefetchHref, setIntentPrefetchHref] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<SavedPage[]>([]);
  const [recentPages, setRecentPages] = useState<SavedPage[]>([]);
  const access: EffectiveNavigationAccess = {
    permissions: snapshot.status === "ready" ? snapshot.permissions : [],
    role: snapshot.status === "ready" ? snapshot.role ?? undefined : undefined,
    leaderHub: snapshot.status === "ready" && snapshot.leaderHub,
    features: snapshot.status === "ready" ? snapshot.features : {},
  };
  const navigationGroups = filterNavigationGroups(workspaceNavigation, access);
  const visibleFavorites = favorites.filter(page => isNavigationHrefAccessible(page.href, access));
  const visibleRecentPages = recentPages.filter(page => isNavigationHrefAccessible(page.href, access));
  const showLabels = !collapsed || mobileOpen;
  const collapsedMemory = collapsed && !mobileOpen;
  const currentGroup = navigationGroups.find(group => group.items.some(item => itemIsActive(pathname, item)));
  const [openGroup, setOpenGroup] = useState<string | null>(currentGroup?.id ?? null);
  const drawerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const currentPage = resolveHistoryPage(pathname, pageTitle);
  const normalizedUserKey = storageUserKey(userKey) || "workspace";

  useEffect(() => {
    const savedFavorites = readStorageValue(favoritesStorageKey(normalizedUserKey), "sidebar favorites");
    const savedRecent = readStorageValue(recentStorageKey(normalizedUserKey), "recent page history");
    setFavorites(normalizeSavedPages(savedFavorites));
    const nextRecent = recordRecentPage(savedRecent, pathname, Date.now(), maxRecentPages, pageTitle);
    setRecentPages(nextRecent);
    writeStorageValue(recentStorageKey(normalizedUserKey), nextRecent, "recent page history");
  }, [currentPage?.href, currentPage?.label, normalizedUserKey, pageTitle, pathname]);

  function toggleCurrentFavorite() {
    if (!currentPage) return;
    setFavorites(previous => {
      const currentHref = currentPage.href;
      const exists = previous.some(page => page.href === currentHref);
      const next = exists ? previous.filter(page => page.href !== currentHref) : [...previous, { href: currentHref, label: currentPage.label }];
      writeStorageValue(favoritesStorageKey(normalizedUserKey), next, "sidebar favorites");
      return next;
    });
  }

  function removeFavorite(href: string) {
    setFavorites(previous => {
      const next = previous.filter(page => page.href !== href);
      writeStorageValue(favoritesStorageKey(normalizedUserKey), next, "sidebar favorites");
      return next;
    });
  }

  useEffect(() => {
    const matchedGroup = navigationGroups.find(group => group.items.some(item => itemIsActive(pathname, item)));
    if (matchedGroup) setOpenGroup(matchedGroup.id);
    setMobileOpen(false);
  }, [pathname, currentGroup?.id]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const scrollRegions = [...document.querySelectorAll<HTMLElement>(".main-area > .page-content")];
    const previousRegionOverflow = scrollRegions.map(region => region.style.overflow);
    const inertedSiblings: { element: HTMLElement; wasInert: boolean }[] = [];
    let branch = drawerRef.current;
    while (branch?.parentElement) {
      const parent = branch.parentElement;
      for (const sibling of parent.children) {
        if (sibling instanceof HTMLElement && sibling !== branch && !sibling.classList.contains("mobile-scrim")) {
          inertedSiblings.push({ element: sibling, wasInert: sibling.inert });
          sibling.inert = true;
        }
      }
      if (parent === document.body) break;
      branch = parent;
    }

    document.body.style.overflow = "hidden";
    scrollRegions.forEach(region => { region.style.overflow = "hidden"; });
    const getFocusable = () => [...(drawerRef.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), summary, [tabindex]:not([tabindex='-1'])") ?? [])]
      .filter(element => !element.closest("[hidden], [inert], [aria-hidden='true']") && element.getClientRects().length > 0 && window.getComputedStyle(element).visibility !== "hidden");
    const focusable = getFocusable();
    (focusable.find(element => element.classList.contains("brand-lockup")) ?? focusable[0])?.focus({ preventScroll: true });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!focusable.length) {
        event.preventDefault();
        drawerRef.current.focus();
      } else if (!drawerRef.current.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      scrollRegions.forEach((region, index) => { region.style.overflow = previousRegionOverflow[index]; });
      inertedSiblings.forEach(({ element, wasInert }) => { element.inert = wasInert; });
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [mobileOpen]);

  function closeMobileNavigation() {
    setMobileOpen(false);
    menuButtonRef.current?.focus();
  }

  return <>
    <button ref={menuButtonRef} className={`mobile-menu${isLeaderRoute ? " mobile-menu-leader-context" : ""}`} type="button" aria-label={t("Buka menu navigasi")} aria-expanded={mobileOpen} aria-controls="primary-navigation" onClick={() => setMobileOpen(true)}>
      <span className="mobile-menu-lines" aria-hidden="true"><i /><i /><i /></span>
      <span>{t("Menu")}</span>
    </button>
    {mobileOpen && <button type="button" className="mobile-scrim" aria-label={t("Tutup menu navigasi")} onClick={closeMobileNavigation} />}

    <aside ref={drawerRef} id="primary-navigation" className={`sidebar${isLeaderRoute ? " sidebar-leader-context" : ""}${collapsed && !mobileOpen ? " sidebar-collapsed" : ""}${mobileOpen ? " sidebar-mobile-open" : ""}`} aria-label={t("Navigasi utama")} aria-modal={mobileOpen || undefined} role={mobileOpen ? "dialog" : undefined}>
      <div className="brand-row">
        <Link href="/dashboard" className="brand-lockup" aria-label={t("Beranda BABE Content Studio")} onClick={closeMobileNavigation}>
          {showLabels
            ? <Image className="brand-lockup-logo" src="/images/babe-agency-primary.png" alt="" width={1280} height={720} sizes="196px" priority />
            : <Image className="brand-lockup-mark" src="/images/babe-agency-monogram.png" alt="" width={768} height={768} sizes="44px" priority />}
        </Link>
        <button className="collapse-button" type="button" aria-label={collapsed ? t("Perluas menu samping") : t("Ciutkan menu samping")} aria-pressed={collapsed} onClick={() => setCollapsed(!collapsed)}>
          <span aria-hidden="true">{collapsed ? "›" : "‹"}</span>
        </button>
        <button className="mobile-drawer-close" type="button" aria-label={t("Tutup menu navigasi")} onClick={closeMobileNavigation}>{t("Tutup")}</button>
      </div>

      <div className="sidebar-scroll-region">
      <nav className="side-nav" aria-label={t("Menu utama")}>
        {navigationGroups.map(group => {
          const expanded = navigationGroupIsExpanded(group.id, openGroup);
          const submenuId = `navigation-${group.id}`;
          if (group.direct) {
            const item = group.items[0];
            const active = itemIsActive(pathname, item);
            return <Link key={item.href} href={item.href} prefetch={intentPrefetchHref === item.href} className={`nav-link${active ? " nav-active" : ""}`} aria-current={active ? "page" : undefined} title={!showLabels ? t(item.label) : undefined} onMouseEnter={() => setIntentPrefetchHref(item.href)} onFocus={() => setIntentPrefetchHref(item.href)} onClick={closeMobileNavigation}>
              <span className="nav-glyph"><NavIcon name={group.icon} /></span>
              {showLabels && <span>{t(item.label)}</span>}
            </Link>;
          }
          return <section className="nav-group" key={group.id}>
            <button type="button" className={`nav-group-trigger${currentGroup?.id === group.id ? " nav-group-current" : ""}`} aria-label={t(group.label)} aria-expanded={showLabels && expanded} aria-controls={submenuId} title={!showLabels ? t(group.label) : undefined} onClick={() => {
              const opening = !showLabels || !expanded;
              if (!showLabels) {
                setCollapsed(false);
                setOpenGroup(group.id);
              } else {
                setOpenGroup(expanded ? null : group.id);
              }
            }}>
              <span className="nav-glyph"><NavIcon name={group.icon} /></span>
              {showLabels && <><span>{t(group.label)}</span><span className={`nav-chevron${expanded ? " nav-chevron-open" : ""}`} aria-hidden="true" /></>}
            </button>
            <div className="nav-subitems" id={submenuId} hidden={!expanded || !showLabels}>
              {group.items.map(item => {
                if (item.children) {
                  const parentActive = routeIsActive(pathname, item.href);
                  return <div className="nav-parent-item" key={item.label}>
                    {item.labelOnly ? <span className="nav-subitem nav-parent-link">{t(item.label)}</span> : <Link href={item.href} prefetch={false} className={`nav-subitem nav-parent-link${parentActive ? " nav-parent-active" : ""}`} aria-current={pathname === item.href ? "page" : undefined} onClick={closeMobileNavigation}>{t(item.label)}</Link>}
                    <div className="nav-nested-items">{item.children.map(child => {
                      const active = child.href === item.href ? pathname === child.href || /^\/content\/[0-9a-f-]{36}$/.test(pathname) : routeIsActive(pathname, child.href);
                      return <Link key={child.href} href={child.href} prefetch={false} className={`nav-subitem nav-nested-link${active ? " nav-subitem-active" : ""}`} aria-current={active ? "page" : undefined} onClick={closeMobileNavigation}>{t(child.label)}</Link>;
                    })}</div>
                  </div>;
                }
                const active = itemIsActive(pathname, item);
                return <Link key={item.href} href={item.href} prefetch={false} className={`nav-subitem${active ? " nav-subitem-active" : ""}`} aria-current={active ? "page" : undefined} onClick={closeMobileNavigation}>{t(item.label)}</Link>;
              })}
            </div>
          </section>;
        })}
      </nav>

      {(showLabels || collapsedMemory) && <section className={`sidebar-page-memory${collapsedMemory ? " sidebar-page-memory-collapsed" : ""}`} aria-label={t("Halaman pribadi")}>
        {currentPage && isNavigationHrefAccessible(currentPage.href, access) && <button className="sidebar-favorite-current" type="button" aria-pressed={visibleFavorites.some(page => page.href === currentPage.href)} aria-label={visibleFavorites.some(page => page.href === currentPage.href) ? t("Hapus dari Favorit") : t("Tambahkan ke Favorit")} title={visibleFavorites.some(page => page.href === currentPage.href) ? t("Hapus dari Favorit") : t("Tambahkan ke Favorit")} onClick={toggleCurrentFavorite}>
          <PageMemoryIcon kind="favorite" />
          {showLabels && (visibleFavorites.some(page => page.href === currentPage.href) ? t("Hapus dari Favorit") : t("Tambahkan ke Favorit"))}
        </button>}
        {visibleFavorites.length > 0 && <div className="sidebar-memory-group">
          <h2>{t("Favorit")}</h2>
          <ul>{visibleFavorites.map(page => <li key={page.href}>
            <Link href={page.href} prefetch={false} title={page.label} aria-label={page.label} aria-current={pathname === page.href ? "page" : undefined} className={pathname === page.href ? "sidebar-memory-link-current" : undefined} onClick={closeMobileNavigation}>
              <PageMemoryIcon kind="favorite" /><span className="sidebar-memory-link-label">{t(page.label)}</span>
            </Link>
            <button type="button" aria-label={`${t("Hapus")} ${t(page.label)} ${t("dari Favorit")}`} title={`${t("Hapus")} ${t(page.label)} ${t("dari Favorit")}`} onClick={() => removeFavorite(page.href)}>×</button>
          </li>)}</ul>
        </div>}
        {(visibleRecentPages.length > 0 || showLabels) && <div className="sidebar-memory-group">
          <h2>{t("Baru dibuka")}</h2>
          {visibleRecentPages.length > 0 ? <ul>{visibleRecentPages.map(page => {
            const resolvedPage = resolveHistoryPage(page.href);
            return <li key={page.href}>
              <Link href={page.href} prefetch={false} title={page.label} aria-label={page.label} aria-current={currentPage?.href === page.href ? "page" : undefined} className={currentPage?.href === page.href ? "sidebar-memory-link-current" : undefined} onClick={closeMobileNavigation}>
                <PageMemoryIcon kind="recent" icon={resolvedPage?.icon} /><span className="sidebar-memory-link-label">{t(page.label)}</span>
              </Link>
            </li>;
          })}</ul> : <p className="sidebar-memory-empty">{t("Belum ada halaman dibuka")}</p>}
        </div>}
      </section>}
      </div>

      {showLabels && <div className="sidebar-footer"><span className="sidebar-footer-mark" aria-hidden="true"><Image src="/images/babe-agency-monogram.png" alt="" width={768} height={768} /></span><span>{t("Operasional studio")}<br /><small>BABE AGENCY</small></span></div>}
    </aside>
  </>;
}
