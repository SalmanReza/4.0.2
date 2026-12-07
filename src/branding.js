/* Author, copyright and version metadata shown in the interface. */
export const APP_VERSION = '4.2.0';
export const AUTHOR = { en: 'Salman Reza Amit', bn: 'সালমান রেজা অমিত' };
export const COPYRIGHT = {
  en: '© 2026–2027 Salman Reza Amit',
  bn: '© ২০২৬–২০২৭ সালমান রেজা অমিত'
};

export function copyrightText(language = 'en') {
  return language === 'bn' ? COPYRIGHT.bn : COPYRIGHT.en;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export function versionLabel(language = 'en') {
  const value = `v${APP_VERSION}`;
  return language === 'bn' ? value.replace(/[0-9]/g, d => BN_DIGITS[Number(d)]) : value;
}

/* v2.3.0 logo: a gold crescent and star over fine astrolabe rete rings, inside a brushed-silver ring with degree ticks and a dark enamel face
   (the language of the astrolabe and the clock). The same artwork is src-tauri/icons/icon.svg, public/favicon.svg and the header mark in index.html;
   scripts/gen-logo.mjs regenerates all of them and the Tauri PNG/ICO set from scripts/logo-b.svg. */
/* v4.2.0 mark: crescent and star inside two rings. Colours follow the active theme. */
export const BRAND_MARK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" focusable="false"><circle cx="32" cy="32" r="30" fill="var(--surface,#10161c)" stroke="var(--gold,#e6cf8f)" stroke-width="2"/><circle cx="32" cy="32" r="22.5" fill="none" stroke="var(--accent,#d7c48a)" stroke-width="1.15" opacity=".9"/><circle cx="32" cy="32" r="16.5" fill="none" stroke="var(--line,#3d4c5c)" stroke-width="1"/><path d="M36.2 18.2a14.2 14.2 0 1 0 0 27.6 11.2 11.2 0 1 1 0-27.6z" fill="var(--gold,#e6cf8f)"/><path d="M46.2 13.2l1 2.7 2.8.4-2.1 1.9.6 2.8-2.4-1.5-2.4 1.5.6-2.8-2.1-1.9 2.8-.4z" fill="var(--accent,#f3e6bf)"/></svg>';
