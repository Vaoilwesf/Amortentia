/*
 * Чтение: помощник читает историю, ядро и модули применяют его секции, запись ложится на ответ.
 * Приветствие не читается — всё начинается с первого ответа на сообщение игрока (как в Hearthtide).
 * Дальше помощник читает раз в N ответов (настройка «Читает историю»): за один запрос — все ответы с прошлого
 * чтения, со всеми скрытыми строками основной модели. Один запрос, сколько бы модулей ни было включено.
 */
import { ctx, shortName } from './const.js';
import { log } from './log.js';
import { settings, isActive } from './settings.js';
import { activeModules, call, modState } from './modules.js';
import { applyTurn, parseCore, parseSections } from './engine.js';
import { buildHelperMessages } from './prompt.js';
import { gatherSources, reasonOf, resolveProfile, sendSide } from './side.js';
import { readTag } from './tag.js';
import { isNarration, isOpening, isRead, lastReadBefore, lastUserBefore, printOf, putRecord, repliesSince, saveChat, stateBefore } from './store.js';

let job = null;                 // { index, ctl }
const history = [];             // последние чтения — для «У меня проблема!» (без текста, только устройство)
export const readHistory = () => history.slice();
const exchanges = [];           // три последних запроса к помощнику целиком — только для подробного журнала
export const readExchanges = () => exchanges.slice();
export function clearReadHistory() { history.length = 0; exchanges.length = 0; }
function remember(entry) {
    const d = new Date();
    entry.time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
    history.push(entry);
    if (history.length > 12) history.shift();
}

/** Устройство ответа помощника без его текста: секции, ключи, сдвиги числами, id вех и стадий */
export function shapeOf(sections) {
    const keep = new Set(['close', 'attr', 'tension', 'stage', 'milestone']);
    return Object.entries(sections).map(([name, lines]) => {
        const counts = new Map();
        const vals = [];
        for (const line of lines) {
            const m = String(line).match(/^([A-Za-z_]+)\s*[:=]\s*(.*)$/);
            const key = m ? m[1].toLowerCase() : '?';
            counts.set(key, (counts.get(key) || 0) + 1);
            if (m && keep.has(key) && name === 'CORE') {
                const v = key === 'stage' || key === 'milestone' ? (m[2].toLowerCase().match(/[a-z_,\s]+/)?.[0] || '').replace(/\s+/g, '').slice(0, 60) : (m[2].match(/^[\s]*[-+−–]?\d+/)?.[0] || '?').trim();
                vals.push(`${key}=${v}`);
            }
        }
        const keys = [...counts].map(([k, n]) => (n > 1 ? `${k}×${n}` : k)).join(', ');
        return `[${name}] ${keys}${vals.length ? ` (${vals.join(' ')})` : ''}`;
    }).join(' ') || 'пустой ответ';
}
const failed = new Map();       // номер ответа → причина
const watchers = new Set();
export const onReading = fn => watchers.add(fn);
const ping = () => { for (const fn of watchers) { try { fn(); } catch (e) { console.error(e); } } };

export const readingNow = () => job?.index ?? null;
export const failureOf = index => failed.get(index) || null;

export function stopReading() {
    if (!job) return;
    job.ctl.abort();
    job = null;
    ping();
}

/** Сколько ответов осталось до следующего чтения (0 — пора) */
export function repliesLeft(index) {
    if (!stateBefore(index).ready) return 0;
    return Math.max(0, (Number(settings().every) || 1) - repliesSince(index));
}

/**
 * Ответ index пришёл (или кнопка): прочитать, если пора.
 * again — читать сейчас, даже если этот текст уже прочитан или до чтения ещё есть ответы («Перечитать», «Прочитать»).
 */
export function readReply(index, { again = false } = {}) {
    const msg = ctx().chat?.[index];
    if (!isActive() || !msg || msg.is_user || msg.is_system || isNarration(msg) || isOpening(index)) return;
    if (!again && (isRead(msg) || repliesLeft(index) > 0)) return;
    if (job) job.ctl.abort();
    failed.delete(index);
    const mine = { index, ctl: new AbortController() };
    job = mine;
    ping();
    run(index, mine.ctl.signal, mine)
        .catch(e => {
            if (mine.ctl.signal.aborted) { if (mine.entry && !mine.entry.error) mine.entry.error = 'отменено: чат перезагрузился или сменился'; return; }
            const why = reasonOf(e);
            failed.set(index, why);
            log.error(`ответ #${index}: ${why}`);
            if (mine.entry) { mine.entry.ok = false; mine.entry.error = why; }
            if (mine.exchange) mine.exchange.error = why;
        })
        .finally(() => { if (job === mine) { job = null; ping(); } });
}

async function run(index, signal, mine = {}) {
    const c = ctx();
    const profile = await resolveProfile(settings().profile);
    if (profile.error) throw new Error(profile.error);

    const msg = c.chat[index];
    const swipe = msg.swipe_id ?? 0;
    const print = printOf(msg.mes);
    const before = stateBefore(index);
    const first = !before.ready;
    // всё с прошлого чтения — новое: все ответы и все скрытые строки основной модели за это время
    const lastRead = lastReadBefore(index);
    const span = first ? 1 : Math.max(1, repliesSince(index));
    const notes = [];
    for (let i = lastRead + 1; i <= index; i++) {
        const m = c.chat[i];
        if (m && !m.is_user && !m.is_system && !isOpening(i)) { const t = readTag(m.mes); if (t) notes.push(t); }
    }
    const tag = readTag(msg.mes);
    const mods = activeModules();
    const tasks = mods.map(m => ({ section: m.section, task: call(m, 'ask', { state: before, mod: modState(before, m), first }, '') })).filter(t => t.task);

    const depth = Number(settings().depth) || 10;
    // «новое» — всё после прошлого чтения (или, если его не было, последнее сообщение игрока и этот ответ);
    // помощник видит всё новое целиком плюс немного истории до него
    const newFrom = first ? null : (lastRead >= 0 ? lastRead : lastUserBefore(index) - 1);
    const need = newFrom === null ? 0 : index - newFrom + 2;
    const sources = await gatherSources(index, Math.max(first ? 20 : depth, need), newFrom);
    const messages = buildHelperMessages({ state: before, first, span, sources, notes, tasks, char: shortName(c.name2), user: shortName(c.name1) });

    const model = profile.model || (profile.direct ? 'текущее подключение таверны' : 'профиль без модели');
    log.info(`ответ #${index}${first ? ' (первое чтение)' : `, ответов с прошлого чтения: ${span}`}: ${model}; скрытых строк: ${notes.length}; модулей: ${mods.length}`);
    const entry = { index, first, span, notes: notes.length, model, ok: false, error: '', ms: null, len: null, shape: '' };
    mine.entry = entry;
    remember(entry);
    const exchange = { time: entry.time, index, model, messages, text: null, error: '' };
    mine.exchange = exchange;
    exchanges.push(exchange);
    if (exchanges.length > 3) exchanges.shift();
    const t0 = Date.now();
    const text = await sendSide(profile, messages, signal);
    exchange.text = text;
    entry.ms = Date.now() - t0;
    entry.len = text.length;
    if (signal.aborted) { entry.error = 'отменено'; return; }

    const sections = parseSections(text);
    entry.shape = shapeOf(sections);
    if (!sections.CORE?.length) throw new Error('в ответе помощника нет секции [CORE]');
    const after = applyTurn(before, parseCore(sections.CORE), { first, tag, span });

    for (const m of mods) {
        const lines = sections[m.section] || [];
        const notes = call(m, 'apply', { state: after, mod: modState(after, m), lines, first }, []);
        if (Array.isArray(notes)) after.last.mods.push(...notes.map(x => ({ ...x, module: m.id })));
    }

    // пока помощник думал, ответ могли пролистать, удалить или переписать
    const now = c.chat[index];
    if (now !== msg || (now.swipe_id ?? 0) !== swipe || printOf(now.mes) !== print) {
        log.warn(`ответ #${index} сменился, пока помощник читал — результат не записан`);
        entry.error = 'ответ сменился, пока помощник читал';
        return;
    }
    putRecord(msg, print, after);
    entry.ok = true;
    saveChat();
    const moved = after.last.moved.map(x => `${x.key} ${x.delta > 0 ? '+' : ''}${x.delta}`).join(', ');
    log.info(`ответ #${index}: ${after.stage}${after.last.blocked ? ` (не пустили в ${after.last.blocked.stage})` : ''}; ${moved || 'без сдвигов'}`);
}
