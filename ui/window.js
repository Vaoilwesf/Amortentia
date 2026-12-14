/*
 * Окно Амортенции (волшебная палочка, строка в чате, команды /rl и /amortentia) — дизайн Smoked Glass.
 * Своё окно поверх таверны: дымчатое стекло, шапка (вид окна и закрыть) и вкладки «Отношения», «Настройки», «Помощь».
 * Прокручиваемое содержимое и подвал с подписью и кнопкой чтения.
 * На ПК — окно по центру; на телефоне — на весь экран, с отступами под вырез и нижнюю полосу.
 */
import { ID, TITLE, ctx, icon, shortName } from '../core/const.js';
import { clearJournal, downloadReport, journalSize } from '../core/report.js';
import { logCountText, logListHtml, onLog } from '../core/log.js';
import { readHistory } from '../core/reader.js';
import { bindWinSettings, syncWinSettings, winSettingsHtml } from './settings.js';
import { setSetting, settings } from '../core/settings.js';
import { emptyHtml, footOf, helpHtml, windowHtml } from './view.js';

let win = null;             // { root, tab, built, open:Set|null, done, back }
let stopLive = null;        // отписка живого журнала
let source = null;          // () → { state, st } | null
export const setWindowSource = fn => { source = fn; };

const TABS = [['rel', 'Отношения'], ['settings', 'Настройки'], ['help', 'Помощь']];

// #region Аватары

let personas = null;        // модуль персон таверны: из него берём текущий аватар персоны
import('../../../../personas.js').then(m => { personas = m; }).catch(() => { personas = false; });

function who() {
    const c = ctx();
    const ch = c.characters?.[c.characterId];
    const thumb = (type, file) => (file && file !== 'none' ? (c.getThumbnailUrl?.(type, file) || '') : '');
    let user = thumb('persona', personas?.user_avatar);
    if (!user) {
        const imgs = document.querySelectorAll('#chat .mes[is_user="true"] .avatar img');
        user = imgs[imgs.length - 1]?.getAttribute('src') || '';
    }
    return {
        char: { name: shortName(c.name2) || 'Персонаж', avatar: thumb('avatar', ch?.avatar) },
        user: { name: shortName(c.name1) || 'Ты', avatar: user },
    };
}

// #endregion

// #region Отрисовка

function renderFoot(v) {
    const f = footOf(v, win.tab);
    const foot = win.root.querySelector('.am-foot');
    foot.querySelector('.am-foot-hint').textContent = f.hint;
    const btn = foot.querySelector('.am-primary');
    btn.hidden = f.hidden;
    btn.disabled = f.disabled;
    btn.innerHTML = `${f.busy ? icon('fa-spinner', 'fa-spin') : ''}<span>${f.label}</span>`;
}

const LOOK = {
    glass: 'Вид: Smoked Glass. Нажми — цвета и шрифт темы таверны',
    theme: 'Вид: цвета и шрифт темы таверны. Нажми — Smoked Glass',
};

/** Вид окна: Smoked Glass или тема таверны (акцент пепельно-розовый в обоих) */
function renderLook(root) {
    const look = settings().look;
    root.classList.toggle('am-theme', look === 'theme');
    const btn = root.querySelector('[data-am="look"]');
    btn.setAttribute('aria-pressed', look === 'theme');
    btn.title = LOOK[look];
    btn.setAttribute('aria-label', LOOK[look]);
}

function render(resetScroll = false) {
    if (!win?.root?.isConnected) { win = null; return; }
    const { root } = win;
    renderLook(root);
    root.querySelectorAll('.am-tab').forEach(t => {
        t.setAttribute('aria-selected', t.dataset.tab === win.tab);
    });
    const body = root.querySelector('.am-content');
    const v = source?.();
    renderFoot(v);
    if (win.tab === 'settings') {
        if (win.built !== 'settings') { body.innerHTML = winSettingsHtml(); bindWinSettings(body.querySelector('.am-settings')); win.built = 'settings'; }
        else syncWinSettings(body);
    } else if (win.tab === 'help') {
        if (win.built !== 'help') { body.innerHTML = helpHtml(journalSize(), !!settings().reportDetail, win.status); win.built = 'help'; }
        renderLive();
    } else {
        // раскрытые панели модулей переживают перерисовку
        const shown = body.querySelectorAll('[data-mod-panel]');
        if (shown.length) win.open = new Set([...shown].filter(d => d.open).map(d => d.dataset.modPanel));
        const expanded = new Set([...body.querySelectorAll('details[data-am-person][open]')].map(el => el.dataset.amPerson));
        body.innerHTML = v ? windowHtml(v.state, v.st, who(), win.open) : emptyHtml(!!ctx().groupId);
        for (const el of body.querySelectorAll('details[data-am-person]')) el.open = expanded.has(el.dataset.amPerson);
        win.built = 'rel';
    }
    if (resetScroll) body.scrollTop = 0;
}

export function refreshWindow() { if (win) render(); }

const replies = n => (n % 10 === 1 && n % 100 !== 11 ? 'ответ' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'ответа' : 'ответов');

/** Сводка над журналом: работает ли и что с последним чтением */
function statusOf() {
    const v = source?.();
    if (!v) return ['off', ctx().groupId ? 'Групповой чат: Амортенция здесь не работает' : 'Расширение выключено или чат не открыт'];
    if (v.st.reading) return ['busy', 'Помощник сейчас читает историю…'];
    const last = readHistory().at(-1);
    const next = v.st.next > 0 ? ` · следующее чтение через ${v.st.next} ${replies(v.st.next)}` : v.st.unread ? ' · последний ответ ждёт чтения' : '';
    if (v.st.error || (last && !last.ok && last.error && !/отмен/.test(last.error))) return ['bad', `Последнее чтение не прошло${last ? ` (${last.time})` : ''}: ${v.st.error || last.error}. Подробности и что делать — ниже, в красной записи`];
    if (last?.ok) return ['good', `Работает · последнее чтение в ${last.time} прошло за ${((last.ms || 0) / 1000).toFixed(1)} с${next}`];
    if (v.st.opening) return ['idle', 'Работает · чтение начнётся с первого ответа персонажа на твоё сообщение'];
    return ['idle', `Работает · с открытия страницы чтений не было${next}`];
}

/** Живой журнал во вкладке «Помощь»: перерисовывается сам, пока вкладка открыта */
function renderLive() {
    if (!win?.root?.isConnected || win.tab !== 'help') return;
    const list = win.root.querySelector('.am-live-list');
    if (!list) return;
    // раскрытые записи остаются раскрытыми после перерисовки
    const opened = new Set([...list.querySelectorAll('details[open]')].map(d => d.dataset.k));
    const atTop = list.scrollTop < 8;
    list.innerHTML = logListHtml();
    for (const d of list.querySelectorAll('details[data-k]')) if (opened.has(d.dataset.k)) d.open = true;
    if (atTop) list.scrollTop = 0;
    win.root.querySelector('.am-live-count').textContent = logCountText();
    const [kind, text] = statusOf();
    const box = win.root.querySelector('.am-live-status');
    box.className = `am-live-status is-${kind}`;
    box.innerHTML = `${icon({ good: 'fa-circle-check', bad: 'fa-circle-xmark', busy: 'fa-spinner', off: 'fa-power-off', idle: 'fa-circle-info' }[kind], kind === 'busy' ? 'fa-spin' : '')}<span></span>`;
    box.querySelector('span').textContent = text;
    const size = journalSize();
    const meta = win.root.querySelector('.am-help-meta');
    if (meta) meta.textContent = win.status || (!size.notes && !size.reads ? 'Журнал пуст' : `В журнале: записей ${size.notes}, чтений ${size.reads}`);
    win.status = '';
    const clear = win.root.querySelector('[data-am="clear"]');
    if (clear) clear.disabled = !size.notes && !size.reads;
}

// #endregion

// #region Открыть и закрыть

const FOCUSABLE = 'button:not([disabled]):not([hidden]), select, summary, [href], [tabindex]:not([tabindex="-1"])';

function close() {
    if (!win) return;
    const { root, done, back } = win;
    win = null;
    root.remove();
    stopLive?.();
    document.documentElement.classList.remove('am-open');
    try { back?.focus?.({ preventScroll: true }); } catch (e) { /* фокус вернуть некуда */ }
    done();
}

function onKey(e) {
    // клавиши из окна не уходят в таверну: стрелки там листают свайпы, Escape закрывает её панели
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const list = [...win.root.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

export function openWindow(tab = 'rel') {
    if (win) { win.tab = tab; render(true); return win.closed; }
    const root = document.createElement('div');
    root.className = 'am-overlay rl-root';
    root.id = `${ID}-window`;
    root.innerHTML = `
        <section class="am-modal" role="dialog" aria-modal="true" aria-label="${TITLE} — окно отношений">
            <header class="am-head">
                <div class="am-head-top">
                    <div class="am-brand-box"><div class="am-brand">${TITLE}</div><div class="am-brand-sub">Отношения персонажа и пользователя</div></div>
                    <div class="am-head-space"></div>
                    <button type="button" class="am-subtle am-look-btn" data-am="look" aria-pressed="false">${icon('fa-circle-half-stroke')}</button>
                    <button type="button" class="am-subtle" data-am="close" title="Закрыть окно" aria-label="Закрыть окно">${icon('fa-xmark')}</button>
                </div>
                <nav class="am-tabbar" role="tablist" aria-label="Разделы расширения">
                    ${TABS.map(([id, label]) => `<button type="button" class="am-tab" role="tab" data-tab="${id}">${label}</button>`).join('')}
                </nav>
            </header>
            <div class="am-content" role="tabpanel"></div>
            <footer class="am-foot">
                <div class="am-foot-hint"></div>
                <button type="button" class="am-primary" data-rl-act="reread"></button>
            </footer>
        </section>`;
    let done;
    const closed = new Promise(r => { done = r; });
    win = { root, tab, built: null, open: null, done, closed, back: document.activeElement };

    root.addEventListener('keydown', onKey);
    root.addEventListener('change', e => {
        if (e.target.matches?.('[data-am-detail]')) setSetting('reportDetail', e.target.checked);
    });
    root.addEventListener('click', e => {
        const t = e.target.closest('.am-tab');
        const jump = e.target.closest('[data-am-source]');
        if (jump && /^\d+$/.test(jump.dataset.amSource)) {
            const msg = document.querySelector('#chat .mes[mesid="' + jump.dataset.amSource + '"]');
            if (msg) { close(); msg.scrollIntoView({ block: 'center' }); }
            else jump.textContent = settings().lang === 'en' ? 'Load earlier messages in chat' : 'Загрузи ранние сообщения в чате';
            return;
        }
        const a = e.target.closest('[data-am]');
        if (t) { win.tab = t.dataset.tab; render(true); return; }
        if (!a) return;
        if (a.dataset.am === 'close') close();
        else if (a.dataset.am === 'look') setSetting('look', settings().look === 'theme' ? 'glass' : 'theme');   // окно и строка перерисуются по onSettings
        else if (a.dataset.am === 'report') downloadReport().catch(err => console.error('[Amortentia] журнал не собрался', err));
        else if (a.dataset.am === 'clear' || a.dataset.am === 'clear-all') {
            const all = a.dataset.am === 'clear-all';
            const message = all
                ? 'Удалить журналы всех чатов в этом браузере, включая старый общий журнал? Переписка и портреты сохранятся.'
                : 'Удалить журнал текущего чата в этом браузере? Переписка и портреты сохранятся.';
            if (!window.confirm(message)) return;
            clearJournal(all);
            win.status = all ? 'Все журналы очищены' : 'Журнал этого чата очищен';
            renderLive();
        }
    });
    // аватар не загрузился — вместо картинки значок
    root.addEventListener('error', e => {
        const img = e.target;
        if (img?.tagName !== 'IMG' || !img.closest('.am-avatar')) return;
        img.hidden = true;
        const empty = img.parentElement.querySelector('.am-avatar-empty');
        if (empty) empty.hidden = false;
    }, true);

    document.body.append(root);
    document.documentElement.classList.add('am-open');
    stopLive = onLog(renderLive);
    render(true);
    root.querySelector('.am-tab[aria-selected="true"]')?.focus({ preventScroll: true });
    return closed;
}

// #endregion
