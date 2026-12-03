export type NavigationRouteMatch = {
  href: string;
  exact?: boolean;
  matchPaths?: readonly string[];
  excludePaths?: readonly string[];
};

export function routeIsActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function navigationItemIsActive(pathname: string, item: NavigationRouteMatch) {
  if (item.excludePaths?.some(href => routeIsActive(pathname, href))) return false;
  const matchesHref = item.exact ? pathname === item.href : routeIsActive(pathname, item.href);
  return matchesHref || item.matchPaths?.some(href => routeIsActive(pathname, href)) === true;
}

export function navigationGroupIsExpanded(groupId: string, openGroupId: string | null) {
  return openGroupId === groupId;
}
