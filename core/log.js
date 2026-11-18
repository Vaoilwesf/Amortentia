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
