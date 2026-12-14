/*
 * «У меня проблема!» — файл для разработчика (как в Hearthtide): версии, браузер и экран, настройки, модели,
 * сколько чужих вставок в промпте (без названий: какие расширения стоят — личное), как прошли чтения, ошибки и записи.
 * Обычный журнал: НЕТ переписки, карточки, персоны, лорбука, текста ответов помощника (только их устройство),
 * ключей и токенов, ссылок и адресов, названий профилей.
 * Подробный (галочка «Подробно»): плюс история чата, три последних запроса к помощнику и его ответы целиком,
 * скрытая заметка для основной модели, память пары и записи по ответам — чтобы разобрать, что именно пошло не так.
 * В обоих: ключи, ссылки, адреса, пути и названия профилей вырезаны, имена заменены на {{char}} и {{user}}.
 */
import { ID, TITLE, VERSION, ctx, shortName } from './const.js';
import { clearLog, logEntries, journalScope } from './log.js';
import { allModules } from './modules.js';
import { settings } from './settings.js';
import { readExchanges, readHistory } from './reader.js';
import { lastPrompts } from './prompt.js';
import { isNarration, isOpening, lastBotIndex, lastReadBefore, pinsOf, recordOf, repliesSince, stateNow } from './store.js';
import { decisionScenes, profile } from '../modules/personality/model.js';
import { readTag } from './tag.js';

// #region Чистка

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Убрать из текста всё личное и секретное.
 * @param {string} text
 * @param {{ names?: [string, string][], profiles?: string[] }} o names — [имя, замена]; profiles — названия профилей
 */
export function scrub(text, { names = [], profiles = [] } = {}) {
    let s = String(text ?? '');
    // ключи и токены — первыми, пока они целые
    s = s.replace(/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [скрыто]');
    s = s.replace(/\b(api[_-]?key|access[_-]?token|token|secret|password|passwd|authorization|x-api-key)\b(\s*["']?\s*[:=]\s*["']?)(?!(?:Bearer|Basic|Token) \[скрыто\])[^\s"',;]+/gi, '$1$2[скрыто]');
    s = s.replace(/\b(?:sk|rk|pk|ak|xai|gsk|hf)[-_][A-Za-z0-9_-]{10,}/g, '[скрыто]');
    s = s.replace(/\bAIza[A-Za-z0-9_-]{20,}/g, '[скрыто]');
    s = s.replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[скрыто]');
    s = s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]');   // id профилей и чатов
    // ссылки, почта, адреса, пути
    s = s.replace(/\b(?:https?|wss?|ftp):\/\/[^\s"'<>)\]]+/gi, '[ссылка]');
    s = s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[почта]');
    s = s.replace(/(?<![\/\w.])\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[адрес]');   // не версии вроде Chrome/131.0.0.0
    s = s.replace(/\b(?:[a-z0-9-]+\.)+(?:com|net|org|ru|my|io|ai|dev|app|xyz|me|co|su|ua|kz|by|de|uk|info|pro|cc|gg|tv|site|online|cloud|tech|link|top)\b(?::\d+)?/gi, '[адрес]');
    s = s.replace(/\blocalhost(?::\d+)?\b/gi, '[адрес]');
    s = s.replace(/[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s]+/gi, '[путь]');
    s = s.replace(/\/(?:home|Users)\/[^/\s]+/g, '[путь]');
    // названия профилей и имена — длинные первыми
    // только целым словом: короткое название профиля внутри слов ролевой («антисептиком») не трогаем
    for (const p of [...profiles].filter(x => x && x.trim().length >= 2).sort((a, b) => b.length - a.length)) {
        s = s.replace(new RegExp(`(?<![\\p{L}\\d])${esc(p.trim())}(?![\\p{L}\\d])`, 'giu'), '[профиль]');
    }
    for (const [name, to] of [...names].filter(([n]) => n && n.length >= 2).sort((a, b) => b[0].length - a[0].length)) {
        // русские имена — и в падежах: «Вера» → «Веры», «Вере», «Верой»
        const cyr = /[а-яё]$/i.test(name) && name.length >= 4;
        const body = cyr ? `${esc(name.slice(0, -1))}\\p{L}{0,3}` : esc(name);
        s = s.replace(new RegExp(`(?<![\\p{L}\\d])${body}(?![\\p{L}\\d])`, 'giu'), to);
    }
    return s.replace(/\{\{(char|user)\}\}(?:\s+\{\{\1\}\})+/g, '{{$1}}');   // «Алексей Иванов» по словам → один {{char}}
}

/** Имена для замены: полное имя и каждое его слово от 3 букв */
function nameMap() {
    const c = ctx();
    const out = [];
    for (const [full, to] of [[c.name2, '{{char}}'], [c.name1, '{{user}}']]) {
        if (!full) continue;
        out.push([full, to], [shortName(full), to]);
        for (const w of String(full).split(/[\s,.-]+/)) if (w.length >= 3 && /\p{L}/u.test(w)) out.push([w, to]);   // «1850» из «… РИ 1850» — не имя
    }
    return out;
}

// #endregion

// #region Сборка

function profileInfo(id) {
    const cm = ctx().extensionSettings?.connectionManager;
    const p = (cm?.profiles || []).find(x => x.id === id);
    return p ? `${p.model || 'модель не указана'} · api ${p.api || '—'}` : null;
}

/** Браузер и система одной строкой, без полной строки User-Agent (в ней лишние подробности об устройстве) */
function browserName() {
    const ua = navigator.userAgent || '';
    const b = ua.match(/Edg\/(\d+)/) ? `Edge ${RegExp.$1}` : ua.match(/OPR\/(\d+)/) ? `Opera ${RegExp.$1}` : ua.match(/Firefox\/(\d+)/) ? `Firefox ${RegExp.$1}` : ua.match(/Chrome\/(\d+)/) ? `Chrome ${RegExp.$1}` : ua.match(/Version\/(\d+).*Safari/) ? `Safari ${RegExp.$1}` : 'другой';
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'другая';
    return `${b} · ${os}`;
}

async function stVersion() {
    try { const r = await fetch('/version'); const j = await r.json(); return j.pkgVersion || j.agent || '—'; } catch (e) { return '—'; }
}

/** Сколько чужих непустых вставок (setExtensionPrompt) сейчас идёт в промпт — без названий */
function injectors(c) {
    try {
        const all = c.extensionPrompts || {};
        return Object.entries(all).filter(([k, v]) => !k.startsWith(`${ID}_`) && String(v?.value ?? '').trim()).length;
    } catch (e) { return '?'; }
}

const cutText = (t, n) => { const x = String(t ?? '').trim(); return x.length > n ? `${x.slice(0, n)} …(ещё ${x.length - n} симв.)` : x; };
const indent = t => String(t).split('\n').map(l => `    ${l}`).join('\n');

/** Сколько всего в журнале: для подписи у кнопки */
export const journalSize = () => ({ notes: logEntries().length, reads: readHistory().length });

/** «Очистить журнал»: записи, чтения и сохранённые запросы — чтобы следующий файл был только про новую проблему */
export function clearJournal(all = false) {
    clearLog(all);
}

/** Психология без текста: сколько чего и с каким основанием */
function psyShape(m) {
    const p = Object.entries(m.portrait || {}).filter(([, x]) => x).map(([k, x]) => `${k}:${x.basis || '?'}/${x.sure || '?'}`).join(' ');
    const phases = (m.emotions || []).map(e => `${e.phase || e.stage}${e.basis === 'inferred' ? '*' : ''}`).join(' ');
    return `психология: портрет ${p || '—'} · чувств ${(m.emotions || []).length}${phases ? ` (${phases}; * — выведено)` : ''} · доверие по темам ${Array.isArray(m.trust) ? m.trust.length : m.trust ? 1 : 0} · нагрузка ${m.load ? 'есть' : 'нет'} · мотивов ${(m.motives || []).length} · не установлено ${(m.unknown || []).length} · рамок ${(m.continuity || []).length}`;
}

function typeShape(m, chat) {
    try {
        const pins = pinsOf('personality');
        const describe = actor => {
            const p = profile(m, actor, chat, pins);
            const n = p.scenes.reduce((sum, s) => sum + s.choices.length, 0);
            return `${p.scenes.length} (наблюдений ${n}, пересмотрено типов ${p.reviews.length}, обобщение ${p.pattern ? 'есть' : 'нет'})`;
        };
        return `типы личности: сцен в снимке ${decisionScenes(m, chat).length} · учтено у персонажа ${describe('char')} · у персоны ${describe('user')} · исключено сообщений ${Object.keys(pins.excluded || {}).length}`;
    } catch { return 'типы личности: не удалось разобрать снимок'; }
}

export async function buildReport({ detail = settings().reportDetail } = {}) {
    const scope = journalScope();
    const version = await stVersion();
    if (scope !== journalScope()) throw new Error('Чат сменился во время выгрузки журнала.');
    const c = ctx();
    const s = settings();
    const cm = c.extensionSettings?.connectionManager;
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const lines = [];
    const add = (...x) => lines.push(...x);

    add(`${TITLE} (${ID}) — журнал текущего чата для разработчика`,
        `Создан: ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
        `Версия расширения: ${VERSION} · SillyTavern: ${version}`,
        `Журнал: ${detail ? 'ПОДРОБНЫЙ — с историей чата и запросами к помощнику целиком' : 'обычный — без переписки, карточки, персоны и текста ответов помощника'}. Ключи, ссылки, адреса и названия профилей вырезаны, имена заменены на {{char}} и {{user}}.`,
        `Браузер: ${browserName()}`,
        `Экран: ${innerWidth}×${innerHeight}, масштаб ${devicePixelRatio || 1}${matchMedia?.('(pointer: coarse)').matches ? ', сенсорный' : ''} · вид окна: ${s.look === 'theme' ? 'тема таверны' : 'Smoked Glass'}`,
        '');

    add('[Настройки]',
        `язык заметок: ${s.lang}`,
        `включено: ${s.enabled ? 'да' : 'нет'} · строка в чате: ${s.showBlock ? `да (${({ top: 'сверху', middle: 'посередине', bottom: 'снизу' })[s.position] || s.position})` : 'нет'} · читает: ${Number(s.every) === 1 ? 'каждый ответ' : `раз в ${s.every}`} · помнит сообщений: ${s.depth}`,
        `модули: ${allModules().map(m => `${m.title} ${(s.modules?.[m.id] ?? m.defaultOn ?? true) ? 'вкл' : 'выкл'}`).join(', ')}`,
        `помощник: ${s.profile === 'auto' ? 'текущий профиль таверны' : 'выбран свой профиль'} · ${profileInfo(s.profile === 'auto' ? cm?.selectedProfile : s.profile) || 'без профиля Connection Manager (текущее подключение)'}`,
        `основная модель чата: ${profileInfo(cm?.selectedProfile) || 'без профиля'} · mainApi ${c.mainApi || '—'}`,
        '');

    // какие расширения стоят у человека — личное, в журнал не идёт; только сколько чужих вставок в промпте
    add('[Другие вставки в промпт]', `кроме Амортенции в промпт основной модели сейчас пишут вставок: ${injectors(c)} (чьи — не записывается)`, '');

    const chat = c.chat || [];
    const last = lastBotIndex();
    const bots = chat.map((m, i) => ({ m, i })).filter(x => x.m && !x.m.is_user && !x.m.is_system && !isOpening(x.i));
    const recent = bots.slice(-10);
    add('[Чат]',
        `сообщений: ${chat.length} · групповой: ${c.groupId ? 'да' : 'нет'} · ответов бота (без приветствия): ${bots.length}`,
        `прочитано ответов: ${bots.filter(x => recordOf(x.m)).length} · последнее чтение: ${last >= 0 && lastReadBefore(last + 1) >= 0 ? `#${lastReadBefore(last + 1)}` : '—'} · ответов с тех пор: ${last >= 0 && !recordOf(chat[last]) ? repliesSince(last) : 0}`,
        `скрытая строка в последних ${recent.length} ответах: ${recent.filter(x => readTag(x.m.mes)).length}`,
        '');

    const st = stateNow();
    if (st.ready) {
        const l = st.last || {};
        // без текста памяти: только устройство (сколько чего и каких видов)
        const open = st.open.filter(x => !x.end);
        const count = (list, key) => Object.entries(list.reduce((a, x) => ((a[x[key]] = (a[x[key]] || 0) + 1), a), {})).map(([k, n]) => `${k}×${n}`).join(', ') || '—';
        add('[Память пары сейчас] (без текста)',
            `заполнено: ${['status', 'dynamic', 'summary', 'outlook'].filter(k => st.rel[k]).join(', ') || '—'} · направление: ${st.rel.shift} · его: ${['feels', 'wants', 'hides', 'feeling'].filter(k => st.him[k]).join(', ') || '—'} · её: ${st.her.shown ? 'показано' : 'неясно'}`,
            `незавершённое: открыто ${open.length} (${count(open, 'kind')}) · закрыто ${st.open.length - open.length} (${count(st.open.filter(x => x.end), 'end')})`,
            `черты: ${st.traits.length} (его ${st.traits.filter(x => x.who === 'him').length}, её ${st.traits.filter(x => x.who === 'her').length}; ${count(st.traits, 'basis')}) · фактов ${st.facts.length} · событий ${st.events.length} · чтений всего ${st.turn} · карточка целиком в чтении ${st.full?.turn || '—'}`,
            `последнее чтение: ${l.first ? 'первое' : `ответов ${l.span || 1}`} · изменений ${(l.changes || []).length}${(l.skipped || []).length ? ` · отброшено: ${l.skipped.join(', ')}` : ''}`,
            ...(l.partial?.length ? [`последнее чтение неполное: нет ${l.partial.map(k => `[${k}]`).join(', ')}`] : []),
            `в архиве (не в заметке): открытого ${st.archive?.open?.length || 0} · черт ${st.archive?.traits?.length || 0} · фактов ${st.archive?.facts?.length || 0}`,
            ...(st.mods?.psychology ? [psyShape(st.mods.psychology)] : []),
            ...(st.mods?.personality ? [typeShape(st.mods.personality, chat)] : []),
            ...(st.legacy ? [`перенесено из 0.3: стадия ${st.legacy.stage} · ${st.legacy.close}/${st.legacy.attr}/${st.legacy.tension}`] : []),
            '');
    } else add('[Память пары сейчас]', 'ещё не прочитана', '');

    add('[Чтения помощника] (последние, новые снизу)');
    const reads = readHistory();
    if (!reads.length) add('с перезагрузки страницы чтений не было');
    for (const r of reads) {
        add(`${r.time} · ответ #${r.index} · ${r.first ? 'первое' : `ответов ${r.span}`}${r.full ? ' · карточка целиком' : ''} · скрытых строк ${r.notes} · ${r.model}${r.ms != null ? ` · ${(r.ms / 1000).toFixed(1)} с` : ''}${r.len != null ? ` · ответ ${r.len} симв.` : ''} · ${r.ok ? 'ок' : r.error ? `ошибка: ${r.error}` : r.ms == null ? 'идёт — журнал снят во время чтения' : 'не записано'}`);
        if (r.shape) add(`    ${r.shape}`);
    }
    add('');

    add('[Записи расширения]');
    const notes = logEntries();
    if (!notes.length) add('пусто');
    const hh = at => { const d = new Date(at); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':'); };
    for (const n of notes) {
        // изменения памяти и запросы с ответами — это текст ролевой: в обычном журнале только сами строки, без текста
        const text = n.level === 'event' && ['память', 'психология', 'типы личности'].includes(n.source) && !detail
            ? 'текст — только в подробном журнале' : n.text;
        add(`${hh(n.at)} ${n.level === 'error' ? 'ОШИБКА ' : n.level === 'warn' ? 'внимание ' : ''}${n.source}: ${text}`);
        if (detail && n.data) add(...n.data.split('\n').slice(0, 400).map(l => `    ${l}`));
    }
    add('');

    if (detail) {
        add('', '════════ ПОДРОБНО ════════', '');

        const sent = lastPrompts();
        add('[Скрытая заметка для основной модели — как ушла последней]', sent.state ? indent(sent.state) : 'пусто', '',
            '[Правило скрытой строки]', sent.rule ? indent(sent.rule) : 'пусто', '');

        if (st.ready) {
            add('[Память пары целиком]',
                indent(['status', 'dynamic', 'summary', 'outlook', 'shift'].map(k => `${k}: ${st.rel[k] || '—'}`).join('\n')),
                indent(['feels', 'wants', 'hides', 'feeling', 'cause'].map(k => `him.${k}: ${st.him[k] || '—'}`).join('\n')),
                indent(`her.shown: ${st.her.shown || 'неясно'}`));
            for (const x of st.open) add(indent(`${x.id} · ${x.kind} · ${x.who}${x.private ? ' · private' : ''} · ${x.end || 'open'} · ${x.text}${x.how ? ` — ${x.how}` : ''} (чтение ${x.since}${x.endTurn ? `→${x.endTurn}` : ''})`));
            for (const x of st.traits) add(indent(`${x.id} · ${x.who} · ${x.kind} · ${x.basis} · ${x.text}`));
            for (const f of st.facts.slice(-20)) add(indent(`факт (чтение ${f.turn}): ${f.text}`));
            add('');
        }

        add('[Записи по ответам] (номер · отношения · направление · открыто/черт/фактов · изменений)');
        const recs = chat.map((m, i) => ({ i, r: !m?.is_user && recordOf(m) })).filter(x => x.r);
        if (!recs.length) add('нет');
        for (const { i, r } of recs.slice(-20)) {
            const st2 = r.state;
            add(`#${i} · ${st2.rel?.status || '—'} · ${st2.rel?.shift || '—'} · ${(st2.open || []).filter(x => !x.end).length}/${(st2.traits || []).length}/${(st2.facts || []).length} · ${(st2.last?.changes || []).length}${st2.legacy ? ' · перенесено из 0.3' : ''}`);
        }
        add('');

        if (st.ready && st.mods && Object.keys(st.mods).length) add('[Модули — их состояние]', indent(JSON.stringify(st.mods, null, 2)), '');
        const pins = c.chatMetadata?.[ID]?.pins;
        if (pins && Object.values(pins).some(p => Object.keys(p?.portrait || {}).length || Object.keys(p?.excluded || {}).length)) add('[Закреплено и исключено вручную в этом чате]', indent(JSON.stringify(pins, null, 2)), '');

        add('[Запросы к помощнику — три последних целиком, старые сверху]');
        const ex = readExchanges();
        if (!ex.length) add('с перезагрузки страницы запросов не было');
        for (const e of ex) {
            add(`── ${e.time} · ответ #${e.index} · ${e.model}${e.error ? ` · ошибка: ${e.error}` : ''}`);
            for (const m of e.messages || []) add(`  <${m.role}>`, indent(cutText(m.content, 30000)));
            add('  <ответ помощника>', e.text != null ? indent(cutText(e.text, 8000)) : e.error ? '    — не пришёл —' : '    — ещё идёт: журнал снят во время чтения —', '');
        }

        add('[История чата — последние 30 сообщений]');
        const from = Math.max(0, chat.length - 30);
        for (let i = from; i < chat.length; i++) {
            const m = chat[i];
            if (!m) continue;
            const who = m.is_user ? '{{user}}' : isNarration(m) ? `вставка «${m.name || '?'}»` : '{{char}}';
            const flags = [m.is_system && !isNarration(m) ? 'скрыто' : '', isOpening(i) && !m.is_user ? 'приветствие' : '', recordOf(m) ? 'прочитано' : '', (m.swipes?.length || 0) > 1 ? `свайп ${(m.swipe_id ?? 0) + 1}/${m.swipes.length}` : ''].filter(Boolean).join(', ');
            const tag = !m.is_user ? readTag(m.mes) : null;
            add(`── #${i} · ${who}${flags ? ` · ${flags}` : ''}${tag ? ` · скрытая строка: ${tag.feeling}${tag.cause ? ` | ${tag.cause}` : ''}` : ''}`,
                indent(cutText(String(m.mes || '').replace(/<!--[\s\S]*?-->/g, '').trim(), 2500)), '');
        }
    }

    return scrub(lines.join('\n'), { names: nameMap(), profiles: (cm?.profiles || []).map(p => p.name) });
}

export async function downloadReport() {
    const text = await buildReport();
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = `amortentia-report-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return text;
}

// #endregion
