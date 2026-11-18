/*
 * Записи о работе расширения: чтения, что изменилось в памяти, предупреждения, ошибки.
 * Пишутся в консоль и в память: из памяти собирается живой журнал во вкладке «Помощь» и файл «У меня проблема!».
 * Без импортов: пишут сюда все.
 */

const KEEP = 400;
const notes = [];
const watchers = new Set();

let queued = false;
/** Подряд пришедшие записи — одна перерисовка журнала */
function changed() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
        queued = false;
        for (const fn of watchers) { try { fn(); } catch (e) { /* журнал не роняет сам себя */ } }
    }, 150);
}

/**
 * @param {'info'|'warn'|'error'|'event'} kind event — что расширение изменило в памяти пары
 * @param {string} text
 * @param {string} [source] кто пишет: чтение, помощник, память, код
 */
function note(kind, text, source = '') {
    const d = new Date();
    const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
    notes.push({ at: d.getTime(), time, kind, source, text: String(text) });
    if (notes.length > KEEP) notes.shift();
    (kind === 'error' ? console.error : kind === 'warn' ? console.warn : console.debug)(`[Amortentia] ${text}`);
    changed();
}

export const log = {
    info: (t, src = 'чтение') => note('info', t, src),
    warn: (t, src = 'чтение') => note('warn', t, src),
    error: (t, src = 'чтение') => note('error', t, src),
    event: (t, src = 'память') => note('event', t, src),
};

export const logNotes = () => notes.slice();
export const clearLog = () => { notes.length = 0; changed(); };
/** Подписка на новые записи (живой журнал) → функция отписки */
export const onLog = fn => { watchers.add(fn); return () => watchers.delete(fn); };

/** Ошибки, вылетевшие из файлов самого расширения (а не чужие), — тоже в журнал */
let catching = false;
export function catchErrors() {
    if (catching) return;
    catching = true;
    const ours = e => /third-party\/Amortentia\//i.test(`${e?.filename || ''} ${e?.stack || ''}`);
    window.addEventListener('error', ev => { if (ours(ev) || ours(ev.error)) note('error', `сбой в коде: ${ev.message}${ev.lineno ? ` (строка ${ev.lineno})` : ''}`, 'код'); });
    window.addEventListener('unhandledrejection', ev => { if (ours(ev.reason)) note('error', `сбой в коде: ${ev.reason?.message || ev.reason}`, 'код'); });
}
