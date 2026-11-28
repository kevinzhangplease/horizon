// Topic icons: simple line drawings on a 24×24 grid, drawn in the topic's colour.
// Used by the website (shown next to every event) and by the scripts (to validate a topic's `icon`).

export const ICONS = {
  shuttlecock: '<path d="M6.5 4.6c1.7 1.1 3.5 1.6 5.5 1.6s3.8-.5 5.5-1.6L14.3 16h-4.6z"/><path d="M12 6.2V16"/><path d="M10.2 16h3.6a1.7 1.7 0 0 1 0 3.4h-3.6a1.7 1.7 0 0 1 0-3.4z"/>',
  'race-car': '<path d="M2 9.6h3.6M3.8 9.6v3.6"/><path d="M5.6 13.4h3.6l1.6-2.8h2.8l1 2.8h5.6l2.3 1.9"/><circle cx="7" cy="16" r="2.4"/><circle cx="17" cy="16" r="2.4"/><path d="M9.4 16h5.2M19.6 18.5h2.6"/>',
  football: '<ellipse cx="12" cy="12" rx="9" ry="5.6" transform="rotate(-35 12 12)"/><path d="m9.3 14.7 5.4-5.4M11 10.6l1.7 1.7M9.7 12.6l1.7 1.7M12.6 9.2l1.7 1.7"/>',
  basketball: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.4 5.6c3.4 3 3.4 9.8 0 12.8M18.6 5.6c-3.4 3-3.4 9.8 0 12.8"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5.6a2 2 0 0 0 0 4.2H8M16 6h2.4a2 2 0 0 1 0 4.2H16"/><path d="M12 13v4M8.6 20h6.8M10 17h4"/>',
  chip: '<rect x="7" y="7" width="10" height="10" rx="2"/><rect x="10.2" y="10.2" width="3.6" height="3.6" rx=".6"/><path d="M9.5 3.5V7M14.5 3.5V7M9.5 17v3.5M14.5 17v3.5M3.5 9.5H7M3.5 14.5H7M17 9.5h3.5M17 14.5h3.5"/>',
  ballot: '<path d="M5.5 12.6h13l-1.1 7.9H6.6z"/><path d="M4.2 12.6h15.6"/><path d="M8.6 12.6V4.8a.8.8 0 0 1 .8-.8h5.2a.8.8 0 0 1 .8.8v7.8"/><path d="m10.3 8.3 1.3 1.3 2.3-2.5"/>',
  rocket: '<path d="M12 3c3 2 4.5 5.4 4.5 9.4L14 16h-4l-2.5-3.6C7.5 8.4 9 5 12 3z"/><circle cx="12" cy="9.4" r="1.6"/><path d="M7.6 13 5 16.6l3-.6M16.4 13l2.6 3.6-3-.6M10.4 18.6 12 21l1.6-2.4"/>',
  soccer: '<circle cx="12" cy="12" r="9"/><path d="m12 8.4 3.1 2.2-1.2 3.6h-3.8L8.9 10.6z"/><path d="M12 8.4V3.2M15.1 10.6l5-1.5M13.9 14.2l3 4.2M10.1 14.2l-3 4.2M8.9 10.6l-5-1.5"/>',
  tennis: '<circle cx="12" cy="12" r="9"/><path d="M5.2 5.8c3.6 3.2 3.6 9.2 0 12.4M18.8 5.8c-3.6 3.2-3.6 9.2 0 12.4"/>',
  music: '<path d="M9 17.5V6l10-2v11.5"/><circle cx="6.8" cy="17.6" r="2.2"/><circle cx="16.8" cy="15.6" r="2.2"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.3h4M3 14.7h4M17 9.3h4M17 14.7h4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3.2 3 3.2 15 0 18-3.2-3-3.2-15 0-18z"/>',
  flag: '<path d="M5.5 21V4"/><path d="M5.5 4.5h11.2l-2.2 3.8 2.2 3.8H5.5"/>',
  atom: '<circle cx="12" cy="12" r="1.3"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)"/>',
  chart: '<path d="M4 4v16h16"/><path d="m7.5 15 3.2-4.2 3 2.2L19 6.8"/>',
  star: '<path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8 6.8 19.6l1-5.8-4.2-4.1 5.8-.8z"/>',
  gamepad: '<path d="M7.2 7.6h9.6a4.2 4.2 0 0 1 4.1 3.4l.7 4.3a2.4 2.4 0 0 1-4.2 1.9l-1.6-2.1H8.2l-1.6 2.1a2.4 2.4 0 0 1-4.2-1.9l.7-4.3a4.2 4.2 0 0 1 4.1-3.4z"/><path d="M8 10v3.4M6.3 11.7h3.4"/><circle cx="15.6" cy="10.8" r=".7"/><circle cx="17.7" cy="12.9" r=".7"/>',
  building: '<path d="M3.5 20.5h17"/><path d="M5.5 20.5V10L12 5l6.5 5v10.5"/><path d="M9.5 20.5v-5h5v5"/><path d="M9.2 11.6h1.6M13.2 11.6h1.6M12 3v2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
};

export const ICON_NAMES = Object.keys(ICONS);
export const DEFAULT_ICON = 'calendar';

/** The icon's SVG markup. Unknown names fall back to the default so a typo never breaks the page. */
export function iconSvg(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS[DEFAULT_ICON]}</svg>`;
}
