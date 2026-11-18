/*
 * «У меня проблема!» — файл для разработчика (как в Hearthtide): версии, браузер и экран, настройки, модели,
 * другие включённые расширения, как прошли чтения помощника, ошибки и записи расширения.
 * Обычный журнал: НЕТ переписки, карточки, персоны, лорбука, текста ответов помощника (только их устройство),
 * ключей и токенов, ссылок и адресов, названий профилей.
 * Подробный (галочка «Подробно»): плюс история чата, три последних запроса к помощнику и его ответы целиком,
 * скрытый блок для основной модели, записи отношений по ответам — чтобы разобрать, что именно пошло не так.
 * В обоих: ключи, ссылки, адреса, пути и названия профилей вырезаны, имена заменены на {{char}} и {{user}}.
 */
import { ID, TITLE, VERSION, ctx, shortName } from './const.js';
import { clearLog, logNotes } from './log.js';
import { allModules } from './modules.js';
import { settings } from './settings.js';
import { STAGE, weatherOf } from './engine.js';
import { clearReadHistory, readExchanges, readHistory } from './reader.js';
import { lastPrompts } from './prompt.js';
import { isNarration, isOpening, lastBotIndex, lastReadBefore, recordOf, repliesSince, stateNow } from './store.js';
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
    s = s.replace(/(?<![\/\w.])\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[адрес]');   // не версии вроде Chrome/131.0.0.0
    s = s.replace(/\b(?:[a-z0-9-]+\.)+(?:com|net|org|ru|my|io|ai|dev|app|xyz|me|co|su|ua|kz|by|de|uk|info|pro|cc|gg|tv|site|online|cloud|tech|link|top)\b(?::\d+)?/gi, '[адрес]');
    s = s.replace(/\blocalhost(?::\d+)?\b/gi, '[адрес]');
    s = s.replace(/[A-Za-z]:\\(?:Users|Documents and Settings)\\[^\\\s]+/gi, '[путь]');
    s = s.replace(/\/(?:home|Users)\/[^/\s]+/g, '[путь]');
    // названия профилей и имена — длинные первыми
    for (const p of [...profiles].filter(Boolean).sort((a, b) => b.length - a.length)) s = s.replace(new RegExp(esc(p), 'gi'), '[профиль]');
    for (const [name, to] of [...names].filter(([n]) => n && n.length >= 2).sort((a, b) => b[0].length - a[0].length)) {
        // русские имена — и в падежах: «Нина» → «Нины», «Нине», «Ниной»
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

async function stVersion() {
    try { const r = await fetch('/version'); const j = await r.json(); return j.pkgVersion || j.agent || '—'; } catch (e) { return '—'; }
}

/** Другие включённые сторонние расширения — по названию из их manifest.json (конфликты видно сразу) */
async function otherExtensions() {
    try {
        const ext = await import('../../../../extensions.js');
        const off = new Set(ext.extension_settings?.disabledExtensions || []);
        const list = (ext.extensionNames || []).filter(n => n.startsWith('third-party/') && !off.has(n) && !/\/Amortentia$/i.test(n));
        const named = await Promise.all(list.map(async n => {
            try { const m = await (await fetch(`/scripts/extensions/${n}/manifest.json`)).json(); return `${m.display_name || n.slice(12)}${m.version ? ` ${m.version}` : ''}`; } catch (e) { return n.slice(12); }
        }));
        return named.sort((a, b) => a.localeCompare(b));
    } catch (e) { return null; }
}

const cutText = (t, n) => { const x = String(t ?? '').trim(); return x.length > n ? `${x.slice(0, n)} …(ещё ${x.length - n} симв.)` : x; };
const indent = t => String(t).split('\n').map(l => `    ${l}`).join('\n');

/** Сколько всего в журнале: для подписи у кнопки */
export const journalSize = () => ({ notes: logNotes().length, reads: readHistory().length });

/** «Очистить журнал»: записи, чтения и сохранённые запросы — чтобы следующий файл был только про новую проблему */
export function clearJournal() {
    clearLog();
    clearReadHistory();
}

export async function buildReport({ detail = settings().reportDetail } = {}) {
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
        `Журнал: ${detail ? 'ПОДРОБНЫЙ — с историей чата и запросами к помощнику целиком' : 'обычный — без переписки, карточки, персоны и текста ответов помощника'}. Ключи, ссылки, адреса и названия профилей вырезаны, имена заменены на {{char}} и {{user}}.`,
        `Браузер: ${navigator.userAgent}`,
        `Экран: ${innerWidth}×${innerHeight}, масштаб ${devicePixelRatio || 1}${matchMedia?.('(pointer: coarse)').matches ? ', сенсорный' : ''} · вид окна: ${s.look === 'theme' ? 'тема таверны' : 'Smoked Glass'}`,
        '');

    add('[Настройки]',
        `включено: ${s.enabled ? 'да' : 'нет'} · строка в чате: ${s.showBlock ? `да (${({ top: 'сверху', middle: 'посередине', bottom: 'снизу' })[s.position] || s.position})` : 'нет'} · читает: ${Number(s.every) === 1 ? 'каждый ответ' : `раз в ${s.every}`} · помнит сообщений: ${s.depth}`,
        `модули: ${allModules().map(m => `${m.title} ${(s.modules?.[m.id] ?? m.defaultOn ?? true) ? 'вкл' : 'выкл'}`).join(', ')}`,
        `помощник: ${s.profile === 'auto' ? 'текущий профиль таверны' : 'выбран свой профиль'} · ${profileInfo(s.profile === 'auto' ? cm?.selectedProfile : s.profile) || 'без профиля Connection Manager (текущее подключение)'}`,
        `основная модель чата: ${profileInfo(cm?.selectedProfile) || 'без профиля'} · mainApi ${c.mainApi || '—'}`,
        '');

    const others = await otherExtensions();
    add('[Другие включённые расширения]', others ? (others.join(', ') || 'нет') : 'не удалось узнать', '');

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

    if (detail) {
        add('', '════════ ПОДРОБНО ════════', '');

        const sent = lastPrompts();
        add('[Скрытый блок для основной модели — как ушёл последним]', sent.state ? indent(sent.state) : 'пусто', '',
            '[Правило скрытой строки]', sent.rule ? indent(sent.rule) : 'пусто', '');

        add('[Записи отношений по ответам] (номер · стадия · близость/влечение/напряжение · вехи)');
        const recs = chat.map((m, i) => ({ i, r: !m?.is_user && recordOf(m) })).filter(x => x.r);
        if (!recs.length) add('нет');
        for (const { i, r } of recs.slice(-20)) {
            const st2 = r.state;
            add(`#${i} · ${st2.stage} · ${st2.close}/${st2.attr}/${st2.tension} · ${Object.keys(st2.milestones || {}).join(', ') || '—'}${st2.last?.blocked ? ` · не пустили в ${st2.last.blocked.stage}` : ''}`);
        }
        add('');

        if (st.ready && st.mods && Object.keys(st.mods).length) add('[Модули — их состояние]', indent(JSON.stringify(st.mods, null, 2)), '');

        add('[Запросы к помощнику — три последних целиком, старые сверху]');
        const ex = readExchanges();
        if (!ex.length) add('с перезагрузки страницы запросов не было');
        for (const e of ex) {
            add(`── ${e.time} · ответ #${e.index} · ${e.model}${e.error ? ` · ошибка: ${e.error}` : ''}`);
            for (const m of e.messages || []) add(`  <${m.role}>`, indent(cutText(m.content, 30000)));
            add('  <ответ помощника>', e.text != null ? indent(cutText(e.text, 8000)) : '    — не пришёл —', '');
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
