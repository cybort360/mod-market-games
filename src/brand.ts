// MOD identity. Editable vector geometry, with Space Grotesk 700 letterforms outlined for portable exports.
// Letterforms retain the Space Grotesk OFL licence distributed with the brand assets.
const MONOGRAM = '<path fill="currentColor" d="M2 34V6H10L20 20L30 6H38L20 34L10 20V34Z"/><path fill="var(--brand-accent, #E9BC5A)" d="M30 24L38 11V34H30Z"/>';
const LETTERS = `<path transform="translate(0 0)" d="M66 0V700H311L432 90H450L571 700H816V0H688V603H670L550 0H332L212 603H194V0Z"/><path transform="translate(862 0)" d="M338 -14Q206 -14 128.0 58.5Q50 131 50 266V434Q50 569 128.0 641.5Q206 714 338 714Q470 714 548.0 641.5Q626 569 626 434V266Q626 131 548.0 58.5Q470 -14 338 -14ZM338 104Q412 104 453.0 147.0Q494 190 494 262V438Q494 510 453.0 553.0Q412 596 338 596Q265 596 223.5 553.0Q182 510 182 438V262Q182 190 223.5 147.0Q265 104 338 104Z"/><path transform="translate(1518 0)" d="M46 0V116H138V584H46V700H334Q475 700 548.5 628.5Q622 557 622 416V284Q622 143 548.5 71.5Q475 0 334 0ZM270 120H336Q416 120 453.0 162.0Q490 204 490 280V420Q490 497 453.0 538.5Q416 580 336 580H270Z"/>`;

export function brandLogo(): string {
  return `<svg class="brand-logo" viewBox="0 0 132 40" aria-hidden="true" focusable="false">${MONOGRAM}<g fill="currentColor" transform="translate(52 32) scale(.036 -.036)">${LETTERS}</g></svg>`;
}

export function brandAssets(): Record<string, string> {
  const svg = (body: string, width: number, color: string, accent = '#E9BC5A') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 40" role="img" aria-label="MOD" style="color:${color};--brand-accent:${accent}">${body}</svg>`;
  const lockup = `${MONOGRAM}<g fill="currentColor" transform="translate(52 32) scale(.036 -.036)">${LETTERS}</g>`;
  return {
    'mod-logo.svg': svg(lockup, 132, '#EEF0F8'),
    'mod-logo-light.svg': svg(lockup, 132, '#0F1226', '#A77313'),
    'mod-logo-mono.svg': svg(lockup, 132, '#0F1226', '#0F1226'),
    'mod-symbol.svg': svg(MONOGRAM, 40, '#EEF0F8'),
    'favicon.svg': svg(`<rect width="40" height="40" rx="9" fill="#0F1226"/>${MONOGRAM}`, 40, '#EEF0F8'),
  };
}
