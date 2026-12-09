/** Public site lock. Exact string "true" only; unset or anything else leaves the app as it is. */
export function splashFlagOn(flag: string | undefined) {
  return flag === "true";
}

export function isAdminPath(pathname: string) {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return path === "/admin" || path.startsWith("/admin/");
}

/** Splash replaces every page except /admin, and only when the flag is exactly "true". */
export function splashLocked(flag: string | undefined, pathname: string) {
  return splashFlagOn(flag) && !isAdminPath(pathname);
}
