// Line icons, drawn on a 24-unit square. Decorative: a text label always stands next to them.
const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const ICON = {
  map: icon('<path d="m2.5 19 6.2-10.5 3 4.6L15.6 6l5.9 13z"/>'),
  data: icon('<path d="M5 20v-6M12 20V4M19 20v-9"/>'),
  glof: icon('<path d="M12 3.2c3 3.7 4.8 6.2 4.8 8.6a4.8 4.8 0 0 1-9.6 0c0-2.4 1.8-4.9 4.8-8.6z"/><path d="M3 20.5c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1"/>'),
  quake: icon('<path d="M2.5 12h4L9 5.5l4.2 13L16 12h5.5"/>'),
  sources: icon('<path d="M5 4.5h11.5a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2zM5 17.5a2 2 0 0 1 2-2h11.5M9 8.5h5.5"/>'),
  about: icon('<circle cx="12" cy="12" r="8.7"/><path d="M12 11.2v5M12 7.8v.1"/>'),
};
