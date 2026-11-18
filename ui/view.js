/*
 * Как выглядит память пары — дизайн Smoked Glass (концепт подруги), акценты пепельно-розовые.
 *   В чате — одна строка (lineHtml): точка, отношения, чувство, стрелка направления; нажатие открывает окно.
 *   В окне (windowHtml): «Ваша пара» — аватары, отношения и динамика; «Что между ними сейчас» и куда движутся;
 *   что чувствует он и что показала она; незавершённое и слабые места; события; панели модулей.
 *   Вкладка «Помощь» — helpHtml. Подпись и кнопка внизу окна — footOf.
 * Значки — только Font Awesome. Только строки HTML; кнопки помечены data-rl-act и ловятся в index.js.
 */
import { TITLE, esc, icon } from '../core/const.js';
import { BASIS, KINDS, SHIFTS, TRAITS } from '../core/engine.js';
import { activeModules, call, modState } from '../core/modules.js';

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
const replies = n => (n % 10 === 1 && n % 100 !== 11 ? 'ответ' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'ответа' : 'ответов');
const SHIFT_ICON = { closer: ['am-up', 'fa-arrow-trend-up'], apart: ['am-down', 'fa-arrow-trend-down'], steady: ['am-flat', 'fa-arrow-right'], mixed: ['am-flat', 'fa-arrows-up-down'] };

// #region Строка в чате

/**
 * Инфоблок в чате — одна строка: точка, отношения, чувство, стрелка направления. Нажатие открывает окно.
 * @param {object} st { reading, error, live }
 */
export function lineHtml(state, st) {
    const ready = state.ready && !st.error && !st.reading;
    let label, sub, dot = '';
    if (st.reading) { label = TITLE; sub = 'читаю историю…'; dot = ' rl-dot-busy'; }
    else if (st.error) { label = TITLE; sub = 'помощник не ответил'; dot = ' rl-dot-bad'; }
    else if (!state.ready) { label = TITLE; sub = 'ещё не прочитано'; dot = ' rl-dot-off'; }
    else {
        label = state.rel.status || 'Отношения';
        sub = st.live?.feeling || state.him.feeling || state.rel.dynamic || '';
        if (state.rel.shift === 'apart') dot = ' rl-dot-cold';
    }
    const shift = state.rel?.shift;
    const arrow = ready && (shift === 'closer' || shift === 'apart');
    return `<div class="rl-line" role="button" tabindex="0" data-rl-act="open" title="Открыть окно отношений">
        <span class="rl-dot${dot}"></span>
        <b class="rl-line-stage">${esc(cap(label))}</b>
        ${sub ? `<span class="rl-sep">·</span><span class="rl-line-sub">${esc(cap(sub))}</span>` : ''}
        ${arrow ? `<span class="rl-trend ${shift === 'closer' ? 'rl-up' : 'rl-down'}" title="${cap(SHIFTS[shift].label)}">${icon(SHIFT_ICON[shift][1])}</span>` : ''}
    </div>`;
}

// #endregion

// #region Пара

function personHtml(p, side) {
    return `<div class="am-person am-person-${side}">
        <div class="am-avatar am-avatar-${side}">
            ${p.avatar ? `<img src="${esc(p.avatar)}" alt="" decoding="async">` : ''}
            <span class="am-avatar-empty"${p.avatar ? ' hidden' : ''}>${icon('fa-user')}</span>
        </div>
        <div class="am-person-name" title="${esc(p.name)}">${esc(p.name)}</div>
        <div class="am-person-role">${side === 'char' ? 'персонаж' : 'персона'}</div>
    </div>`;
}

function pairHtml(state, st, who) {
    const ready = state.ready && !st.error;
    let title = state.rel?.status || 'Пока не определились', sub = state.rel?.dynamic || '', bottom;
    if (st.opening) { title = 'Ещё не начато'; sub = 'Ждём первого ответа персонажа'; }
    else if (st.reading && !state.ready) { title = 'Читаю…'; sub = 'Помощник знакомится с историей'; }
    else if (st.error && !state.ready) { title = 'Нет ответа'; sub = 'Помощник не ответил'; }
    else if (!state.ready) { title = 'Пока пусто'; sub = 'Появится после первого чтения'; }
    if (ready) {
        const shift = SHIFTS[state.rel.shift] ? state.rel.shift : 'steady';
        const [cls, ic] = SHIFT_ICON[shift];
        bottom = `<span class="am-pair-trend ${cls}">${icon(ic)}${cap(SHIFTS[shift].label)}</span>`;
    } else {
        bottom = `<span>${st.opening ? 'Приветствие не читается' : st.reading ? 'Читаю карточку, персону и историю…' : 'Отношения ещё не прочитаны'}</span>`;
    }
    return `<section class="am-hero am-pair-hero${ready && state.rel.shift === 'apart' ? ' am-cold' : ''}" aria-label="Пара и текущие отношения">
        <div class="am-pair-heading"><span class="am-eyebrow">Ваша пара</span><span class="am-pair-note">Последнее чтение</span></div>
        <div class="am-pair-lineup">
            ${personHtml(who.char, 'char')}
            <div class="am-pair-link" aria-hidden="true"><span></span>${icon('fa-heart')}<span></span></div>
            <div class="am-pair-center">
                <div class="am-stage-label">Текущие отношения</div>
                <div class="am-stage-name">${esc(cap(title))}</div>
                ${sub ? `<div class="am-stage-sub">${esc(cap(sub))}</div>` : ''}
            </div>
            ${personHtml(who.user, 'user')}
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

function nowCard(state) {
    const { summary, outlook } = state.rel;
    return card('Что между ними сейчас', state.last?.first ? 'Первое чтение' : 'По последним событиям', `
        <div class="am-now-between">${summary ? esc(cap(summary)) : '<span class="am-empty">Пока ничего определённого</span>'}</div>
        ${outlook ? `<div class="am-now-label am-now-label-2">Куда движутся отношения</div><div class="am-outlook">${esc(cap(outlook))}</div>` : ''}`, 'am-wide-card');
}

function himCard(state, st, name) {
    const live = st.live?.feeling ? st.live : null;
    const feeling = live?.feeling || state.him.feeling;
    const cause = live ? live.cause : state.him.cause;
    return card(`Что чувствует ${esc(name)}`, live ? 'Свежий ответ' : '', `
        ${feeling ? `<div class="am-now-feeling">${esc(cap(feeling))}</div>` : ''}
        ${cause ? `<div class="am-now-reason">${esc(cap(cause))}</div>` : ''}
        ${feeling && (state.him.feels || state.him.wants || state.him.hides) ? '<div class="am-now-divider"></div>' : ''}
        ${row('Чувствует', state.him.feels)}
        ${row('Хочет', state.him.wants)}
        ${row('Скрывает', state.him.hides)}
        ${live ? '<div class="am-now-foot">Чувство — по скрытой строке основной модели, остальное — с прошлого чтения</div>' : ''}`, 'am-now-card');
}

function herCard(state, name) {
    const shown = state.her.shown;
    return card(`Что показала ${esc(name)}`, '', `
        ${shown ? `<div class="am-now-between">${esc(cap(shown))}</div>` : '<div class="am-now-feeling am-unknown">Пока неясно</div>'}
        <div class="am-now-foot">Только то, что она показала словами, поступками или мыслями в тексте</div>`, 'am-now-card');
}

function openCard(state, names) {
    const whose = x => (x.who === 'her' ? names.user : x.who === 'both' ? 'общее' : names.char);
    const item = x => {
        const kind = KINDS[x.kind]?.label || x.kind;
        const end = x.end === 'done' ? KINDS[x.kind]?.done || 'сделано' : x.end === 'broken' ? 'нарушено' : x.end === 'dropped' ? 'не случилось' : '';
        return `<div class="am-item${x.end ? ' am-item-closed' : ''}${x.end === 'broken' ? ' am-item-broken' : ''}">
            <div class="am-item-top"><span class="am-kind am-kind-${esc(x.kind)}">${esc(cap(kind))}</span><span class="am-item-who">${esc(whose(x))}</span>${x.private && !x.end ? `<span class="am-item-who">· ${x.who === 'her' ? 'он' : 'она'} не знает</span>` : ''}${end ? `<span class="am-item-end">${esc(end)}</span>` : ''}</div>
            <div class="am-item-text">${esc(cap(x.text))}</div>
            ${x.how ? `<div class="am-item-how">${esc(cap(x.how))}</div>` : ''}
        </div>`;
    };
    const open = (state.open || []).filter(x => !x.end).sort((a, b) => b.touched - a.touched);
    const closed = (state.open || []).filter(x => x.end && state.turn - x.endTurn < 6).sort((a, b) => b.endTurn - a.endTurn).slice(0, 4);
    const html = open.length || closed.length
        ? `${open.map(item).join('')}${open.length && closed.length ? '<hr class="am-line-sep">' : ''}${closed.map(item).join('')}`
        : '<div class="am-empty">Ничего не висит: ни планов, ни обид</div>';
    return card('Незавершённое', open.length ? `Открыто: ${open.length}` : '', html, 'am-open-card');
}

const SHOW_TRAITS = 5;

function traitsCard(state, names) {
    const group = (who, name) => {
        const list = (state.traits || []).filter(x => x.who === who);
        if (!list.length) return '';
        const one = x => `<div class="am-trait${x.basis === 'guess' ? ' am-guess' : ''}">
            <span class="am-trait-kind">${esc(cap(TRAITS[x.kind]?.label || x.kind))}</span>
            <span class="am-trait-text">${esc(cap(x.text))}</span>
            <span class="am-trait-basis">${esc(BASIS[x.basis] || '')}</span>
        </div>`;
        // свежие сверху; длинный список — под «Ещё»
        const sorted = list.slice().sort((a, b) => b.touched - a.touched);
        const more = sorted.slice(SHOW_TRAITS);
        return `<div class="am-who-head">${esc(name)}</div>${sorted.slice(0, SHOW_TRAITS).map(one).join('')}${more.length ? `<details class="am-more"><summary>Ещё ${more.length}</summary>${more.map(one).join('')}</details>` : ''}`;
    };
    const html = group('him', names.char) + group('her', names.user);
    return card('Личности и слабости', 'Могут меняться', html || '<div class="am-empty">Появятся после чтения карточки и сцен</div>', 'am-traits-card');
}

function eventsCard(state) {
    const last = state.last || {};
    const item = (e, old) => `<div class="am-tl-item">
        <div class="am-tl-pin${old ? ' am-old' : ''}${e.sign < 0 ? ' am-neg' : ''}"></div>
        <div class="am-tl-main"><div class="am-tl-title">${esc(cap(e.text))}</div></div>
    </div>`;
    const fresh = [...(last.changes || []), ...(last.mods || [])].slice(0, 8);
    const freshHtml = fresh.length ? `<div class="am-tl-change am-tl-now">Последнее чтение</div>${fresh.map(e => item(e, false)).join('')}` : '';
    const older = (state.events || []).filter(e => e.turn !== last.turn).slice(-10).reverse().map(e => item(e, true)).join('');
    const facts = (state.facts || []).slice(-6).reverse();
    const factsHtml = facts.length ? `<div class="am-now-label am-now-label-2">Факты</div><ul class="am-facts">${facts.map(f => `<li>${esc(cap(f.text))}</li>`).join('')}</ul>` : '';
    const html = freshHtml || older
        ? `${freshHtml}${freshHtml && older ? '<hr class="am-line-sep">' : ''}${older}${factsHtml}`
        : last.changes ? `<div class="am-empty">В последнем чтении ничего не поменялось</div>${factsHtml}` : '<div class="am-empty">Пока ничего не случилось</div>';
    return card('События', 'Свежие сверху', html, 'am-events');
}

function modulesHtml(state, open) {
    const list = activeModules().map(m => {
        const p = call(m, 'panel', { state, mod: modState(state, m) }, null);
        if (!p) return '';
        const isOpen = open?.has(m.id) ?? false;
        return `<details class="am-card am-module" data-mod-panel="${esc(m.id)}"${isOpen ? ' open' : ''}>
            <summary><span>${esc(p.title || m.title)}</span>${icon('fa-chevron-down')}</summary>
            <div class="am-module-content">${p.html}</div>
        </details>`;
    }).filter(Boolean);
    return list.length ? `<div class="am-section-gap"><div class="am-eyebrow am-mod-eyebrow">Модули</div><div class="am-modules">${list.join('')}</div></div>` : '';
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
    const hero = pairHtml(state, st, who);
    const names = { char: who.char.name, user: who.user.name };
    if (st.opening) return `${hero}<div class="am-section-gap">${card('С чего начнётся', '', '<div class="am-card-text">Амортенция начнёт с первого ответа персонажа на твоё сообщение: приветствие не читается. Помощник прочитает карточку, персону и историю и запишет, что между ними.</div>')}</div>`;
    if (!state.ready) {
        const text = st.error ? `Помощник не ответил: ${esc(st.error)}` : st.reading ? 'Помощник читает карточку, персону и историю. Это займёт немного времени.' : 'Последний ответ ещё не прочитан. Нажми «Прочитать сейчас» внизу.';
        return `${hero}<div class="am-section-gap">${card(st.error ? 'Что-то пошло не так' : 'Первое чтение', '', `<div class="am-card-text${st.error ? ' am-bad-text' : ''}">${text}</div>`)}</div>`;
    }
    return `${hero}
        ${st.error ? `<div class="am-alert am-section-gap">${icon('fa-triangle-exclamation')}<span>Последнее чтение не удалось: ${esc(st.error)}. Ниже — прежняя память.</span></div>` : ''}
        <div class="am-section-gap">${nowCard(state)}</div>
        <div class="am-two-cols am-section-gap">${himCard(state, st, who.char.name)}${herCard(state, who.user.name)}</div>
        <div class="am-two-cols am-section-gap">${openCard(state, names)}${traitsCard(state, names)}</div>
        <div class="am-section-gap">${eventsCard(state)}</div>
        ${modulesHtml(state, open)}`;
}

/** Окно без данных: расширение выключено, нет чата или групповой чат */
export const emptyHtml = group => card('Отношения', '', `<div class="am-card-text">${group ? 'В групповых чатах отношения не ведутся: только персонаж и ты.' : 'Откройте чат с персонажем. Если расширение выключено — включите его во вкладке «Настройки».'}</div>`);

/** Подпись и кнопка внизу окна */
export function footOf(v, tab) {
    const out = { hint: '', label: 'Прочитать сейчас', hidden: false, disabled: false, busy: false };
    if (!v) { out.hidden = true; out.hint = tab === 'settings' ? 'Изменения сохраняются сразу' : tab === 'help' ? 'Журнал для разработчика' : 'Расширение выключено или чат не открыт'; return out; }
    const { state, st } = v;
    if (st.opening) { out.hidden = true; out.hint = 'Чтение начнётся с первого ответа персонажа'; }
    else if (st.reading) { out.disabled = true; out.busy = true; out.label = 'Читаю…'; out.hint = 'Помощник читает историю'; }
    else if (st.error) { out.label = 'Повторить'; out.hint = 'Помощник не ответил'; }
    else if (st.next > 0) out.hint = `Следующее чтение через ${st.next} ${replies(st.next)}`;
    else if (st.unread || !state.ready) out.hint = 'Последний ответ ещё не прочитан';
    else { out.label = 'Перечитать'; out.hint = 'Последний ответ прочитан'; }
    if (tab === 'settings' && !st.reading) out.hint = 'Изменения сохраняются сразу';
    if (tab === 'help' && !st.reading) out.hint = 'Журнал для разработчика';
    return out;
}

/**
 * Вкладка «Помощь» (значок с вопросом в шапке): только журнал для разработчика.
 * @param {{ notes: number, reads: number }} size сколько записей сейчас в журнале
 * @param {boolean} detail стоит ли галочка «Подробно»
 */
export function helpHtml(size, detail, status = '') {
    const empty = !size.notes && !size.reads;
    return `<div class="am-help">
        <section class="am-card"><div class="am-help-title">Если что-то пошло не так</div>
            <div class="am-help-text">Кнопка скачает журнал для разработчика: настройки, модели, другие включённые расширения, как прошли чтения, ошибки. Ключей, ссылок и названий профилей в нём нет, имена заменены на {{char}} и {{user}}.</div>
            <label class="am-opt">
                <input type="checkbox" data-am-detail${detail ? ' checked' : ''}>
                <span class="am-box" aria-hidden="true">${icon('fa-check')}</span>
                <span class="am-opt-text"><span class="am-opt-name">Подробно</span><span class="am-opt-desc">Добавить историю чата, запросы к помощнику и его ответы целиком. В файле будет текст ролевой — отправляйте его только тому, кому доверяете.</span></span>
            </label>
            <div class="am-help-actions">
                <button type="button" class="am-secondary" data-am="report">${icon('fa-triangle-exclamation')}У меня проблема!</button>
                <button type="button" class="am-secondary am-quiet" data-am="clear"${empty ? ' disabled' : ''}>${icon('fa-broom')}Очистить журнал</button>
            </div>
            <div class="am-help-meta" role="status">${status || (empty ? 'Журнал пуст' : `В журнале: записей ${size.notes}, чтений ${size.reads}`)}</div>
            <div class="am-help-note">Чтобы в файл попало только нужное: очистите журнал, повторите то, что сломалось, и сразу скачайте.</div>
        </section>
        <section class="am-card am-live">
            <div class="am-card-head"><div class="am-card-title">Что происходит сейчас</div><span class="am-hint am-live-count"></span></div>
            <div class="am-help-text">Живой журнал с открытия страницы: чтения помощника, что изменилось в памяти пары (это уйдёт основной модели в следующей заметке), предупреждения и ошибки. Свежее сверху.</div>
            <div class="am-live-list" role="log" aria-live="polite"></div>
        </section>
    </div>`;
}

const LIVE_ICON = { info: 'fa-circle-info', warn: 'fa-triangle-exclamation', error: 'fa-circle-xmark', event: 'fa-heart-pulse' };

/** Живой журнал: свежее сверху, ошибки и изменения видно сразу */
export function liveHtml(notes) {
    if (!notes.length) return { list: '<div class="am-empty">Пока пусто: с открытия страницы расширение ничего не делало.</div>', count: '' };
    const errors = notes.filter(n => n.kind === 'error').length;
    const warns = notes.filter(n => n.kind === 'warn').length;
    const list = notes.slice(-120).reverse().map(n => `<div class="am-live-row am-live-${n.kind}">
        ${icon(LIVE_ICON[n.kind] || 'fa-circle')}<time>${esc(n.time)}</time>${n.source ? `<b>${esc(n.source)}</b>` : ''}<span>${esc(n.text)}</span>
    </div>`).join('');
    const count = [`записей ${notes.length}`, errors ? `ошибок ${errors}` : '', warns ? `предупреждений ${warns}` : ''].filter(Boolean).join(' · ');
    return { list, count };
}

// #endregion
