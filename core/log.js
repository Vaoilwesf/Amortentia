/*
 * Записи о работе расширения: запросы помощнику, что он вернул, ошибки. Пишутся и в консоль, и в память —
 * позже из памяти сделаем файл для «У меня проблема!» (как в Hearthtide). Без импортов: пишут сюда все.
 */

const KEEP = 400;
const notes = [];

function note(kind, text) {
    const d = new Date();
    const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
    notes.push({ time, kind, text: String(text) });
    if (notes.length > KEEP) notes.shift();
    (kind === 'error' ? console.error : kind === 'warn' ? console.warn : console.debug)(`[Amortentia] ${text}`);
}

export const log = {
    info: t => note('info', t),
    warn: t => note('warn', t),
    error: t => note('error', t),
};

export const logNotes = () => notes.slice();
export const clearLog = () => { notes.length = 0; };

/** Ошибки, вылетевшие из файлов самого расширения (а не чужие), — тоже в журнал */
let catching = false;
export function catchErrors() {
    if (catching) return;
    catching = true;
    const ours = e => /third-party\/Amortentia\//i.test(`${e?.filename || ''} ${e?.stack || ''}`);
    window.addEventListener('error', ev => { if (ours(ev) || ours(ev.error)) note('error', `сбой в коде: ${ev.message}${ev.lineno ? ` (строка ${ev.lineno})` : ''}`); });
    window.addEventListener('unhandledrejection', ev => { if (ours(ev.reason)) note('error', `сбой в коде: ${ev.reason?.message || ev.reason}`); });
}
