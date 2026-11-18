/*
 * Как выглядят отношения — дизайн Smoked Glass (концепт подруги), акценты пепельно-розовые.
 *   В чате — одна строка (lineHtml): точка, стадия, чувство, напряжение (если есть), тренд; нажатие открывает окно.
 *   В окне (windowHtml): «Ваша пара» — аватары и стадия; «Сейчас» и «Показатели»; «События» и «До „…“»;
 *   панели модулей. Вкладка «Помощь» — helpHtml. Подпись и кнопка внизу окна — footOf.
 * Значки — только Font Awesome. Только строки HTML; кнопки помечены data-rl-act и ловятся в index.js.
 */
import { TITLE, esc, icon } from '../core/const.js';
import { MILESTONES, STAGE, attrWord, closeWord, conditions, nextStage, weatherOf, zoneOf } from '../core/engine.js';
import { activeModules, call, modState } from '../core/modules.js';

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
const replies = n => (n % 10 === 1 && n % 100 !== 11 ? 'ответ' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'ответа' : 'ответов');
const signed = n => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

// #region Строка в чате

/**
 * Инфоблок в чате — одна строка: точка, стадия, чувство чара, напряжение (если есть), тренд. Нажатие открывает окно.
 * @param {object} st { reading, error, live }
 */
export function lineHtml(state, st) {
    const stage = STAGE[state.stage] || STAGE.unknown;
    const ready = state.ready && !st.error && !st.reading;
    let label, sub, dot = '';
    if (st.reading) { label = TITLE; sub = 'читаю историю…'; dot = ' rl-dot-busy'; }
    else if (st.error) { label = TITLE; sub = 'помощник не ответил'; dot = ' rl-dot-bad'; }
    else if (!state.ready) { label = TITLE; sub = 'ещё не прочитано'; dot = ' rl-dot-off'; }
    else { label = stage.label; sub = st.live?.feeling || state.feeling || closeWord(state.close); if (state.stage === 'apart') dot = ' rl-dot-cold'; }
    const w = weatherOf(state.tension);
    const trend = state.last?.trend || 0;
    return `<div class="rl-line" role="button" tabindex="0" data-rl-act="open" title="Открыть окно отношений">
        <span class="rl-dot${dot}"></span>
        <b class="rl-line-stage">${esc(label)}</b>
        <span class="rl-sep">·</span>
        <span class="rl-line-sub">${esc(cap(sub))}</span>
        ${ready && state.tension > 9 ? `<span class="rl-sep rl-line-w">· ${esc(cap(w.label))}</span>` : ''}
        ${ready && trend ? `<span class="rl-trend ${trend > 0 ? 'rl-up' : 'rl-down'}" title="${trend > 0 ? 'Теплее' : 'Холоднее'}">${icon(trend > 0 ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down')}</span>` : ''}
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
    const stage = STAGE[state.stage] || STAGE.unknown;
    const ready = state.ready && !st.error;
    let title = stage.label, sub = cap(zoneOf(state.close, state.attr)), bottom;
    if (st.opening) { title = 'Ещё не начато'; sub = 'Ждём первого ответа персонажа'; }
    else if (st.reading && !state.ready) { title = 'Читаю…'; sub = 'Помощник знакомится с историей'; }
    else if (st.error && !state.ready) { title = 'Нет ответа'; sub = 'Помощник не ответил'; }
    else if (!state.ready) { title = 'Пока пусто'; sub = 'Появится после первого чтения'; }
    if (ready) {
        const w = weatherOf(state.tension);
        const trend = state.last?.trend || 0;
        const tr = trend > 0 ? ['am-up', 'fa-arrow-trend-up', 'Теплее'] : trend < 0 ? ['am-down', 'fa-arrow-trend-down', 'Холоднее'] : ['am-flat', 'fa-arrow-right', 'Без перемен'];
        bottom = `<span>${esc(cap(w.label))}</span><span class="am-pair-sep">·</span><span class="am-pair-trend ${tr[0]}">${icon(tr[1])}${tr[2]}</span>`;
    } else {
        bottom = `<span>${st.opening ? 'Приветствие не читается' : st.reading ? 'Читаю карточку, персону и историю…' : 'Отношения ещё не прочитаны'}</span>`;
    }
    return `<section class="am-hero am-pair-hero${state.stage === 'apart' && ready ? ' am-cold' : ''}" aria-label="Пара и текущая стадия отношений">
        <div class="am-pair-heading"><span class="am-eyebrow">Ваша пара</span><span class="am-pair-note">Текущее состояние</span></div>
        <div class="am-pair-lineup">
            ${personHtml(who.char, 'char')}
            <div class="am-pair-link" aria-hidden="true"><span></span>${icon('fa-heart')}<span></span></div>
            <div class="am-pair-center">
                <div class="am-stage-label">Стадия отношений</div>
                <div class="am-stage-name">${esc(title)}</div>
                <div class="am-stage-sub">${esc(sub)}</div>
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

function nowCard(state, st) {
    const live = st.live?.feeling ? st.live : null;
    const feeling = live?.feeling || state.feeling || attrWord(state.attr);
    const cause = live ? live.cause : state.cause;
    const w = weatherOf(state.tension);
    const foot = live ? 'По скрытой строке основной модели — помощник прочитает позже'
        : state.last?.first ? 'Первое чтение: по карточке, персоне и началу истории'
            : 'По последним событиям истории';
    return card('Сейчас', live ? 'Свежий ответ' : 'Последнее чтение', `
        <div class="am-now-label">Что он чувствует к ней</div>
        <div class="am-now-feeling">${esc(cap(feeling))}</div>
        ${cause ? `<div class="am-now-reason">${esc(cap(cause))}</div>` : ''}
        ${state.between ? `<div class="am-now-label am-now-label-2">Что между ними сейчас</div><div class="am-now-between">${esc(cap(state.between))}</div>` : ''}
        <div class="am-now-divider"></div>
        <div class="am-now-row"><span>Близость</span><strong>${esc(cap(closeWord(state.close)))}</strong></div>
        <div class="am-now-row"><span>Влечение</span><strong>${esc(cap(attrWord(state.attr)))}</strong></div>
        <div class="am-now-row"><span>Напряжение</span><strong>${esc(cap(w.label))}</strong></div>
        <div class="am-now-foot">${foot}</div>`, 'am-now-card');
}

function metricsCard(state) {
    const first = state.last?.first;
    const moved = key => state.last?.moved?.find(m => m.key === key);
    const metric = (key, name, range, value, pct, cls = '') => {
        const m = moved(key);
        let diff;
        if (first) diff = '<div class="am-metric-diff am-flat">Первое чтение</div>';
        else if (m) {
            const good = key === 'tension' ? m.delta < 0 : m.delta > 0;
            diff = `<div class="am-metric-diff ${good ? 'am-good' : 'am-bad'}">${signed(m.delta)}${m.why ? ` · ${esc(cap(m.why))}` : ''}</div>`;
        } else diff = '<div class="am-metric-diff am-flat">0 · Без изменений</div>';
        const w = Math.max(0, Math.min(100, pct));
        return `<div class="am-metric">
            <div class="am-metric-top"><div><div class="am-metric-name">${name}</div><div class="am-metric-desc">${range}</div></div><span class="am-metric-value">${value}</span></div>
            <div class="am-track" role="meter" aria-label="${name}" aria-valuenow="${Math.round(w)}" aria-valuemin="0" aria-valuemax="100"><div class="am-fill${cls}" style="width:${w}%"></div></div>
            ${diff}
        </div>`;
    };
    return card('Показатели', 'Сдвиги за чтение', `
        ${metric('close', 'Близость', '−100 … +100', signed(state.close), (state.close + 100) / 2)}
        ${metric('attr', 'Влечение', '0 … 100', state.attr, state.attr)}
        ${metric('tension', 'Напряжение', '0 … 100', state.tension, state.tension, ' am-fill-tension')}`);
}

const LABEL = { close: 'близость', attr: 'влечение', tension: 'напряжение' };

function eventsCard(state) {
    const last = state.last || {};
    const item = (title, body = '', change = '', old = false) => `<div class="am-tl-item">
        <div class="am-tl-pin${old ? ' am-old' : ''}"></div>
        <div class="am-tl-main"><div class="am-tl-title">${esc(cap(title))}</div>${body ? `<div class="am-tl-body">${esc(cap(body))}</div>` : ''}${change ? `<div class="am-tl-change">${change}</div>` : ''}</div>
    </div>`;
    const fresh = [];
    if (!last.first && last.from && last.to && last.from !== last.to) fresh.push([`Теперь: ${STAGE[last.to].label.toLowerCase()}`, '']);
    if (!last.first) for (const id of last.milestones || []) fresh.push([MILESTONES[id], 'Новая веха']);
    for (const e of last.events || []) fresh.push([e.text, e.why]);
    for (const m of last.mods || []) fresh.push([m.text, '']);
    if (last.blocked) fresh.push([`Рано для «${STAGE[last.blocked.stage].label}»`, `Не хватает: ${last.blocked.missing.join(', ')}`]);
    const sum = last.first ? '' : (last.moved || []).map(m => `${LABEL[m.key]} ${signed(m.delta)}`).join(' · ');
    const freshHtml = fresh.slice(0, 6).map(([t, b], i) => item(t, b, i === 0 ? `Новое${sum ? ` · ${esc(sum)}` : ''}` : 'Новое')).join('');
    const older = (state.events || []).filter(e => e.turn !== last.turn).slice(-8).reverse().map(e => item(e.text, e.why, '', true)).join('');
    const html = freshHtml || older
        ? `${freshHtml}${freshHtml && older ? '<hr class="am-line-sep">' : ''}${older}`
        : '<div class="am-empty">Пока ничего не случилось</div>';
    return card('События', 'Свежие сверху', html, 'am-events');
}

function nextCard(state) {
    const next = nextStage(state);
    const behind = Object.keys(state.milestones || {}).filter(id => MILESTONES[id] && !['breakup', 'reconcile'].includes(id)).map(id => MILESTONES[id].toLowerCase());
    const past = behind.length ? `<div class="am-past">Позади: ${esc(behind.join(', '))}</div>` : '';
    if (!next) return card('Путь', 'Дальше некуда', `<div class="am-check am-done">${icon('fa-check')}<span>Они супруги — все стадии пройдены</span></div>${past}`);
    const VAL = { close: state.close, attr: state.attr, tension: state.tension };
    const rows = conditions(state, next.id).map(c => {
        const text = c.key
            ? `${cap(c.text)} · ${c.ok ? 'выполнено' : `сейчас ${VAL[c.key]}`}`
            : `Веха «${c.text}» · ${c.ok ? 'была' : 'не было'}`;
        return `<div class="am-check${c.ok ? ' am-done' : ''}">${c.ok ? icon('fa-check') : '<span class="am-ring" aria-hidden="true"></span>'}<span>${esc(text)}</span></div>`;
    }).join('');
    return card(`До «${esc(next.label)}»`, 'Следующая стадия', `${rows}${past}`);
}

function modulesHtml(state, open) {
    // «Вкус» — первым и раскрыт, как в концепте; остальные — в порядке подключения
    const list = activeModules().sort((a, b) => (b.id === 'taste') - (a.id === 'taste')).map(m => {
        const p = call(m, 'panel', { state, mod: modState(state, m) }, null);
        if (!p) return '';
        const isOpen = open?.has(m.id) ?? m.id === 'taste';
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
    if (st.opening) return `${hero}<div class="am-section-gap">${card('С чего начнётся', '', '<div class="am-card-text">Амортенция начнёт с первого ответа персонажа на твоё сообщение: приветствие не читается. Помощник прочитает карточку, персону и историю и решит, где они сейчас.</div>')}</div>`;
    if (!state.ready) {
        const text = st.error ? `Помощник не ответил: ${esc(st.error)}` : st.reading ? 'Помощник читает карточку, персону и историю. Это займёт немного времени.' : 'Последний ответ ещё не прочитан. Нажми «Прочитать сейчас» внизу.';
        return `${hero}<div class="am-section-gap">${card(st.error ? 'Что-то пошло не так' : 'Первое чтение', '', `<div class="am-card-text${st.error ? ' am-bad-text' : ''}">${text}</div>`)}</div>`;
    }
    return `${hero}
        ${st.error ? `<div class="am-alert am-section-gap">${icon('fa-triangle-exclamation')}<span>Последнее чтение не удалось: ${esc(st.error)}. Ниже — прежние отношения.</span></div>` : ''}
        <div class="am-two-cols am-section-gap">${nowCard(state, st)}${metricsCard(state)}</div>
        <div class="am-two-cols am-section-gap">${eventsCard(state)}${nextCard(state)}</div>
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
    </div>`;
}

// #endregion
