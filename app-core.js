export const BRAND = 'AIorSI';
export const APP_ID = 'back-to-start-compass';

export function formatPageTitle(appTitle) {
  const title = String(appTitle || APP_ID).trim();
  return title.includes(BRAND) ? title : `${title} · ${BRAND}`;
}

export function isStandalone(displayMode) {
  return displayMode === 'standalone';
}
