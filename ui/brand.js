// «Прилив», знак Даши. В маленькой версии шире горлышко и убран блик.
const bottle = 'M34 7.5 39.5 2H60.5L66 7.5 61 14H39ZM33 20H67V27H62V32C78 23 95 33 95 49C95 68.5 69.5 85 50 98C30.5 85 5 68.5 5 49C5 33 22 23 38 32V27H33Z';
const flacon = (size, inside) => `<svg class="am-flacon" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="${bottle}${inside}"></path></svg>`;
export const BRAND = flacon('1em', 'M45 27V48C30.4 30.7 9 37.8 14.5 54C36 74 61 38 83.5 59C96.5 36 70 30 55 48V27ZM21.7 62C25.6 70 36.3 79.6 48 85.6C42 78.9 31.7 71.8 21.7 62Z');
export const BRAND_CHAT = flacon('20', 'M44 27V48C30.4 30.7 9 37.8 14.5 54C36 74 61 38 83.5 59C96.5 36 70 30 56 48V27Z');

/* Контурные значки из макета. Шрифт и тема Таверны не меняют форму линий. */
const strokes = {
    close: 'M5 5l14 14M5 19 19 5',
    back: 'M19 12H5m7-7-7 7 7 7',
    down: 'm6 9 6 6 6-6',
    settings: 'M3 7h3m5 0h10m-18 10h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
    help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9.4 9a2.65 2.65 0 0 1 5.2.7c0 2.2-2.6 2.2-2.6 3.8M12 16.7v.1',
    read: 'M2 12.5 6.5 17 16 7m-5.5 10L20 7',
    refresh: 'M4 10a8.1 8.1 0 1 1 1.4 7M4 4v6h6',
    turn: 'M4 5v6a4 4 0 0 0 4 4h12m-5-5 5 5-5 5',
};
export const outline = (key, size = 18) => `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${strokes[key]}"/></svg>`;
