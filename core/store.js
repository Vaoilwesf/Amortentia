/*
 * Где лежит память пары (по образцу Hearthtide).
 * Начало — в метаданных чата. После каждого прочитанного ответа бота запись кладётся на само сообщение
 * и привязывается к отпечатку его текста: msg.extra[ID][отпечаток] = { state, swipe, len, at }.
 * У каждого свайпа свой текст — значит, своя запись: перелистнули, перегенерировали, удалили — отношения
 * берутся с того ответа, который сейчас на экране. Текст поправило другое расширение (картинка, перевод) —
 * запись находится по тому же свайпу.
 */
import { ID, ctx } from './const.js';
import { createState, clone, upgrade } from './engine.js';
import { allModules, modState } from './modules.js';

// #region Отпечаток текста

function hashText(t) {
    let h = 0;
    const s = String(t || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
}
/** Сам текст ответа: без комментариев (скрытых строк), картинок, разметки и лишних пробелов */
const coreText = t => String(t || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ').trim();
export const printOf = t => String(hashText(coreText(t)));

/** Отпечатки предложений: по ним видно, насколько текст поменялся (правка, «продолжить»), а не только длина */
export function sigOf(t) {
    const parts = coreText(t).split(/(?<=[.!?…»"])\s+|\s*\n+\s*/).map(x => x.trim().toLowerCase()).filter(x => x.length > 3);
    return [...new Set(parts.map(x => (hashText(x) >>> 0).toString(36)))].slice(0, 200);
}
/** Доля совпадающих предложений в обе стороны: 1 — тот же текст */
export function sameText(sigA, sigB) {
    if (!sigA?.length || !sigB?.length) return sigA?.length === sigB?.length ? 1 : 0;
    const B = new Set(sigB);
    const both = sigA.filter(x => B.has(x)).length;
    return Math.min(both / sigA.length, both / sigB.length);
}

// #endregion

// #region Записи на сообщениях

/** Запись к ответу, который сейчас на экране: по отпечатку, иначе — последняя того же свайпа */
export function recordOf(msg) {
    const map = msg?.extra?.[ID];
    if (!map || typeof map !== 'object') return null;
    const exact = map[printOf(msg.mes)];
    const sw = msg.swipe_id ?? 0;
    const same = Object.values(map).filter(r => r?.state && r.swipe === sw).sort((a, b) => (a.at || 0) - (b.at || 0));
    const rec = exact?.state ? exact : same.length ? same[same.length - 1] : null;
    // записи до 0.4 (стадии и шкалы) переносятся на лету — старые чаты и свайпы продолжают работать
    if (rec && rec.state.v !== 3) rec.state = upgrade(rec.state);
    return rec;
}

/**
 * Уже прочитан именно этот текст или почти он: совпадает не меньше 90% предложений в обе стороны
 * (мелкая правка, картинка от другого расширения). «Продолжить», переписанный абзац — уже другой текст, читаем заново.
 */
export const SAME_TEXT = 0.9;
export function isRead(msg) {
    const rec = recordOf(msg);
    if (!rec) return false;
    if (msg.extra[ID][printOf(msg.mes)]) return true;
    if (rec.sig) return sameText(sigOf(msg.mes), rec.sig) >= SAME_TEXT;
    // записи до 0.5 без отпечатков предложений: только мелкий прирост текста
    return rec.len != null && Math.abs(coreText(msg.mes).length - rec.len) < 80;
}

/** Записать результат чтения. print — отпечаток того текста, который читали */
export function putRecord(msg, print, state, extra = {}) {
    msg.extra ??= {};
    const map = (msg.extra[ID] && typeof msg.extra[ID] === 'object') ? msg.extra[ID] : (msg.extra[ID] = {});
    // старые записи этого же свайпа больше не нужны: держим по одной на свайп
    const sw = msg.swipe_id ?? 0;
    for (const [k, r] of Object.entries(map)) if (r?.swipe === sw && k !== print) delete map[k];
    map[print] = { state, swipe: sw, len: coreText(msg.mes).length, sig: sigOf(msg.mes), at: Date.now(), ...extra };
}

// #endregion

/**
 * Вставки других расширений и /sys (Mnema с конспектом арки, рассказчик) — не ответы персонажа.
 * Скрытые сообщения (/hide, их прячут расширения памяти) — по-прежнему ответы: на них лежат наши записи.
 */
export const isNarration = m => m?.extra?.type === 'narrator';

// Номер реплики не является её идентификатором. Вставки конспектов меняют
// индексы, а /hide меняет is_system, сохраняя исходные текст и авторство.
export const sourceStamp = m => m?.send_date == null ? '' : String(m.send_date);
export const anchorOf = (m, index) => m && ({
    index, print: printOf(m.mes), actor: m.is_user ? 'user' : 'char',
    swipe: m.swipe_id ?? 0, stamp: sourceStamp(m),
});

/** Resolve old and new records on this branch. Only build a reverse index after a mismatch. */
const cachedPrints = new WeakMap();
function messagePrint(msg) {
    let v = cachedPrints.get(msg);
    if (!v || v.text !== msg.mes) {
        v = { text: msg.mes, print: printOf(msg.mes) };
        cachedPrints.set(msg, v);
    }
    return v.print;
}

export function sourceLocator(chat) {
    let byPrint;
    const matches = (x, m) => !!m && !isNarration(m) && !m.extra?.isSmallSys
        && (m.is_user ? 'user' : 'char') === x.actor && (m.swipe_id ?? 0) === x.swipe
        && (!x.stamp || sourceStamp(m) === x.stamp);
    return x => {
        if (!x) return -1;
        const m = chat[x.index];
        if (matches(x, m) && messagePrint(m) === x.print) return x.index;
        if (!byPrint) {
            byPrint = new Map();
            chat.forEach((v, i) => {
                if (!v?.mes || isNarration(v)) return;
                const id = messagePrint(v);
                if (!byPrint.has(id)) byPrint.set(id, []);
                byPrint.get(id).push(i);
            });
        }
        const found = (byPrint.get(x.print) || []).filter(i => matches(x, chat[i]));
        return found.length === 1 ? found[0] : -1;
    };
}

// #region Состояние в точке чата

function start() {
    const meta = ctx().chatMetadata;
    if (!meta) return createState();
    meta[ID] ??= { start: createState() };
    meta[ID].start ??= createState();
    if (meta[ID].start.v !== 3) meta[ID].start = upgrade(meta[ID].start);
    return meta[ID].start;
}

/** Модули получают свои ветки в состоянии */
export function withMods(state) {
    for (const m of allModules()) modState(state, m);
    return state;
}

/** Отношения перед сообщением index: запись ближайшего прочитанного ответа раньше него, иначе начало чата */
export function stateBefore(index) {
    const chat = ctx().chat || [];
    for (let i = Math.min(index, chat.length) - 1; i >= 0; i--) {
        const m = chat[i];
        if (!m || m.is_user) continue;               // скрытые тоже: расширения памяти прячут старые ответы, а запись на них остаётся
        const rec = recordOf(m);
        if (rec) return withMods(clone(rec.state));
    }
    return withMods(clone(start()));
}

/** Отношения после ответа index (если он прочитан) */
export function stateAfter(index) {
    const rec = recordOf(ctx().chat?.[index]);
    return rec ? withMods(clone(rec.state)) : stateBefore(index);
}

export const stateNow = () => stateBefore((ctx().chat || []).length);

// #endregion

// #region Поиск по чату

/** Приветствие (до первого сообщения игрока): его не читаем и строку у него не рисуем — как в Hearthtide */
export function isOpening(index) {
    const chat = ctx().chat || [];
    for (let i = 0; i < Math.min(index, chat.length); i++) if (chat[i]?.is_user) return false;
    return true;
}

/** Ближайший прочитанный ответ раньше index (−1 — таких нет) */
export function lastReadBefore(index) {
    const chat = ctx().chat || [];
    for (let i = Math.min(index, chat.length) - 1; i >= 0; i--) {
        const m = chat[i];
        if (m && !m.is_user && recordOf(m)) return i;
    }
    return -1;
}

/** Сколько ответов бота (не приветствий) с прошлого чтения по index включительно */
export function repliesSince(index) {
    const chat = ctx().chat || [];
    let n = 0;
    for (let i = lastReadBefore(index) + 1; i <= index && i < chat.length; i++) {
        const m = chat[i];
        if (m && !m.is_user && !m.is_system && !isNarration(m) && !isOpening(i)) n++;
    }
    return n;
}

export function lastBotIndex() {
    const chat = ctx().chat || [];
    for (let i = chat.length - 1; i >= 0; i--) if (chat[i] && !chat[i].is_user && !chat[i].is_system && !isNarration(chat[i])) return i;
    return -1;
}

export function lastUserBefore(index) {
    const chat = ctx().chat || [];
    for (let i = index - 1; i >= 0; i--) if (chat[i]?.is_user) return i;
    return -1;
}

/**
 * Закреплённые руками правки модуля — в метаданных чата, а не на ответах: свайп, перегенерация и удаление
 * их не трогают, с чатом они экспортируются и импортируются, в другом чате их нет.
 */
export function pinsOf(id) {
    const meta = ctx().chatMetadata;
    if (!meta) return {};
    meta[ID] ??= { start: createState() };
    meta[ID].pins ??= {};
    meta[ID].pins[id] ??= {};
    return meta[ID].pins[id];
}

export function saveChat() {
    try { ctx().saveChat?.(); } catch (e) { /* чат уже сменился */ }
}

// #endregion
