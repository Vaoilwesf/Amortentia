/*
 * Как выглядит память пары — дизайн Smoked Glass (концепт подруги), акценты пепельно-розовые.
 *   В чате — одна строка (lineHtml): точка, отношения, чувство, стрелка направления; нажатие открывает окно.
 *   В окне (windowHtml): «${t('Ваша пара', 'Your couple')}» — аватары, отношения и динамика; «Что между ними сейчас» и куда движутся;
 *   что чувствует он и что показала она; незавершённое и слабые места; события; панели модулей.
 *   Вкладка «Помощь» — helpHtml. Подпись и кнопка внизу окна — footOf.
 * Значки — только Font Awesome. Только строки HTML; кнопки помечены data-rl-act и ловятся в index.js.
 */
import { TITLE, esc, icon } from '../core/const.js';
import { BASIS, KINDS, SHIFTS, TRAITS } from '../core/engine.js';
import { activeModules, call, modState } from '../core/modules.js';
import { pinsOf } from '../core/store.js';

const language = lang => (ru, en) => lang === 'en' ? en : ru;
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
const replies = n => (n % 10 === 1 && n % 100 !== 11 ? 'ответ' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'ответа' : 'ответов');
const SHIFT_ICON = { closer: ['am-up', 'fa-arrow-trend-up'], apart: ['am-down', 'fa-arrow-trend-down'], steady: ['am-flat', 'fa-arrow-right'], mixed: ['am-flat', 'fa-arrows-up-down'] };

// #region Строка в чате

/**
 * Инфоблок в чате — одна строка: точка, отношения, чувство, стрелка направления. Нажатие открывает окно.
 * @param {object} st { reading, error, live }
 */
export function lineHtml(state, st) {
    const t = language(st.lang);
    const ready = state.ready && !st.error && !st.reading;
    let label, sub, dot = '';
    if (st.reading) { label = TITLE; sub = t('читаю историю…', 'reading…'); dot = ' rl-dot-busy'; }
    else if (st.error) { label = TITLE; sub = t('помощник не ответил', 'no response from helper'); dot = ' rl-dot-bad'; }
    else if (!state.ready) { label = TITLE; sub = t('ещё не прочитано', 'not read yet'); dot = ' rl-dot-off'; }
    else {
        label = state.rel.status || t('Отношения', 'Relationship');
        sub = st.live?.feeling || state.him.feeling || state.rel.dynamic || '';
        if (state.rel.shift === 'apart') dot = ' rl-dot-cold';
    }
    const shift = state.rel?.shift;
    const arrow = ready && (shift === 'closer' || shift === 'apart');
    return `<div class="rl-line" role="button" tabindex="0" data-rl-act="open" title="${t('Открыть окно отношений', 'Open relationship details')}">
        <span class="rl-dot${dot}"></span>
        <b class="rl-line-stage">${esc(cap(label))}</b>
        ${sub ? `<span class="rl-sep">·</span><span class="rl-line-sub">${esc(cap(sub))}</span>` : ''}
        ${arrow ? `<span class="rl-trend ${shift === 'closer' ? 'rl-up' : 'rl-down'}" title="${cap(t(SHIFTS[shift].label, SHIFTS[shift].en))}">${icon(SHIFT_ICON[shift][1])}</span>` : ''}
    </div>`;
}

// #endregion

// #region Пара

function personHtml(p, side, t) {
    return `<div class="am-person am-person-${side}">
        <div class="am-avatar am-avatar-${side}">
            ${p.avatar ? `<img src="${esc(p.avatar)}" alt="" decoding="async">` : ''}
            <span class="am-avatar-empty"${p.avatar ? ' hidden' : ''}>${icon('fa-user')}</span>
        </div>
        <div class="am-person-name" title="${esc(p.name)}">${esc(p.name)}</div>
        <div class="am-person-role">${side === 'char' ? t('персонаж', 'character') : t('персона', 'persona')}</div>
    </div>`;
}

function pairHtml(state, st, who) {
    const t = language(st.lang);
    const ready = state.ready && !st.error;
    let title = state.rel?.status || t('Пока не определились', 'Not defined yet'), sub = state.rel?.dynamic || '', bottom;
    if (st.opening) { title = t('Ещё не начато', 'Not started yet'); sub = t('Ждём первого ответа персонажа', 'Waiting for the first character reply'); }
    else if (st.reading && !state.ready) { title = t('Читаю…', 'Reading…'); sub = t('Помощник знакомится с историей', 'The helper is reading the story'); }
    else if (st.error && !state.ready) { title = t('Нет ответа', 'No response'); sub = t('Помощник не ответил', 'The helper did not respond'); }
    else if (!state.ready) { title = t('Пока пусто', 'Nothing yet'); sub = t('Появится после первого чтения', 'Available after the first reading'); }
    if (ready) {
        const shift = SHIFTS[state.rel.shift] ? state.rel.shift : 'steady';
        const [cls, ic] = SHIFT_ICON[shift];
        bottom = `<span class="am-pair-trend ${cls}">${icon(ic)}${cap(t(SHIFTS[shift].label, SHIFTS[shift].en))}</span>`;
    } else {
        bottom = `<span>${st.opening ? t('Приветствие не читается', 'The greeting is skipped') : st.reading ? t('Читаю карточку, персону и историю…', 'Reading the card, persona and story…') : t('Отношения ещё не прочитаны', 'Relationship not yet analyzed')}</span>`;
    }
    return `<section class="am-hero am-pair-hero${ready && state.rel.shift === 'apart' ? ' am-cold' : ''}" aria-label="${t('Пара и текущие отношения', 'Couple and current relationship')}">
        <div class="am-pair-heading"><span class="am-eyebrow">${t('Ваша пара', 'Your couple')}</span><span class="am-pair-note">${t('Последнее чтение', 'Last reading')}</span></div>
        <div class="am-pair-lineup">
            ${personHtml(who.char, 'char', t)}
            <div class="am-pair-link" aria-hidden="true"><span></span>${icon('fa-heart')}<span></span></div>
            <div class="am-pair-center">
                <div class="am-stage-label">${t('Текущие отношения', 'Relationship')}</div>
                <div class="am-stage-name">${esc(cap(title))}</div>
                ${sub ? `<div class="am-stage-sub">${esc(cap(sub))}</div>` : ''}
            </div>
            ${personHtml(who.user, 'user', t)}
        </div>
        <div class="am-pair-bottom">${bottom}</div>
    </section>`;
}

// #endregion

// #region Карточки

const card = (title, hint, html, extra = '') => `<section class="am-card${extra ? ` ${extra}` : ''}">
    <div class="am-card-head"><div class="am-card-title">${title}</div>${hint ? `<span class="am-hint">${hint}</span>` : ''}</div>
    ${html}
</section>`;
const row = (label, text) => (text ? `<div class="am-row"><span>${label}</span><div>${esc(cap(text))}</div></div>` : '');

function nowCard(state, t) {
    const { summary, outlook } = state.rel;
    return card(t('Что между ними сейчас', 'Where they stand'), state.last?.first ? t('Первое чтение', 'First reading') : t('По последним событиям', 'Based on recent events'), `
        <div class="am-now-between">${summary ? esc(cap(summary)) : `<span class="am-empty">${t('Пока ничего определённого', 'Nothing definite yet')}</span>`}</div>
        ${outlook ? `<div class="am-now-label am-now-label-2">${t('Куда движутся отношения', 'Where things are heading')}</div><div class="am-outlook">${esc(cap(outlook))}</div>` : ''}`, 'am-wide-card');
}

function himCard(state, st, name) {
    const t = language(st.lang);
    const live = st.live?.feeling ? st.live : null;
    const feeling = live?.feeling || state.him.feeling;
    const cause = live ? live.cause : state.him.cause;
    // заголовок, крупная строка и подписи не повторяют одно слово: «чувствует» — только в заголовке
    return card(t(`${esc(name)} сейчас`, `${esc(name)} now`), live ? t('Свежий ответ', 'Latest reply') : '', `
        ${feeling ? `<div class="am-now-feeling">${esc(cap(feeling))}</div>` : ''}
        ${cause ? `<div class="am-now-reason">${esc(cap(cause))}</div>` : ''}
        ${feeling && (state.him.feels || state.him.wants || state.him.hides) ? '<div class="am-now-divider"></div>' : ''}
        ${row(t('Если глубже', 'Underlying feelings'), state.him.feels)}
        ${row(t('Хочет', 'Wants'), state.him.wants)}
        ${row(t('Скрывает', 'Keeps to himself'), state.him.hides)}
        ${live ? `<div class="am-now-foot">${t('Верхняя строка — из свежего ответа, ниже — с прошлого чтения помощника', 'The top line is from the latest reply. The rest is from the last reading.')}</div>` : ''}`, 'am-now-card');
}

function herCard(state, name, t) {
    const shown = state.her.shown;
    return card(t(`Что показала ${esc(name)}`, `What ${esc(name)} has shown`), '', `
        ${shown ? `<div class="am-now-between">${esc(cap(shown))}</div>` : `<div class="am-now-feeling am-unknown">${t('Пока неясно', 'Not clear yet')}</div>`}
        <div class="am-now-foot">${t('Только по её словам, поступкам и мыслям в тексте — без догадок', 'Only her words, actions and narrated thoughts. No assumptions.')}</div>`, 'am-now-card');
}

function openCard(state, names, t) {
    const whose = x => (x.who === 'her' ? names.user : x.who === 'both' ? t('общее', 'shared') : names.char);
    const item = x => {
        const kind = t(KINDS[x.kind]?.label, KINDS[x.kind]?.en) || x.kind;
        const end = x.end === 'done' ? t(KINDS[x.kind]?.done || 'сделано', 'resolved') : x.end === 'broken' ? t('нарушено', 'broken') : x.end === 'dropped' ? t('не случилось', 'dropped') : '';
        return `<div class="am-item${x.end ? ' am-item-closed' : ''}${x.end === 'broken' ? ' am-item-broken' : ''}">
            <div class="am-item-top"><span class="am-kind am-kind-${esc(x.kind)}">${esc(cap(kind))}</span><span class="am-item-who">${esc(whose(x))}</span>${x.private && !x.end ? `<span class="am-item-who">· ${x.who === 'her' ? t('он не знает', 'he doesn’t know') : t('она не знает', 'she doesn’t know')}</span>` : ''}${end ? `<span class="am-item-end">${esc(end)}</span>` : ''}</div>
            <div class="am-item-text">${esc(cap(x.text))}</div>
            ${x.how ? `<div class="am-item-how">${esc(cap(x.how))}</div>` : ''}
        </div>`;
    };
    const open = (state.open || []).filter(x => !x.end).sort((a, b) => b.touched - a.touched);
    const closed = (state.open || []).filter(x => x.end && state.turn - x.endTurn < 6).sort((a, b) => b.endTurn - a.endTurn).slice(0, 4);
    const html = open.length || closed.length
        ? `${open.map(item).join('')}${open.length && closed.length ? '<hr class="am-line-sep">' : ''}${closed.map(item).join('')}`
        : `<div class="am-empty">${t('Ничего не висит: ни планов, ни обид', 'No outstanding plans or grievances')}</div>`;
    return card(t('Незавершённое', 'Unfinished business'), open.length ? t(`Открыто: ${open.length}`, `Open: ${open.length}`) : '', html, 'am-open-card');
}

const SHOW_TRAITS = 5;

function traitsCard(state, names, t) {
    const group = (who, name) => {
        const list = (state.traits || []).filter(x => x.who === who);
        if (!list.length) return '';
        const one = x => `<div class="am-trait${x.basis === 'guess' ? ' am-guess' : ''}">
            <span class="am-trait-kind">${esc(cap(t(TRAITS[x.kind]?.label, TRAITS[x.kind]?.en) || x.kind))}</span>
            <span class="am-trait-text">${esc(cap(x.text))}</span>
            <span class="am-trait-basis">${esc(t(BASIS[x.basis], { card: 'from card', persona: 'from persona', seen: 'observed', guess: 'tentative' }[x.basis]) || '')}</span>
        </div>`;
        // свежие сверху; длинный список — под «Ещё»
        const sorted = list.slice().sort((a, b) => b.touched - a.touched);
        const more = sorted.slice(SHOW_TRAITS);
        return `<div class="am-who-head">${esc(name)}</div>${sorted.slice(0, SHOW_TRAITS).map(one).join('')}${more.length ? `<details class="am-more"><summary>${t('Ещё', 'More')} ${more.length}</summary>${more.map(one).join('')}</details>` : ''}`;
    };
    const html = group('him', names.char) + group('her', names.user);
    return card(t('Черты и уязвимости', 'Traits and vulnerabilities'), t('Могут меняться', 'May change'), html || `<div class="am-empty">${t('Появятся после чтения карточки и сцен', 'Available after reading the card and scenes')}</div>`, 'am-traits-card');
}

function eventsCard(state, t) {
    const last = state.last || {};
    const item = (e, old) => `<div class="am-tl-item">
        <div class="am-tl-pin${old ? ' am-old' : ''}${e.sign < 0 ? ' am-neg' : ''}"></div>
        <div class="am-tl-main"><div class="am-tl-title">${esc(cap(e.text))}</div></div>
    </div>`;
    const fresh = [...(last.changes || []), ...(last.mods || [])].slice(0, 8);
    const freshHtml = fresh.length ? `<div class="am-tl-change am-tl-now">${t('Последнее чтение', 'Last reading')}</div>${fresh.map(e => item(e, false)).join('')}` : '';
    const older = (state.events || []).filter(e => e.turn !== last.turn).slice(-10).reverse().map(e => item(e, true)).join('');
    const facts = (state.facts || []).slice(-6).reverse();
    const factsHtml = facts.length ? `<div class="am-now-label am-now-label-2">${t('Факты', 'Facts')}</div><ul class="am-facts">${facts.map(f => `<li>${esc(cap(f.text))}</li>`).join('')}</ul>` : '';
    const html = freshHtml || older
        ? `${freshHtml}${freshHtml && older ? '<hr class="am-line-sep">' : ''}${older}${factsHtml}`
        : last.changes ? `<div class="am-empty">${t('В последнем чтении ничего не поменялось', 'No changes in the last reading')}</div>${factsHtml}` : `<div class="am-empty">${t('Пока ничего не случилось', 'Nothing has happened yet')}</div>`;
    return card(t('События', 'Events'), t('Свежие сверху', 'Newest first'), html, 'am-events');
}

function modulesHtml(state, open, lang, names, portraits = false) {
    const list = activeModules().filter(m => (m.id === 'personality') === portraits).map(m => {
        const p = call(m, 'panel', { state, lang, names, mod: modState(state, m), pins: pinsOf(m.id) }, null);
        if (!p) return '';
        const isOpen = open?.has(m.id) ?? ['psychology', 'personality'].includes(m.id);
        return `<details class="am-card am-module" data-mod-panel="${esc(m.id)}"${isOpen ? ' open' : ''}>
            <summary><span>${esc(p.title || m.title)}</span>${icon('fa-chevron-down')}</summary>
            <div class="am-module-content">${p.html}</div>
        </details>`;
    }).filter(Boolean);
    if (portraits) return list.length ? `<div class="am-section-gap am-portraits">${list.join('')}</div>` : '';
    return list.length ? `<div class="am-section-gap"><div class="am-eyebrow am-mod-eyebrow">${language(lang)('Модули', 'Modules')}</div><div class="am-modules">${list.join('')}</div></div>` : '';
}

// #endregion

// #region Окно

/**
 * Вкладка «Отношения».
 * @param {object} st { reading, error, unread, next, live, opening }
 * @param {object} who { char: { name, avatar }, user: { name, avatar } }
 * @param {Set|null} open какие панели модулей раскрыты (null — как по умолчанию)
 */
export function windowHtml(state, st, who, open = null) {
    const t = language(st.lang);
    const hero = pairHtml(state, st, who);
    const names = { char: who.char.name, user: who.user.name };
    const modules = modulesHtml(state, open, st.lang, names, true);
    if (st.opening) return `${hero}<div class="am-section-gap">${card(t('С чего начнётся', 'Getting started'), '', `<div class="am-card-text">${t('Амортенция начнёт с первого ответа персонажа на твоё сообщение: приветствие не читается. Помощник прочитает карточку, персону и историю и запишет, что между ними.', 'Amortentia starts with the first reply to your message. The helper skips the greeting and reads the card, persona and story to understand the relationship.')}</div>`)}</div>${modules}`;
    if (!state.ready) {
        const text = st.error ? `${t('Помощник не ответил', 'The helper did not respond')}: ${esc(st.error)}` : st.reading ? t('Помощник читает карточку, персону и историю. Это займёт немного времени.', 'The helper is reading the card, persona and story. This may take a moment.') : t('Последний ответ ещё не прочитан. Нажми «Прочитать сейчас» внизу.', 'The latest reply has not been read. Choose “Read now” below.');
        return `${hero}<div class="am-section-gap">${card(st.error ? t('Что-то пошло не так', 'Something went wrong') : t('Первое чтение', 'First reading'), '', `<div class="am-card-text${st.error ? ' am-bad-text' : ''}">${text}</div>`)}</div>${modules}`;
    }
    return `${hero}
        ${st.error ? `<div class="am-alert am-section-gap">${icon('fa-triangle-exclamation')}<span>${t('Последнее чтение не удалось', 'The last reading failed')}: ${esc(st.error)}. ${t('Ниже — прежняя память.', 'Previous notes are shown below.')}</span></div>` : ''}
        <div class="am-section-gap">${nowCard(state, t)}</div>
        ${modules}
        <div class="am-two-cols am-section-gap">${himCard(state, st, who.char.name)}${herCard(state, who.user.name, t)}</div>
        <div class="am-two-cols am-section-gap">${openCard(state, names, t)}${traitsCard(state, names, t)}</div>
        <div class="am-section-gap">${eventsCard(state, t)}</div>
        ${modulesHtml(state, open, st.lang, names)}`;
}

/** Окно без данных: расширение выключено, нет чата или групповой чат */
export const emptyHtml = group => card('Отношения', '', `<div class="am-card-text">${group ? 'В групповых чатах отношения не ведутся: только персонаж и ты.' : 'Откройте чат с персонажем. Если расширение выключено — включите его во вкладке «Настройки».'}</div>`);

/** Подпись и кнопка внизу окна */
export function footOf(v, tab) {
    const t = language(v?.st.lang);
    const out = { hint: '', label: t('Прочитать сейчас', 'Read now'), hidden: false, disabled: false, busy: false };
    if (!v) { out.hidden = true; out.hint = tab === 'settings' ? 'Изменения сохраняются сразу' : tab === 'help' ? 'Журнал отладки' : 'Расширение выключено или чат не открыт'; return out; }
    const { state, st } = v;
    if (st.opening) { out.hidden = true; out.hint = t('Чтение начнётся с первого ответа персонажа', 'Reading starts with the first character reply'); }
    else if (st.reading) { out.disabled = true; out.busy = true; out.label = t('Читаю…', 'Reading…'); out.hint = t('Помощник читает историю', 'Reading the story'); }
    else if (st.error) { out.label = t('Повторить', 'Retry'); out.hint = t('Помощник не ответил', 'The helper did not respond'); }
    else if (st.next > 0) out.hint = t(`Следующее чтение через ${st.next} ${replies(st.next)}`, `Next reading in ${st.next} ${st.next === 1 ? 'reply' : 'replies'}`);
    else if (st.unread || !state.ready) out.hint = t('Последний ответ ещё не прочитан', 'Latest reply not read yet');
    else { out.label = t('Перечитать', 'Read again'); out.hint = t('Последний ответ прочитан', 'Latest reply read'); }
    if (tab === 'settings' && !st.reading) out.hint = 'Изменения сохраняются сразу';
    if (tab === 'help' && !st.reading) out.hint = 'Журнал отладки';
    return out;
}

/**
 * Вкладка «Помощь» (значок с вопросом в шапке): журнал отладки и ход работы.
 * @param {{ notes: number, reads: number }} size сколько записей сейчас в журнале
 * @param {boolean} detail стоит ли галочка «Подробно»
 */
export function helpHtml(size, detail, status = '') {
    const empty = !size.notes && !size.reads;
    return `<div class="am-help">
        <section class="am-card"><div class="am-help-title">Журнал текущего чата</div>
            <div class="am-help-text">Файл для разработчика: версии, настройки, модели, ход чтений и ошибки. Список ваших расширений в него не попадает. Ключи, ссылки и названия профилей из него удаляются, имена заменяются на {{char}} и {{user}}.</div>
            <label class="am-opt">
                <input type="checkbox" data-am-detail${detail ? ' checked' : ''}>
                <span class="am-box" aria-hidden="true">${icon('fa-check')}</span>
                <span class="am-opt-text"><span class="am-opt-name">Подробно</span><span class="am-opt-desc">Добавляет историю чата, запросы к помощнику и его ответы целиком. В файле будет текст ролевой.</span></span>
            </label>
            <div class="am-help-actions">
                <button type="button" class="am-secondary" data-am="report">${icon('fa-file-arrow-down')}Скачать журнал</button>
                <button type="button" class="am-secondary am-quiet" data-am="clear"${empty ? ' disabled' : ''}>${icon('fa-broom')}Очистить этот журнал</button>
                <button type="button" class="am-secondary am-quiet" data-am="clear-all">Очистить все журналы</button>
            </div>
            <div class="am-help-meta" role="status">${status || (empty ? 'Журнал пуст' : `В журнале: записей ${size.notes}, чтений ${size.reads}`)}</div>
            <div class="am-help-note">Журнал хранится в этом браузере. В отчёт входят только записи текущего чата. Очистка всех журналов удалит и старый общий журнал. Переписка и портреты сохранятся.</div>
        </section>
        <section class="am-card am-live">
            <div class="am-card-head"><div class="am-card-title">Ход работы</div><span class="am-hint am-live-count"></span></div>
            <div class="am-live-status" role="status"></div>
            <div class="am-help-text">Здесь показаны события текущего чата, новые сверху. Нажми на строку со стрелкой, чтобы увидеть подробности.</div>
            <div class="am-live-list am-log-list" role="log" aria-live="polite"></div>
        </section>
    </div>`;
}

// #endregion
