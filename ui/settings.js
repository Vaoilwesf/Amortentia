/*
 * Настройки — одна и та же форма в меню расширений (верхнее меню) и во вкладке «Настройки» окна из палочки.
 * Пока: включить, инфоблок в чате и где он, профиль помощника, как часто он читает и сколько сообщений помнит; ниже — модули.
 */
import { ID, TITLE, esc, icon } from '../core/const.js';
import { DEPTHS, EVERY, LANGUAGES, LAYOUTS, NOTIFY, POSITIONS, onSettings, setSetting, settings } from '../core/settings.js';
import { allModules } from '../core/modules.js';
import { listProfiles, resolveProfile, sendSide, reasonOf } from '../core/side.js';
import { clearJournal, downloadReport } from '../core/report.js';
import { BRAND } from './brand.js';

const portraitSettings = [
    ['personalityPercent', 'Показывать проценты', 'Распределение наблюдений по типам в портретах обоих героев.'],
];

const langHint = 'Для инфоблока и новых заметок. Сохранённые записи остаются на прежнем языке.';
function langPicker(where, lang) {
    return `<div class="am-lang" role="radiogroup" aria-label="Язык" aria-describedby="am-lang-${where}">
        ${LANGUAGES.map(([id, name]) => `<label><input type="radio" name="am-lang-${where}" data-set="lang" value="${id}" ${lang === id ? 'checked' : ''}>
            <span lang="${id}">${icon('fa-check')}${name}</span></label>`).join('')}
    </div>`;
}

// Миниатюры рисуются один раз. Фотографии и содержимое чата для настроек не нужны.
const profile = '<path fill="currentColor" d="M0 56V51Q9 48 10 39L9 32C2 23 0 9 10 5C19 1 29 5 29 13L28 16L32 23L29 24Q30 26 28 27L28 32Q28 34 21 34L22 40Q23 45 34 51V56Z"/>';
const columns = `<g transform="translate(83 7)" stroke="currentColor" stroke-width="2.5">
    <path d="M0 0H19M0 15H29M0 36H24"/>
    <path opacity=".45" d="M26 0H44M0 22H47M0 28H33M0 43H47M0 49H40"/>
</g>`;
const samples = {
    pan: `<path fill="currentColor" opacity=".09" d="M0 0H140V38H0Z"/>
        <g opacity=".7" transform="translate(9 -1) scale(.7)">${profile}</g>
        <g opacity=".7" transform="translate(131 -1) scale(-.7 .7)">${profile}</g>
        <text x="70" y="23" text-anchor="middle" fill="currentColor" font-family="AmPF, Georgia, serif" font-style="italic" font-size="17">&amp;</text>
        <g stroke="currentColor" stroke-width="2.5"><path d="M38 18H55M85 18H102M9 49H39M77 49H101"/>
        <path opacity=".45" d="M9 56H63M9 62H48M77 56H131M77 62H116"/></g>`,
    cut: `<path fill="currentColor" opacity=".12" d="M0 0H72V70H0Z"/>
        <g transform="translate(0 6)" opacity=".7">${profile}</g>
        <g transform="translate(72 6) scale(-1 1)" opacity=".7">${profile}</g>
        <path stroke="currentColor" stroke-width="3" d="M43 0L29 70"/>${columns}`,
    focus: `<rect width="72" height="70" rx="6" fill="currentColor" opacity=".12"/>
        <g opacity=".65" transform="translate(2 2) scale(1.1)">${profile}</g>
        <rect x="43" y="30" width="23" height="26" rx="3" fill="currentColor" opacity=".25"/>
        <g transform="translate(63 31) scale(-.46 .42)">${profile}</g>${columns}`,
};

function layoutPicker(where, current) {
    return `<div class="am-layouts" role="radiogroup" aria-label="Оформление">
        ${LAYOUTS.map(([id, name]) => `<label class="am-choice">
            <input type="radio" name="am-layout-${where}" data-set="layout" value="${id}" ${current === id ? 'checked' : ''}>
            <span class="am-sample">
                <svg viewBox="0 0 140 70" width="140" height="70" aria-hidden="true" focusable="false">${samples[id]}</svg>
                <span>${name}</span>
            </span>
        </label>`).join('')}
    </div>`;
}

function syncPickers(root, s) {
    root.querySelectorAll('[data-set="lang"], [data-set="layout"]').forEach(el => {
        const checked = el.value === s[el.dataset.set];
        if (el.checked !== checked) el.checked = checked;
    });
}

export function formHtml(where) {
    const s = settings();
    const p = `rl-${where}`;
    const mods = allModules();
    return `<div class="rl-form" data-where="${where}">
        <div class="rl-set-title">${icon('fa-palette')}Оформление</div>
        ${layoutPicker(where, s.layout)}
        <section class="rl-set-sec">
            <div class="rl-set-title">${icon('fa-sliders')}Основное</div>
            <label class="checkbox_label rl-check-label"><input type="checkbox" data-set="enabled" ${s.enabled ? 'checked' : ''}><span>Включить</span></label>
            <div class="rl-set-row"><span class="rl-set-label">Язык</span>${langPicker(where, s.lang)}</div>
            <small class="rl-set-note" id="am-lang-${where}">${langHint}</small>
            <label class="checkbox_label rl-check-label"><input type="checkbox" data-set="showBlock" ${s.showBlock ? 'checked' : ''}><span>Инфоблок в чате</span></label>
            <div class="rl-set-row rl-pos-row"${s.showBlock ? '' : ' hidden'}><span class="rl-set-label">Где инфоблок</span>
                <div class="rl-seg" role="radiogroup">
                    ${POSITIONS.map(([v, t, i]) => `<button type="button" role="radio" data-pos="${v}" aria-checked="${s.position === v}" class="${s.position === v ? 'rl-on' : ''}">${icon(i)}<span>${t}</span></button>`).join('')}
                </div>
            </div>
            <div class="rl-set-row"><span class="rl-set-label">Уведомления</span>
                <div class="rl-seg" role="radiogroup">
                    ${NOTIFY.map(([v, t, i]) => `<button type="button" role="radio" data-notify="${v}" aria-checked="${s.notify === v}" class="${s.notify === v ? 'rl-on' : ''}">${icon(i)}<span>${t}</span></button>`).join('')}
                </div>
            </div>
            <small class="rl-set-note">Что изменилось в памяти пары после чтения — это уйдёт основной модели в следующей заметке. «Важные»: отношения, сближение и отдаление, обещания, планы, обиды, тайны. Сбои чтения показываются всегда, кроме «выкл».</small>
        </section>
        <section class="rl-set-sec">
            <div class="rl-set-title">${icon('fa-feather-pointed')}Помощник</div>
            <div class="rl-set-row"><span class="rl-set-label">Профиль</span>
                <div class="rl-set-ctl">
                    <select class="text_pole" data-set="profile" id="${p}-profile"><option value="auto">текущий профиль таверны</option></select>
                    <button type="button" class="menu_button menu_button_icon rl-icon-btn" data-rl-set="refresh" title="Обновить список профилей">${icon('fa-arrows-rotate')}</button>
                    <button type="button" class="menu_button menu_button_icon rl-icon-btn" data-rl-set="ping" title="Проверить подключение">${icon('fa-plug-circle-check')}</button>
                </div>
            </div>
            <div class="rl-ping" hidden></div>
            <div class="rl-set-row"><span class="rl-set-label">Читает историю</span>
                <div class="rl-seg" role="radiogroup">
                    ${EVERY.map(([n, t]) => `<button type="button" role="radio" data-every="${n}" aria-checked="${Number(s.every) === n}" class="${Number(s.every) === n ? 'rl-on' : ''}"><span>${t}</span></button>`).join('')}
                </div>
            </div>
            <div class="am-every-hint rl-hint"${everyHint() ? '' : ' hidden'}>${everyHint()}</div>
            <div class="rl-set-row"><span class="rl-set-label">Помнит сообщений</span>
                <div class="rl-seg rl-seg-num" role="radiogroup">
                    ${DEPTHS.map(n => `<button type="button" role="radio" data-depth="${n}" aria-checked="${Number(s.depth) === n}" class="${Number(s.depth) === n ? 'rl-on' : ''}">${n}</button>`).join('')}
                </div>
            </div>
        </section>
        ${mods.length ? `<section class="rl-set-sec">
            <div class="rl-set-title">${icon('fa-puzzle-piece')}Модули</div>
            ${mods.map(m => `<label class="rl-mod">
                <input type="checkbox" data-mod="${esc(m.id)}" ${(s.modules?.[m.id] ?? m.defaultOn ?? true) ? 'checked' : ''}>
                <span class="rl-mod-icon">${icon(m.icon || 'fa-puzzle-piece')}</span>
                <span class="rl-mod-text"><b>${esc(m.title)}</b>${m.about ? `<small>${esc(m.about)}</small>` : ''}</span>
            </label>`).join('')}
            <div data-am-types-options ${s.modules?.personality ? '' : 'hidden'}>
            ${portraitSettings.map(([key, title]) => `<label class="checkbox_label rl-check-label"><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}><span>${title}</span></label>`).join('')}
            </div>
        </section>` : ''}
        <section class="rl-set-sec">
            <div class="rl-set-title">${icon('fa-life-ring')}Помощь</div>
            <label class="checkbox_label rl-check-label"><input type="checkbox" data-set="reportDetail" ${s.reportDetail ? 'checked' : ''}><span>Подробно — с историей чата и запросами к помощнику</span></label>
            <div class="rl-set-btns">
                <button type="button" class="menu_button rl-btn" data-rl-set="report">${icon('fa-triangle-exclamation')}У меня проблема!</button>
                <button type="button" class="menu_button rl-btn" data-rl-set="clear">${icon('fa-broom')}Очистить журнал чата</button>
            </div>
            <small class="rl-set-note">Скачается файл для разработчика: настройки, модели, как прошли чтения, ошибки. Ключей, ссылок и названий профилей в нём нет, имена заменены на {{char}} и {{user}}. С галочкой «Подробно» в файл попадёт и текст ролевой.</small>
        </section>
    </div>`;
}

async function fillProfiles(root) {
    const sel = root.querySelector('select[data-set="profile"]');
    if (!sel) return;
    const list = await listProfiles();
    const cur = settings().profile;
    sel.innerHTML = `<option value="auto">текущий профиль таверны</option>${list.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}`;
    if (cur !== 'auto' && !list.some(p => p.id === cur)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(cur)}">— профиль удалён —</option>`);
    sel.value = cur;
}

async function ping(root) {
    const out = root.querySelector('.rl-ping');
    out.hidden = false;
    out.classList.remove('rl-good', 'rl-bad');
    out.innerHTML = `${icon('fa-spinner', 'fa-spin')}<span>проверяю…</span>`;
    const prof = await resolveProfile(settings().profile);
    if (prof.error) { out.classList.add('rl-bad'); out.innerHTML = `${icon('fa-circle-xmark')}<span>${esc(prof.error)}</span>`; return; }
    const t = Date.now();
    try {
        const text = await sendSide(prof, [{ role: 'system', content: 'Connection check.' }, { role: 'user', content: 'Reply with one word: OK' }], null, 50, { source: 'проверка', reason: 'проверка подключения' });
        out.classList.add('rl-good');
        out.innerHTML = `${icon('fa-circle-check')}<span>${esc(prof.name)}${prof.model ? ` · ${esc(prof.model)}` : ''} — ответил за ${((Date.now() - t) / 1000).toFixed(1)} с: «${esc(String(text).trim().slice(0, 30))}»</span>`;
    } catch (e) {
        out.classList.add('rl-bad');
        out.innerHTML = `${icon('fa-circle-xmark')}<span>${esc(prof.name)}: ${esc(reasonOf(e))}</span>`;
    }
}

/** Оживить форму; форма сама обновляется, когда настройку поменяли в другом месте */
export function bindForm(root) {
    fillProfiles(root);
    root.addEventListener('change', e => {
        const el = e.target;
        if (el.dataset.set === 'enabled') setSetting('enabled', el.checked);
        else if (portraitSettings.some(([key]) => el.dataset.set === key)) setSetting(el.dataset.set, el.checked);
        else if (el.dataset.set === 'showBlock') setSetting('showBlock', el.checked);
        else if (el.dataset.set === 'reportDetail') setSetting('reportDetail', el.checked);
        else if (el.dataset.set === 'profile') setSetting('profile', el.value);
        else if (el.dataset.set === 'lang' && el.checked) setSetting('lang', el.value);
        else if (el.dataset.set === 'layout' && el.checked) setSetting('layout', el.value);
        else if (el.dataset.mod) setSetting('modules', { ...settings().modules, [el.dataset.mod]: el.checked });
    });
    root.addEventListener('click', e => {
        const pos = e.target.closest('[data-pos]');
        const depth = e.target.closest('[data-depth]');
        const every = e.target.closest('[data-every]');
        const ntf = e.target.closest('[data-notify]');
        const act = e.target.closest('[data-rl-set]');
        if (pos) setSetting('position', pos.dataset.pos);
        else if (depth) setSetting('depth', Number(depth.dataset.depth));
        else if (every) setSetting('every', Number(every.dataset.every));
        else if (ntf) setSetting('notify', ntf.dataset.notify);
        else if (act?.dataset.rlSet === 'refresh') fillProfiles(root);
        else if (act?.dataset.rlSet === 'ping') ping(root);
        else if (act?.dataset.rlSet === 'report') downloadReport().catch(err => console.error('[Amortentia] журнал не собрался', err));
        else if (act?.dataset.rlSet === 'clear' && window.confirm('Очистить журнал этого чата в браузере? Переписка и портреты сохранятся.')) {
            clearJournal();
            window.toastr?.info?.('Журнал чата очищен', 'Амортенция');
        }
    });
}

/** С «Психологией» её память должна успевать за сценой: при редком чтении — предупреждение */
function everyHint() {
    const s = settings();
    const psy = allModules().find(m => m.id === 'psychology');
    const on = psy && (s.modules?.psychology ?? psy.defaultOn ?? true);
    const n = Number(s.every) || 1;
    return on && n > 1 ? `С «Психологией» лучше читать каждый ответ: при «раз в ${n}» её память обновляется с задержкой до ${n - 1} ${n - 1 === 1 ? 'ответа' : 'ответов'}, и основная модель это время опирается на прежнюю.` : '';
}
function syncHint(root) {
    const t = everyHint();
    root.querySelectorAll('.am-every-hint').forEach(el => { el.textContent = t; el.hidden = !t; });
}

/** Привести уже открытую форму к текущим настройкам */
export function syncForm(root, key) {
    const s = settings();
    const pane = root.querySelector('.rl-root');
    if (pane && pane.dataset.layout !== s.layout) pane.dataset.layout = s.layout;
    syncPickers(root, s);
    if (key === 'layout') return;
    root.querySelectorAll('[data-pos]').forEach(b => { const on = b.dataset.pos === s.position; b.classList.toggle('rl-on', on); b.setAttribute('aria-checked', on); });
    root.querySelectorAll('[data-every]').forEach(b => { const on = Number(b.dataset.every) === Number(s.every); b.classList.toggle('rl-on', on); b.setAttribute('aria-checked', on); });
    syncHint(root);
    root.querySelectorAll('[data-notify]').forEach(b => { const on = b.dataset.notify === s.notify; b.classList.toggle('rl-on', on); b.setAttribute('aria-checked', on); });
    root.querySelectorAll('[data-depth]').forEach(b => { const on = Number(b.dataset.depth) === Number(s.depth); b.classList.toggle('rl-on', on); b.setAttribute('aria-checked', on); });
    const en = root.querySelector('[data-set="enabled"]');
    if (en) en.checked = !!s.enabled;
    const rd = root.querySelector('[data-set="reportDetail"]');
    if (rd) rd.checked = !!s.reportDetail;
    syncPortraitSettings(root, s);
    const sb = root.querySelector('[data-set="showBlock"]');
    if (sb) sb.checked = !!s.showBlock;
    root.querySelectorAll('.rl-pos-row').forEach(r => { r.hidden = !s.showBlock; });
    const sel = root.querySelector('select[data-set="profile"]');
    if (sel && [...sel.options].some(o => o.value === s.profile)) sel.value = s.profile;
    root.querySelectorAll('[data-mod]').forEach(c => { const m = allModules().find(x => x.id === c.dataset.mod); if (m) c.checked = s.modules?.[m.id] ?? m.defaultOn ?? true; });
}

// #region Вкладка «Настройки» в окне — в стиле окна (переключатели и списки), те же настройки

const EVERY_LABEL = { 1: 'Каждый ответ', 3: 'Раз в 3 ответа', 5: 'Раз в 5 ответов' };
const toggle = (key, on, label) => `<button type="button" class="am-toggle" role="switch" aria-label="${esc(label)}" aria-checked="${on}" data-am-toggle="${esc(key)}"></button>`;
const setRow = (name, desc, ctl, select = false) => `<div class="am-setting${select ? ' am-setting-select' : ''}">
    <div class="am-setting-text"><div class="am-setting-name">${name}</div>${desc ? `<div class="am-setting-desc">${desc}</div>` : ''}</div>${ctl}
</div>`;

function syncPortraitSettings(root, s) {
    root.querySelectorAll('[data-am-types-options]').forEach(el => { el.hidden = !s.modules?.personality; });
    for (const [key] of portraitSettings) {
        const input = root.querySelector('input[data-set="' + key + '"]');
        if (input) input.checked = !!s[key];
    }
}

export function winSettingsHtml() {
    const s = settings();
    const mods = allModules();
    const sel = (key, label, opts, cur) => `<select class="am-select" data-set="${key}" aria-label="${esc(label)}">${opts.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    return `<div class="am-settings">
        <div class="am-set-title">Оформление</div>
        ${layoutPicker('window', s.layout)}
        <div class="am-set-title">Основное</div>
        <div class="am-card am-set-card">
            ${setRow('Включить расширение', 'Отношения, скрытые заметки для основной модели и чтения помощника.', toggle('enabled', !!s.enabled, 'Включить расширение'))}
            ${setRow('Язык', `<span id="am-lang-window">${langHint}</span>`, langPicker('window', s.lang), true)}
            ${setRow('Инфоблок в чате', 'Короткая строка: отношения, его чувство и направление.', toggle('showBlock', !!s.showBlock, 'Инфоблок в чате'))}
            ${setRow('Расположение инфоблока', 'Относительно последнего ответа персонажа.', sel('position', 'Расположение инфоблока', POSITIONS.map(([v, t]) => [v, t[0].toUpperCase() + t.slice(1)]), s.position), true)}
            ${setRow('Уведомления', 'Что изменилось в памяти пары после чтения — это уйдёт основной модели в следующей заметке. Сбои чтения — всегда, кроме «Выключены».', sel('notify', 'Уведомления', [['all', 'Все изменения'], ['key', 'Только важные'], ['off', 'Выключены']], s.notify), true)}
        </div>
        <div class="am-set-title">Помощник</div>
        <div class="am-card am-set-card">
            ${setRow('Профиль Connection Manager', 'Через какой профиль помощник читает историю.', '<select class="am-select" data-set="profile" aria-label="Профиль помощника"><option value="auto">Текущий профиль таверны</option></select>', true)}
            <div class="am-set-actions">
                <button type="button" class="am-secondary am-minor" data-rl-set="refresh">${icon('fa-arrows-rotate')}Обновить список</button>
                <button type="button" class="am-secondary am-minor" data-rl-set="ping">${icon('fa-plug-circle-check')}Проверить подключение</button>
            </div>
            <div class="rl-ping am-ping" hidden></div>
            ${setRow('Читает историю', 'Как часто помощник читает новые ответы. С «Психологией» лучше каждый ответ.', sel('every', 'Частота чтения', EVERY.map(([n]) => [n, EVERY_LABEL[n]]), s.every), true)}
            <div class="am-every-hint am-set-hint"${everyHint() ? '' : ' hidden'}>${everyHint()}</div>
            ${setRow('Помнит сообщений', 'Сколько последних сообщений видит помощник.', sel('depth', 'Сколько сообщений помнит помощник', DEPTHS.map(n => [n, String(n)]), s.depth), true)}
        </div>
        ${mods.length ? `<div class="am-set-title">Модули</div>
        <div class="am-card am-set-card">
            ${mods.map(m => setRow(esc(m.title), esc(m.about || ''), toggle(`mod:${m.id}`, !!(s.modules?.[m.id] ?? m.defaultOn ?? true), `Модуль ${m.title}`))).join('')}
            <div data-am-types-options ${s.modules?.personality ? '' : 'hidden'}>
                ${portraitSettings.map(([key, title, about]) => setRow(title, about, toggle(key, !!s[key], title))).join('')}
            </div>
        </div>` : ''}
        <div class="am-settings-note">Настройки сохраняются сразу и совпадают с меню расширений.</div>
    </div>`;
}

export function bindWinSettings(root) {
    fillProfiles(root);
    root.addEventListener('change', e => {
        const el = e.target;
        const key = el.dataset.set;
        if (key === 'profile') setSetting('profile', el.value);
        else if (key === 'lang' && el.checked) setSetting('lang', el.value);
        else if (key === 'layout' && el.checked) setSetting('layout', el.value);
        else if (key === 'position') setSetting('position', el.value);
        else if (key === 'every') setSetting('every', Number(el.value));
        else if (key === 'depth') setSetting('depth', Number(el.value));
        else if (key === 'notify') setSetting('notify', el.value);
    });
    root.addEventListener('click', e => {
        const t = e.target.closest('[data-am-toggle]');
        const act = e.target.closest('[data-rl-set]');
        if (t) {
            const key = t.dataset.amToggle;
            const on = t.getAttribute('aria-checked') !== 'true';
            t.setAttribute('aria-checked', on);
            if (key.startsWith('mod:')) setSetting('modules', { ...settings().modules, [key.slice(4)]: on });
            else setSetting(key, on);
        } else if (act?.dataset.rlSet === 'refresh') fillProfiles(root);
        else if (act?.dataset.rlSet === 'ping') ping(root);
    });
}

export function syncWinSettings(root) {
    syncPortraitSettings(root, settings());
    const s = settings();
    syncPickers(root, s);
    root.querySelectorAll('[data-am-toggle]').forEach(t => {
        const key = t.dataset.amToggle;
        let on;
        if (key.startsWith('mod:')) { const m = allModules().find(x => x.id === key.slice(4)); on = !!(s.modules?.[m?.id] ?? m?.defaultOn ?? true); } else on = !!s[key];
        t.setAttribute('aria-checked', on);
    });
    for (const key of ['position', 'every', 'depth', 'profile', 'notify']) {
        const sel = root.querySelector(`select[data-set="${key}"]`);
        if (sel && [...sel.options].some(o => o.value === String(s[key]))) sel.value = String(s[key]);
    }
    syncHint(root);
}

// #endregion

/** Ящик в меню расширений */
export function mountDrawer(openWindow) {
    let tries = 0;
    const iv = setInterval(() => {
        const box = document.querySelector('#extensions_settings2') || document.querySelector('#extensions_settings');
        if (!box) { if (++tries > 40) clearInterval(iv); return; }
        clearInterval(iv);
        if (document.getElementById(`${ID}-drawer`)) return;
        box.insertAdjacentHTML('beforeend', `
            <div class="inline-drawer rl-drawer" id="${ID}-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>${BRAND} ${esc(TITLE)}</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content rl-root am-theme" data-layout="${settings().layout}">
                    ${formHtml('drawer')}
                    <button type="button" class="menu_button rl-btn rl-wide" data-rl-set="open">${BRAND}Открыть окно отношений</button>
                </div>
            </div>`);
        const root = document.getElementById(`${ID}-drawer`);
        bindForm(root.querySelector('.rl-form'));
        root.querySelector('[data-rl-set="open"]').addEventListener('click', () => openWindow());
        onSettings(key => syncForm(root, key));
    }, 250);
}
