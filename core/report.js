/*
 * «У меня проблема!» — файл для разработчика (как в Hearthtide): версии, настройки, модели, как прошли чтения
 * помощника, ошибки и записи расширения.
 * Чего в нём НЕТ: переписки, карточки, персоны, лорбука, текста ответов помощника (только их устройство: какие
 * секции и ключи пришли, сдвиги числами), ключей и токенов, ссылок и адресов, названий профилей.
 * Имена персонажа и твоё заменены на {{char}} и {{user}}. Перед сохранением весь текст проходит scrub().
 */
import { ID, TITLE, VERSION, ctx } from './const.js';
import { logNotes } from './log.js';
import { allModules } from './modules.js';
import { settings } from './settings.js';
import { STAGE, weatherOf } from './engine.js';
import { readHistory } from './reader.js';
import { isOpening, lastBotIndex, lastReadBefore, recordOf, repliesSince, stateNow } from './store.js';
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
    // ссылки, почта, адреса, пути
    s = s.replace(/\b(?:https?|wss?|ftp):\/\/[^\s"'<>)\]]+/gi, '[ссылка]');
    s = s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[почта]');
    s = s.replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[адрес]');
    s = s.replace(/\b(?:[a-z0-9-]+\.)+(?:com|net|org|ru|my|io|ai|dev|app|xyz|me|co|su|ua|kz|by|de|uk|info|pro|cc|gg|tv|site|online|cloud|tech|link|top)\b(?::\d+)?/gi, '[адрес]');
    s = s.replace(/\blocalhost(?::\d+)?\b/gi, '[адрес]');
    s = s.replace(/[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s]+/gi, '[путь]');
    s = s.replace(/\/(?:home|Users)\/[^/\s]+/g, '[путь]');
    // названия профилей и имена — длинные первыми
    for (const p of [...profiles].filter(Boolean).sort((a, b) => b.length - a.length)) s = s.replace(new RegExp(esc(p), 'gi'), '[профиль]');
    for (const [name, to] of [...names].filter(([n]) => n && n.length >= 2).sort((a, b) => b[0].length - a[0].length)) {
        s = s.replace(new RegExp(`(?<![\\p{L}\\d])${esc(name)}(?![\\p{L}\\d])`, 'giu'), to);
    }
    return s;
}

/** Имена для замены: полное имя и каждое его слово от 3 букв */
function nameMap() {
    const c = ctx();
    const out = [];
    for (const [full, to] of [[c.name2, '{{char}}'], [c.name1, '{{user}}']]) {
        if (!full) continue;
        out.push([full, to]);
        for (const w of String(full).split(/[\s,.-]+/)) if (w.length >= 3) out.push([w, to]);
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

async function stVersion() {
    try { const r = await fetch('/version'); const j = await r.json(); return j.pkgVersion || j.agent || '—'; } catch (e) { return '—'; }
}

export async function buildReport() {
    const c = ctx();
    const s = settings();
    const cm = c.extensionSettings?.connectionManager;
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const lines = [];
    const add = (...x) => lines.push(...x);

    add(`${TITLE} (${ID}) — журнал для разработчика`,
        `Создан: ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
        `Версия расширения: ${VERSION} · SillyTavern: ${await stVersion()}`,
        'Здесь нет переписки, карточки, персоны, лорбука, текста ответов помощника, ключей, ссылок и названий профилей. Имена заменены на {{char}} и {{user}}.',
        '');

    add('[Настройки]',
        `включено: ${s.enabled ? 'да' : 'нет'} · строка в чате: ${s.showBlock ? `да (${({ top: 'сверху', middle: 'посередине', bottom: 'снизу' })[s.position] || s.position})` : 'нет'} · читает: ${Number(s.every) === 1 ? 'каждый ответ' : `раз в ${s.every}`} · помнит сообщений: ${s.depth}`,
        `модули: ${allModules().map(m => `${m.title} ${(s.modules?.[m.id] ?? m.defaultOn ?? true) ? 'вкл' : 'выкл'}`).join(', ')}`,
        `помощник: ${s.profile === 'auto' ? 'текущий профиль таверны' : 'выбран свой профиль'} · ${profileInfo(s.profile === 'auto' ? cm?.selectedProfile : s.profile) || 'без профиля Connection Manager (текущее подключение)'}`,
        `основная модель чата: ${profileInfo(cm?.selectedProfile) || 'без профиля'} · mainApi ${c.mainApi || '—'}`,
        '');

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
        add('[Отношения сейчас]',
            `стадия: ${st.stage} (${STAGE[st.stage]?.label || '?'}) · близость ${st.close} · влечение ${st.attr} · напряжение ${st.tension} (${weatherOf(st.tension).label})`,
            `вехи: ${Object.keys(st.milestones || {}).join(', ') || '—'} · событий в памяти: ${(st.events || []).length} · чтений всего: ${st.turn}`,
            `последнее чтение: ${l.first ? 'первое' : `ответов ${l.span || 1}`} · сдвиги: ${(l.moved || []).map(x => `${x.key} ${x.delta > 0 ? '+' : ''}${x.delta}`).join(', ') || 'нет'}${l.blocked ? ` · не пустили в ${l.blocked.stage}` : ''}`,
            '');
    } else add('[Отношения сейчас]', 'ещё не прочитаны', '');

    add('[Чтения помощника] (последние, новые снизу)');
    const reads = readHistory();
    if (!reads.length) add('с перезагрузки страницы чтений не было');
    for (const r of reads) {
        add(`${r.time} · ответ #${r.index} · ${r.first ? 'первое' : `ответов ${r.span}`} · скрытых строк ${r.notes} · ${r.model}${r.ms != null ? ` · ${(r.ms / 1000).toFixed(1)} с` : ''}${r.len != null ? ` · ответ ${r.len} симв.` : ''} · ${r.ok ? 'ок' : `ошибка: ${r.error}`}`);
        if (r.shape) add(`    ${r.shape}`);
    }
    add('');

    add('[Записи расширения]');
    const notes = logNotes();
    if (!notes.length) add('пусто');
    for (const n of notes) add(`${n.time} ${n.kind === 'error' ? 'ОШИБКА ' : n.kind === 'warn' ? 'внимание ' : ''}${n.text}`);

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
