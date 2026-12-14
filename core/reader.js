/*
 * Чтение: помощник читает историю и прежнюю память, ядро и модули применяют его секции, запись ложится на ответ.
 * Приветствие не читается — всё начинается с первого ответа на сообщение игрока (как в Hearthtide).
 * Дальше помощник читает раз в N ответов (настройка «Читает историю»): за один запрос — все ответы с прошлого
 * чтения, со всеми скрытыми строками основной модели. Один запрос, сколько бы модулей ни было включено.
 */
import { ID, ctx, shortName } from './const.js';
import { log, journalBuffer, journalScope } from './log.js';
import { settings, isActive } from './settings.js';
import { activeModules, call, modState } from './modules.js';
import { applyTurn, parseMemory, parseSections } from './engine.js';
import { buildHelperMessages } from './prompt.js';
import { RETRY } from '../modules/personality/prompts.js';
import { redactChoices, gatherSources, hintFor, reasonOf, resolveProfile, sendSide, sourcesHash, sourcesLine } from './side.js';
import { storyTimeAt, timeNote } from './clock.js';
import { checkLanguage } from './language.js';
import { readTag } from './tag.js';
import { anchorOf, sourceLocator, isNarration, isOpening, isRead, lastReadBefore, lastUserBefore, pinsOf, printOf, putRecord, repliesSince, saveChat, stateBefore } from './store.js';

let languageError = null;    // напоминание при следующем чтении того же чата
let job = null;                 // { index, ctl }
let next = null;                // ответ, который прочитать сразу после текущего чтения
const FULL_EVERY = 10;          // раз во столько чтений помощник снова видит карточку и персону целиком
const SECTIONS = ['NOW', 'HIM', 'HER', 'OPEN', 'TRAITS', 'FACTS'];
const hasMemory = sections => SECTIONS.some(k => k in sections);
/** Без этих секций чтение неполное: отношения и чувства есть в каждом ответе, секции модулей — тоже */
const REQUIRED = ['NOW', 'HIM'];
/** Чего не хватает в ответе: обязательные секции и секции включённых модулей */
export function missingOf(sections, modSections = []) {
    return [...REQUIRED, ...modSections].filter(k => !(k in sections));
}
export const readHistory = () => journalBuffer().history.slice();
export const readExchanges = () => journalBuffer().exchanges.slice();
export function clearReadHistory() {
    const { history, exchanges } = journalBuffer();
    history.length = 0; exchanges.length = 0;
}
function remember(entry) {
    const { history } = journalBuffer();
    const d = new Date();
    entry.time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
    history.push(entry);
    if (history.length > 12) history.shift();
}

/** Устройство ответа помощника без его текста: секции, ключи, направление, id пунктов и их виды */
export function shapeOf(sections) {
    return Object.entries(sections).map(([name, lines]) => {
        const counts = new Map();
        const vals = [];
        for (const line of lines) {
            const m = String(line).match(/^([A-Za-z_]+)\s*[:=]\s*(.*)$/);
            const key = m ? m[1].toLowerCase() : '?';
            counts.set(key, (counts.get(key) || 0) + 1);
            if (!m) continue;
            const first = m[2].split('|')[0].trim().toLowerCase();
            if (name === 'NOW' && key === 'shift') vals.push(`shift=${first.match(/[a-z]+/)?.[0] || '?'}`);
            else if ((name === 'OPEN' || name === 'TRAITS') && key !== 'add') vals.push(`${key}=${first.match(/^[tw]\d+/)?.[0] || '?'}`);
            else if ((name === 'OPEN' || name === 'TRAITS') && key === 'add') vals.push(`+${first.match(/^[a-z]+/)?.[0] || '?'}`);
        }
        const keys = [...counts].map(([k, n]) => (n > 1 ? `${k}×${n}` : k)).join(', ');
        return `[${name}] ${keys}${vals.length ? ` (${vals.join(' ')})` : ''}`;
    }).join(' ') || 'пустой ответ';
}
const watchers = new Set();
export const onReading = fn => watchers.add(fn);
const ping = () => { for (const fn of watchers) { try { fn(); } catch (e) { console.error(e); } } };

export const readingNow = () => job?.index ?? null;

/** Чтение закончилось: { index, state } — записано, { index, error } — не вышло (для уведомлений) */
const doneWatchers = new Set();
export const onReadDone = fn => doneWatchers.add(fn);
const done = info => { for (const fn of doneWatchers) { try { fn(info); } catch (e) { console.error(e); } } };
export const failureOf = index => journalBuffer().failed.get(index) || null;

export function stopReading() {
    next = null;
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
    if (!isActive() || !msg || msg.is_user || msg.is_system || isNarration(msg)) return;
    if (isOpening(index)) { log.event(`ответ #${index}: приветствие не читается — чтение начнётся с первого ответа на твоё сообщение`, 'чтение'); return; }
    if (!again && isRead(msg)) { log.event(`ответ #${index}: этот текст уже прочитан — без запроса`, 'чтение'); return; }
    const left = again ? 0 : repliesLeft(index);
    if (left > 0) {
        const every = Number(settings().every) || 1;
        log.event(`ответ #${index}: не читаю — до чтения ещё ${left} ${left === 1 ? 'ответ' : left < 5 ? 'ответа' : 'ответов'} (стоит «раз в ${every}»); заметка основной модели — из прошлой памяти`, 'чтение');
        return;
    }
    // идёт чтение более раннего ответа (помощник медленный, игрок пишет быстро): не выбрасываем почти готовый
    // запрос — дочитываем его, а этот ответ читаем сразу следом (новое чтение охватит всё с того места)
    if (job && !again && sourceLocator(ctx().chat)(job.anchor) === index) return;     // этот ответ уже читается
    if (job && !again && job.index < index) {
        if (next?.index !== index) log.event(`ответ #${index}: дочитываю #${job.index}, этот прочитаю сразу следом`, 'чтение');
        next = anchorOf(msg, index);
        return;
    }
    if (job) job.ctl.abort();
    next = null;
    const { failed } = journalBuffer();
    failed.delete(index);
    const mine = { index, anchor: anchorOf(msg, index), scope: journalScope(), ctl: new AbortController() };
    job = mine;
    ping();
    run(index, mine.ctl.signal, mine)
        .catch(e => {
            if (mine.scope !== journalScope()) return;
            if (mine.ctl.signal.aborted) { if (mine.entry && !mine.entry.error) mine.entry.error = 'отменено: чат перезагрузился или сменился'; log.warn(`ответ #${index}: чтение прервано — чат перезагрузился, сменился или пошёл новый ответ. При необходимости нажмите «Перечитать»`); return; }
            const why = reasonOf(e);
            failed.set(index, why);
            const hint = hintFor(why);
            log.error(`ответ #${index} не прочитан: ${why}${hint ? `. Что делать: ${hint}` : ''}`, 'чтение', e);
            done({ index, error: why });
            if (mine.entry) { mine.entry.ok = false; mine.entry.error = why; }
            if (mine.exchange) mine.exchange.error = why;
        })
        .finally(() => {
            if (job !== mine) return;
            job = null;
            ping();
            const later = next;
            next = null;
            if (later) {
                const live = sourceLocator(ctx().chat)(later);
                if (live >= 0) readReply(live);
            }
        });
}

/**
 * Ответ оборвался: помощник закрывал секции ([/NOW]…), а последняя осталась незакрытой и последняя строка
 * без точки → эту строку не берём (в ней обрывок вроде «выгнал Ольгу с»). Возвращает отброшенную строку.
 */
function cutLine(text, sections) {
    const t = String(text || '').trim();
    if (!t || !/\[\/[A-Za-z_]+\]/.test(t) || /\[\/[A-Za-z_]+\]$/.test(t)) return '';
    const lastLine = t.split(/\r?\n/).pop().trim();
    if (/[.!?…»")\]]$/.test(lastLine)) return '';
    for (const lines of Object.values(sections)) {
        if (lines.length && lastLine.endsWith(lines[lines.length - 1])) { lines.pop(); return lastLine; }
    }
    return '';
}

/** Что изменило чтение — одной строкой, без текста ролевой (он в подробностях) */
function summaryOf(last) {
    const parts = [];
    if (last.first) parts.push('память заполнена с нуля');
    if (last.updated?.length) parts.push(`обновлено: ${last.updated.join(', ')}`);
    const count = (types, word) => { const n = (last.changes || []).filter(c => types.includes(c.type)).length; if (n) parts.push(`${word} ${n}`); };
    count(['add'], 'новых пунктов');
    count(['done', 'dropped', 'broken'], 'закрыто пунктов');
    count(['change'], 'изменилось пунктов');
    count(['trait'], 'черт');
    count(['fact'], 'фактов');
    const byMod = {};
    for (const n of last.mods || []) byMod[n.module] = (byMod[n.module] || 0) + 1;
    for (const [id, n] of Object.entries(byMod)) parts.push(`${id === 'psychology' ? 'психология' : id}: изменений ${n}`);
    if (last.skipped?.length) parts.push(`отброшено ${last.skipped.length} (повторы или неверные номера)`);
    return parts.length ? parts.join(' · ') : 'ничего не поменялось — день без перемен, заметка прежняя';
}
function detailOf(state) {
    const l = state.last;
    const lines = [];
    if (l.updated?.length) lines.push('Обновлено:', ...l.updated.map(k => `  · ${k}`));
    if (l.changes?.length) lines.push('Изменения:', ...l.changes.map(c => `  · ${c.text}`));
    if (l.mods?.length) lines.push('Модули:', ...l.mods.map(c => `  · ${c.text}${c.why ? ` (почему: ${c.why})` : ''}`));
    if (l.skipped?.length) lines.push('Отброшено:', ...l.skipped.map(x => `  · ${x}`));
    if (l.partial?.length) lines.push(`Неполный ответ: нет ${l.partial.map(k => `[${k}]`).join(', ')}`);
    lines.push('', `Сейчас: ${state.rel.status || '—'} · ${state.rel.dynamic || '—'}`, `Открыто пунктов: ${state.open.filter(x => !x.end).length} · черт: ${state.traits.length} · фактов: ${state.facts.length}`);
    return lines.join('\n');
}

async function run(index, signal, mine = {}) {
    const stopped = () => signal.aborted || mine.scope !== journalScope();
    const lang = settings().lang;
    const profile = await resolveProfile(settings().profile);
    if (stopped()) return;
    if (profile.error) throw new Error(profile.error);

    const c = ctx();
    index = sourceLocator(c.chat)(mine.anchor);
    if (index < 0) return;
    mine.index = index;
    const msg = c.chat[index];
    const chatId = c.getCurrentChatId?.();
    const print = printOf(msg.mes);
    const before = stateBefore(index);
    // A reread starts before the reply. A missing or malformed optional section
    // must not erase a good portrait already saved for this exact swipe.
    const existing = msg.extra?.[ID]?.[print];
    const previousTypes = existing?.swipe === (msg.swipe_id ?? 0) ? existing.state?.mods?.personality : null;
    const first = !before.ready;
    // всё с прошлого чтения — новое: все ответы и все скрытые строки основной модели за это время
    const lastRead = lastReadBefore(index);
    const span = first ? 1 : Math.max(1, repliesSince(index));
    const notes = [];
    for (let i = lastRead + 1; i <= index; i++) {
        const m = c.chat[i];
        if (m && !m.is_user && !m.is_system && !isOpening(i)) { const t = readTag(m.mes, lang); if (t) notes.push(t); }
    }
    const tag = readTag(msg.mes, lang);
    const langSlip = languageError?.chat === mine.scope && languageError.lang === lang;
    const mods = activeModules();
    const types = mods.some(m => m.section === 'TYPES');

    // A manual reread of the same swipe must see previously accepted choices.
    // Review their interpretations without duplicating or losing the old sources.
    if (types && previousTypes?.scenes?.length) before.mods.personality = structuredClone(previousTypes);
    const depth = Number(settings().depth) || 10;
    // «новое» — всё после прошлого чтения (или, если его не было, последнее сообщение игрока и этот ответ);
    // помощник видит всё новое целиком плюс немного истории до него
    const newFrom = first ? null : (lastRead >= 0 ? lastRead : lastUserBefore(index) - 1);
    const need = newFrom === null ? 0 : index - newFrom + 2;
    // карточка и персона целиком — в первом чтении, раз в FULL_EVERY чтений и сразу после их правки
    let full = first || (before.turn || 0) - (before.full?.turn || 0) >= FULL_EVERY - 1;
    const sources = await gatherSources(index, Math.max(first ? 20 : depth, need), newFrom, { full, types });
    if (stopped()) return;
    const tasks = mods.map(m => ({ section: m.section, task: call(m, 'ask', {
        state: before, mod: modState(before, m), first, pins: pinsOf(m.id), sources, lang, langSlip,
    }, '') })).filter(t => t.task);
    const hash = sourcesHash(sources);
    if (!full && before.full?.hash && before.full.hash !== hash) full = true;
    if (!full && !before.full?.hash) full = true;     // старая запись (до 0.4): карточку целиком помощник ещё не видел
    // время сюжета (Almanac): сколько прошло с прошлого чтения — от этого зависят стадии чувств
    const storyNow = storyTimeAt(index);
    const time = timeNote(storyNow, before.time ?? null);
    const messages = buildHelperMessages({ state: before, lang, langSlip, first, full, span, sources, notes, tasks, time, char: shortName(c.name2), user: shortName(c.name1) });

    const model = profile.model || (profile.direct ? 'текущее подключение таверны' : 'профиль без модели');
    const what = first ? 'первое чтение: карточка, персона и начало истории' : `${span === 1 ? 'новый ответ' : `ответы с #${lastRead + 1} по #${index} (${span})`}${full ? ', карточка и персона целиком' : ''}`;
    log.info(`читаю ответ #${index}: ${what} · скрытых строк ${notes.length}${mods.length ? ` · модули: ${mods.map(m => m.title).join(', ')}` : ''}`, 'чтение', `Источники: ${sourcesLine(sources, full)}`);
    const entry = { index, first, full, span, notes: notes.length, model, ok: false, error: '', ms: null, len: null, shape: '' };
    mine.entry = entry;
    remember(entry);
    const exchange = { time: entry.time, index, model, messages, text: null, error: '' };
    mine.exchange = exchange;
    const { exchanges } = journalBuffer();
    exchanges.push(exchange);
    if (exchanges.length > 3) exchanges.shift();
    const t0 = Date.now();
    const ask = (msgs, why) => sendSide(profile, msgs, signal, types && span >= 3 ? 5600 : 4000, { source: 'помощник', reason: `ответ #${index}${why}` });
    let text = await ask(messages, '');
    if (stopped()) { entry.error = 'отменено'; return; }
    let sections = parseSections(text);
    const modSections = mods.filter(m => !m.optional && tasks.some(t => t.section === m.section)).map(m => m.section);
    // сломанный или неполный ответ (нет секций вовсе или нет обязательных) — один повтор с напоминанием о формате
    let missing = missingOf(sections, modSections);
    if (missing.length && !signal.aborted && !(previousTypes?.scenes?.length && missing.length === 1 && missing[0] === 'TYPES')) {
        const none = !hasMemory(sections);
        log.warn(`ответ #${index}: ${none ? 'помощник ответил не по формату (нет секций [NOW], [HIM]…)' : `в ответе помощника нет ${missing.map(k => `[${k}]`).join(', ')}`} — повторяю с напоминанием`, 'чтение', redactChoices(text));
        const again = messages.map(m => ({ ...m }));
        again[again.length - 1].content += `\n\nYour previous reply ${none ? 'did not use the sections' : `had no ${missing.map(k => `[${k}]`).join(', ')} section`}. Reply again with every section header exactly as described, even when a section has nothing new (write the header and "same"), and nothing else: no thinking, no comments.`;
        if (types) again.at(-1).content += '\n' + RETRY;
        text = await ask(again, ', повтор');
        if (stopped()) { entry.error = 'отменено'; return; }
        sections = parseSections(text);
        missing = missingOf(sections, modSections);
    }
    // ответ оборвался на полуслове (лимит или обрыв связи) — последнюю строку не берём, она неполная
    const cut = cutLine(text, sections);
    if (cut) log.warn(`ответ #${index}: ответ помощника оборвался — последнюю неполную строку не беру`, 'чтение', redactChoices(cut));
    exchange.text = redactChoices(text);
    entry.ms = Date.now() - t0;
    entry.len = text.length;
    if (signal.aborted) { entry.error = 'отменено'; log.warn(`ответ #${index}: чтение отменено — чат перезагрузился, сменился или пошёл новый ответ`); return; }

    entry.shape = shapeOf(sections);
    if (!hasMemory(sections)) throw new Error('в ответе помощника нет секций памяти ([NOW], [HIM], [OPEN]…)');
    // частичный ответ: что пришло — применяем, чего нет — остаётся как было; чтение помечено как неполное
    entry.partial = missing;
    if (missing.length) log.warn(`ответ #${index}: ответ помощника неполный — нет ${missing.map(k => `[${k}]`).join(', ')}; эти части памяти остались прежними`, 'чтение', redactChoices(text));
    // Не затираем память другой локалью и не запускаем отдельный запрос на перевод.
    if (settings().lang !== lang) throw new Error('язык изменился во время чтения, нажмите «Повторить»');
    const { accepted, wrong, hasCoreText } = checkLanguage(sections, lang);
    if (wrong.length) {
        languageError = { chat: mine.scope, lang };
        if (!hasCoreText && wrong.some(key => !key.startsWith('TYPES.') && (first || !key.startsWith('PSY.')))) {
            throw new Error(`заметки не на выбранном языке (${wrong.join(', ')}), нажмите «Повторить»`);
        }
        log.warn(`ответ #${index}: пропущены строки на другом языке (${wrong.join(', ')})`, 'чтение');
        sections = accepted;
    } else if (langSlip) languageError = null;
    const after = applyTurn(before, parseMemory(sections), { first, tag, span, lang, fullHash: full ? hash : '' });
    if (wrong.length) after.last.skipped.push(`другой язык: ${wrong.join(', ')}`);
    if (storyNow != null) after.time = storyNow;

    if (previousTypes && !types) after.mods.personality = structuredClone(previousTypes);
    for (const m of mods) {
        const lines = sections[m.section] || [];
        const notes = call(m, 'apply', { state: after, mod: modState(after, m), lines, first, lang, sources, index, previousTypes, pins: pinsOf(m.id) }, []);
        if (Array.isArray(notes)) after.last.mods.push(...notes.map(x => ({ ...x, module: m.id })));
    }

    // пока помощник думал, ответ могли пролистать, удалить или переписать
    // другие расширения перезагружают чат (новые объекты сообщений) — сверяем чат, свайп и текст, а не сам объект
    const cc = ctx();
    const liveIndex = sourceLocator(cc.chat || [])(mine.anchor);
    const now = cc.chat?.[liveIndex];
    if (stopped() || (chatId && cc.getCurrentChatId?.() !== chatId) || !now) {
        log.warn(`ответ #${index} сменился, пока помощник читал — результат не записан`);
        entry.error = 'ответ сменился, пока помощник читал';
        return;
    }
    if (index !== liveIndex) {
        log.event(`Ответ #${index} переместился на #${liveIndex}. Сохраняю чтение на исходном сообщении.`, 'чтение');
        index = mine.index = entry.index = exchange.index = liveIndex;
    }
    putRecord(now, print, after);
    entry.ok = true;
    saveChat();
    after.last.partial = missing;
    log.info(`ответ #${index} прочитан${missing.length ? ' не полностью' : ''} за ${(entry.ms / 1000).toFixed(1)} с: ${summaryOf(after.last)}`, 'чтение', detailOf(after));
    done({ index, state: after });
}
