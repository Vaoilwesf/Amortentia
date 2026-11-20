/*
 * Журнал Амортенции: всё, что расширение делает, в одном месте — с раскрывающимися подробностями и выгрузкой.
 * Устроен как журнал Stork: записи с уровнем, источником, строкой и подробностями; свои строки в консоли
 * и ошибки из файлов расширения перехватываются; список в окне — свежее сверху.
 * Консоль браузера для этого плохо годится: её мало кто открывает, чужие расширения пишут туда же,
 * а после перезагрузки она пустая.
 *
 * Модуль ничего не импортирует: сюда пишут все, и любой импорт обратно замкнул бы круг.
 */
const LIMIT = 600;
const DATA_LIMIT = 40000;
const PREFIX = '[Amortentia]';
const entries = [];
const listeners = new Set();
let installed = false;

/*
 * Журнал переживает перезагрузку страницы: последние записи лежат в этом браузере (localStorage).
 * Иначе после перезагрузки не видно, почему чтение было пропущено или прервано.
 * Подробности в хранилище короче, чем в памяти: целые запросы к помощнику туда не кладём.
 */
const STORE = 'amortentia.log';
const KEEP = 250;
const KEEP_DATA = 3000;
function restore() {
    try {
        const old = JSON.parse(localStorage.getItem(STORE) || '[]');
        if (!Array.isArray(old) || !old.length) return;
        entries.push(...old.filter(e => e && e.at && e.text));
        entries.push({ at: Date.now(), level: 'info', source: 'журнал', text: '— страница перезагружена: выше записи до перезагрузки —' });
    } catch { /* хранилище недоступно или испорчено — начинаем с пустого */ }
}
let saveTimer = null;
function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        try {
            const keep = entries.slice(-KEEP).map(e => (e.data && e.data.length > KEEP_DATA ? { ...e, data: `${e.data.slice(0, KEEP_DATA)}\n… (полностью — только до перезагрузки)` } : e));
            localStorage.setItem(STORE, JSON.stringify(keep));
        } catch { /* нет места или хранилище закрыто — журнал в памяти всё равно работает */ }
    }, 1000);
    saveTimer?.unref?.();
}
restore();

const stringify = value => {
    if (value instanceof Error) {
        const cause = value.cause ? `\ncause: ${stringify(value.cause)}` : '';
        return `${value.stack || `${value.name}: ${value.message}`}${cause}`;
    }
    if (typeof value === 'string') return value;
    try { return JSON.stringify(value, null, 2); } catch { return String(value); }
};

export const logEntries = () => entries;
/** Подписка на новые записи → функция отписки */
export const onLog = listener => { listeners.add(listener); return () => listeners.delete(listener); };

let pending = false;
function emit() {
    persist();
    // пачка записей подряд — одна перерисовка
    if (pending) return;
    pending = true;
    setTimeout(() => {
        pending = false;
        for (const listener of listeners) { try { listener(entries); } catch { /* журнал не роняет сам себя */ } }
    }, 200);
}

/**
 * @param {'info'|'warn'|'error'|'request'|'response'|'event'} level
 *        event — что изменилось в памяти пары и события таверны
 * @param {string} source кто пишет: чтение, помощник, память, заметка, событие, настройки
 * @param {string} text одна строка о том, что случилось
 * @param {any} [data] подробности: раскрываются в журнале и уходят в подробную выгрузку
 */
export function logEvent(level, source, text, data) {
    const entry = { at: Date.now(), level, source: String(source ?? ''), text: String(text ?? '') };
    if (data !== undefined && data !== null && data !== '') {
        const full = stringify(data);
        entry.data = full.length > DATA_LIMIT ? `${full.slice(0, DATA_LIMIT)}\n… (ещё ${full.length - DATA_LIMIT} знаков обрезано)` : full;
    }
    entries.push(entry);
    if (entries.length > LIMIT) entries.splice(0, entries.length - LIMIT);
    // «·» после префикса — чтобы перехват консоли не записал ту же строку второй раз
    const say = level === 'error' ? console.error : level === 'warn' ? console.warn : console.debug;
    say(`${PREFIX}· ${entry.source}: ${entry.text}`);
    emit();
    return entry;
}

/** Короткие вызовы для кода расширения */
export const log = {
    info: (t, src = 'чтение', data) => logEvent('info', src, t, data),
    warn: (t, src = 'чтение', data) => logEvent('warn', src, t, data),
    error: (t, src = 'чтение', data) => logEvent('error', src, t, data),
    event: (t, src = 'память', data) => logEvent('event', src, t, data),
};

export function clearLog() {
    entries.length = 0;
    try { localStorage.removeItem(STORE); } catch { /* ничего страшного */ }
    emit();
}

/**
 * Свои строки в консоли и ошибки из файлов расширения — тоже в журнал. Чужие строки проходят мимо.
 */
export function installLogCapture() {
    if (installed) return;
    installed = true;
    for (const [method, level] of [['warn', 'warn'], ['error', 'error']]) {
        const original = console[method].bind(console);
        console[method] = (...args) => {
            if (typeof args[0] === 'string' && args[0].startsWith(PREFIX) && !args[0].startsWith(`${PREFIX}·`)) {
                const [first, ...rest] = args;
                logEvent(level, 'консоль', first.slice(PREFIX.length).trim(), rest.length ? rest.map(stringify).join('\n') : undefined);
            }
            return original(...args);
        };
    }
    const ours = value => /third-party\/Amortentia\//i.test(String(value ?? ''));
    window.addEventListener('error', event => {
        if (ours(event.filename) || ours(event.error?.stack)) logEvent('error', 'ошибка в коде', event.message, event.error ?? `${event.filename}:${event.lineno}`);
    });
    window.addEventListener('unhandledrejection', event => {
        if (ours(event.reason?.stack)) logEvent('error', 'ошибка в коде', event.reason?.message ?? String(event.reason), event.reason);
    });
}
/** Старое имя */
export const catchErrors = installLogCapture;

const time = at => {
    const date = new Date(at);
    const two = n => String(n).padStart(2, '0');
    return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
};

/**
 * Журнал текстом, старое сверху: то, что уходит в файл.
 * withData — с подробностями (в них текст ролевой: только для подробного журнала).
 */
export function logText({ withData = true } = {}) {
    return entries.map(entry => {
        const head = `${time(entry.at)} ${entry.level.toUpperCase()} ${entry.source}: ${entry.text}`;
        return entry.data && withData ? `${head}\n${entry.data.split('\n').map(line => `    ${line}`).join('\n')}` : head;
    }).join('\n');
}

// #region Список в окне

const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const ICONS = { info: 'fa-circle-info', warn: 'fa-triangle-exclamation', error: 'fa-circle-xmark', request: 'fa-arrow-up', response: 'fa-arrow-down', event: 'fa-heart-pulse' };

export function logCountText() {
    const errors = entries.filter(entry => entry.level === 'error').length;
    const requests = entries.filter(entry => entry.level === 'request').length;
    return entries.length ? `записей ${entries.length} · запросов ${requests}${errors ? ` · ошибок ${errors}` : ''}` : '';
}

/** Свежее сверху; длинные подробности сворачиваются */
export function logListHtml(max = 150) {
    if (!entries.length) return '<div class="am-empty">Журнал пуст: с открытия страницы Амортенция ничего не делала.</div>';
    return entries.slice(-max).reverse().map(entry => {
        const head = `<i class="fa-solid ${ICONS[entry.level] ?? 'fa-circle'}" aria-hidden="true"></i><time>${time(entry.at)}</time><b>${escape(entry.source)}</b><span>${escape(entry.text)}</span>`;
        return entry.data
            ? `<details class="am-log-row is-${entry.level}" data-k="${entry.at}:${entry.text.length}"><summary>${head}</summary><pre>${escape(entry.data)}</pre></details>`
            : `<div class="am-log-row is-${entry.level}">${head}</div>`;
    }).join('');
}

// #endregion
