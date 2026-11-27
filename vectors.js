const paths = {
  brand: '<path d="M12 2 22 7.5v9L12 22 2 16.5v-9L12 2Z"/><path d="m2 7.5 10 6 10-6M12 13.5V22m-5-11.5 10-6"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18"/>',
  runtime: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
  files: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  play: '<path d="m9 5 12 7-12 7z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  minimize: '<path d="M6 15h12"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v3m-4 0h8"/>',
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

export const wallpaper = `<svg class="wallpaper" viewBox="0 0 1120 820" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs>
    <pattern id="grid" width="36" height="36" patternUnits="userSpaceOnUse"><path d="M36 0H0v36" fill="none" stroke="#b9eacd" stroke-opacity=".075"/></pattern>
    <linearGradient id="surface" x2="0" y2="1"><stop stop-color="#1c4438"/><stop offset="1" stop-color="#0c2823"/></linearGradient>
  </defs>
  <rect width="1120" height="820" fill="url(#grid)"/>
  <g transform="translate(815 370)" stroke="#88e9bc" stroke-width="1" fill="none">
    <path d="M0-310 268-155v310L0 310l-268-155v-310z M0-256 222-128v256L0 256l-222-128v-256z M0-202 175-101v202L0 202l-175-101v-202z" opacity=".32"/>
    <path d="m-268-155 268 155 268-155M0 0v310M-268 155 0 0l268 155M0 0v-310M-268-155l536 310m0-310-536 310" opacity=".19"/>
    <path d="M0-144 124-72V72L0 144-124 72V-72z" fill="url(#surface)" opacity=".86"/>
    <path d="m-124-72 124 72 124-72M0 0v144m-62-180 124-72" opacity=".7"/>
    <circle cx="222" cy="-128" r="5" fill="#88e9bc"/><circle cx="-268" cy="155" r="4" fill="#88e9bc"/><circle cy="310" r="4" fill="#88e9bc"/>
  </g>
</svg>`;
