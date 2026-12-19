import { BRAND, outline } from './brand.js';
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
        char: { name: shortName(c.name2) || 'Персонаж', avatar: thumb('avatar', ch?.avatar), photo: ch?.avatar && ch.avatar !== 'none' ? `characters/${encodeURIComponent(ch.avatar)}` : '' },
        user: { name: shortName(c.name1) || 'Ты', avatar: user, photo: personas?.user_avatar ? personas.getUserAvatar?.(encodeURIComponent(personas.user_avatar)) : '' },
    };
}

// #endregion

// #region Отрисовка

function renderFoot(v) {
    const foot = win.root.querySelector('.am-foot');
    const hint = foot.querySelector('.am-foot-hint');
    const btn = foot.querySelector('.am-primary');
    const util = win.tab !== 'rel';
    const f = footOf(v, win.tab);
    const mark = util ? 'fa-circle-info' : v?.st.error ? 'fa-triangle-exclamation' :
        !v || f.busy || f.hidden || v.st.next || v.st.unread || !v.state.ready ? 'fa-clock' : 'fa-check-double';
    hint.innerHTML = (mark === 'fa-check-double' ? outline('read') : icon(mark)) + '<span></span>';
    hint.lastElementChild.textContent = f.hint;
    foot.hidden = !util && !v;
    btn.hidden = !util && f.hidden;
    btn.disabled = !util && f.disabled;
    if (util) {
        delete btn.dataset.rlAct;
        btn.dataset.am = 'back';
        btn.textContent = 'Готово';
    } else {
        delete btn.dataset.am;
        btn.dataset.rlAct = 'reread';
        btn.innerHTML = `${f.busy ? icon('fa-spinner', 'fa-spin') : outline('refresh')}<span>${f.label}</span>`;
    }
}

function showPage(page) {
    const { root } = win;
    win.page = page;
    for (const tab of root.querySelectorAll('[data-page]')) {
        const active = tab.dataset.page === page;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        root.querySelector('#am-page-' + tab.dataset.page).hidden = !active;
        if (active) tab.focus({ preventScroll: true });
    }
    const body = root.querySelector('.am-content');
    body.querySelector('.am-pages').scrollTop = 0;
    // Если обложку уже прокрутили, не возвращать её при смене вкладки.
    body.scrollTop = Math.min(body.scrollTop, body.querySelector('.am-cover').offsetHeight);
}

function render(resetScroll = false) {
    if (!win?.root?.isConnected) { win = null; return; }
    const { root, tab } = win;
    const body = root.querySelector('.am-content');
    root.dataset.layout = settings().layout;
    root.dataset.tab = tab;
    const v = source?.();
    root.classList.toggle('am-home', !!v && tab === 'rel');
    root.querySelector('.am-heading').textContent = tab === 'help' ? 'Помощь' : 'Настройки';
    for (const btn of root.querySelectorAll('.am-head [data-am]')) {
        btn.hidden = btn.dataset.am === 'back' ? tab === 'rel' : tab === btn.dataset.am;
    }
    renderFoot(v);
    if (win.built === 'rel') {
        const shown = body.querySelectorAll('[data-mod-panel]');
        if (shown.length) win.open = new Set([...shown].filter(d => d.open).map(d => d.dataset.modPanel));
        win.expanded = [...body.querySelectorAll('details[data-am-person][open]')].map(el => el.dataset.amPerson);
    }
    if (win.tab === 'settings') {
        if (win.built !== 'settings') { body.innerHTML = winSettingsHtml(); bindWinSettings(body.querySelector('.am-settings')); win.built = 'settings'; }
        else syncWinSettings(body);
    } else if (win.tab === 'help') {
        if (win.built !== 'help') { body.innerHTML = helpHtml(journalSize(), !!settings().reportDetail, win.status); win.built = 'help'; }
        renderLive();
    } else {
        const scroll = resetScroll ? 0 : body.querySelector('.am-pages')?.scrollTop || 0;
        body.innerHTML = v ? windowHtml(v.state, v.st, who(), win.open, root.dataset.layout, win.page) : emptyHtml(!!ctx().groupId, settings().enabled);
        for (const el of body.querySelectorAll('details[data-am-person]')) el.open = win.expanded.includes(el.dataset.amPerson);
        if (scroll && v) body.querySelector('.am-pages').scrollTop = scroll;
        win.built = 'rel';
    }
    if (resetScroll) {
        body.scrollTop = 0;
        root.classList.remove('am-scrolled');
    }
}

export function refreshWindow(key) {
    if (!win) return;
    if (key === 'layout' && win.tab !== 'rel') {
        win.root.dataset.layout = settings().layout;
        if (win.tab === 'settings') syncWinSettings(win.root);
        return;
    }
    render();
}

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

const FOCUSABLE = 'button:not([disabled]):not([hidden]), select, input[type="radio"]:checked, input[type="checkbox"], summary, [href], [tabindex]:not([tabindex="-1"])';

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
    if (e.target.matches('[data-page]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
        e.preventDefault();
        showPage(e.key === 'Home' ? 'now' : e.key === 'End' || win.page === 'now' ? 'memory' : 'now');
        return;
    }
    if (e.key !== 'Tab') return;
    const list = [...win.root.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement.matches('.am-modal'))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

export function openWindow(tab = 'rel') {
    if (win) { win.tab = tab; render(true); return win.closed; }
    const root = document.createElement('div');
    root.className = 'am-overlay rl-root am-theme';
    root.id = `${ID}-window`;
    const tool = (id, label) => `<button type="button" class="am-subtle" data-am="${id}" aria-label="${label}" title="${label}">${outline(id, 20)}</button>`;
    root.innerHTML = `
        <section class="am-modal" role="dialog" tabindex="-1" aria-modal="true" aria-label="${TITLE} — окно отношений">
            <header class="am-head">
                <div class="am-brand">${BRAND}<span>Amortentia</span></div>
                ${tool('back', 'Назад')}
                <div class="am-heading"></div>
                <div class="am-head-space"></div>
                ${tool('help', 'Помощь')}
                ${tool('settings', 'Настройки')}
                ${tool('close', 'Закрыть окно')}
            </header>
            <div class="am-content"></div>
            <footer class="am-foot">
                <div class="am-foot-hint"></div>
                <button type="button" class="am-primary" data-rl-act="reread"></button>
            </footer>
        </section>`;
    let done;
    const closed = new Promise(r => { done = r; });
    win = { root, tab, page: 'now', expanded: [], built: null, open: null, done, closed, back: document.activeElement };

    root.addEventListener('keydown', onKey);
    const content = root.querySelector('.am-content');
    content.addEventListener('scroll', () => root.classList.toggle('am-scrolled', content.scrollTop > 12), { passive: true });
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
        if (t) { showPage(t.dataset.page); return; }
        if (!a) return;
        if (a.dataset.am === 'close') close();
        else if (['settings','help','back'].includes(a.dataset.am)) {
            const previous = win.tab;
            win.tab = a.dataset.am === 'back' ? 'rel' : a.dataset.am;
            render(true);
            const next = win.tab === 'rel' ? previous : 'back';
            root.querySelector('.am-head [data-am="' + next + '"]')?.focus({ preventScroll: true });
        }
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
        if (img.dataset.fallback) {
            img.src = img.dataset.fallback;
            delete img.dataset.fallback;
            return;
        }
        img.hidden = true;
        const empty = img.parentElement.querySelector('.am-avatar-empty');
        if (empty) empty.hidden = false;
    }, true);

    document.body.append(root);
    document.documentElement.classList.add('am-open');
    stopLive = onLog(renderLive);
    render(true);
    root.querySelector('.am-modal').focus({ preventScroll: true });
    return closed;
}

// #endregion
