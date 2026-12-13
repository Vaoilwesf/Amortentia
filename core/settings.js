/*
 * Настройки — в extension_settings таверны (сохраняются на сервере, а не в браузере).
 * Пока: включено, инфоблок в чате и где он, профиль помощника, как часто и сколько сообщений читает помощник.
 * Плюс включение модулей: settings().modules[id] = true/false.
 */
import { ID, OLD_IDS, ctx } from './const.js';

const DEFAULTS = {
    enabled: true,
    lang: 'ru',             // язык инфоблока, карточек и новых заметок
    profile: 'auto',        // id профиля Connection Manager; auto — тот, что выбран в таверне сейчас
    position: 'bottom',     // top | middle | bottom — внутри последнего ответа бота
    depth: 10,              // сколько последних сообщений читает помощник
    every: 3,               // помощник читает историю раз в столько ответов (1 — каждый ответ)
    modules: {},            // id модуля → вкл/выкл (нет записи — как задумано модулем)
    personalityPercent: true,
    personalityInfluence: false,
    showBlock: true,        // строка отношений в чате (всё подробное — в окне)
    reportDetail: false,    // «У меня проблема!» с историей чата и запросами к помощнику целиком
    notify: 'key',          // уведомления о том, что изменилось в памяти: all — всё, key — важное, off — выкл (сбои чтения — при all и key)
    look: 'glass',          // вид окна и строки: glass — Smoked Glass; theme — цвета, шрифт и размытие темы таверны (акцент остаётся пепельно-розовым)
};

export const POSITIONS = [
    ['top', 'сверху', 'fa-arrow-up'],
    ['middle', 'посередине', 'fa-grip-lines'],
    ['bottom', 'снизу', 'fa-arrow-down'],
];
export const DEPTHS = [5, 10, 20, 30];
export const LANGUAGES = [['ru', 'Русский'], ['en', 'English']];
export const EVERY = [[1, 'каждый ответ'], [3, 'раз в 3'], [5, 'раз в 5']];
export const NOTIFY = [['all', 'все', 'fa-bell'], ['key', 'важные', 'fa-star'], ['off', 'выкл', 'fa-bell-slash']];

export function settings() {
    const all = ctx().extensionSettings;
    // настройки со времён рабочего названия переезжают под новое
    if (!all[ID]) for (const old of OLD_IDS) if (all[old]) { all[ID] = all[old]; delete all[old]; ctx().saveSettingsDebounced(); break; }
    all[ID] ??= {};
    const s = all[ID];
    for (const [k, v] of Object.entries(DEFAULTS)) if (s[k] === undefined) s[k] = structuredClone(v);
    if (!POSITIONS.some(p => p[0] === s.position)) s.position = DEFAULTS.position;
    if (!LANGUAGES.some(([id]) => id === s.lang)) s.lang = DEFAULTS.lang;
    if (!DEPTHS.includes(Number(s.depth))) s.depth = DEFAULTS.depth;
    if (!EVERY.some(e => e[0] === Number(s.every))) s.every = DEFAULTS.every;
    if (!['glass', 'theme'].includes(s.look)) s.look = DEFAULTS.look;
    if (!NOTIFY.some(n => n[0] === s.notify)) s.notify = DEFAULTS.notify;
    // «Реализм» стал «Психологией»: выключенный реализм — выключенная психология
    if (s.modules && 'realism' in s.modules) { if (!('psychology' in s.modules)) s.modules.psychology = s.modules.realism; delete s.modules.realism; }
    return s;
}

const listeners = new Set();
/** Подписка на изменение настроек: меню в двух местах, инфоблок, инджект */
export const onSettings = fn => listeners.add(fn);

export function setSetting(key, value) {
    settings()[key] = value;
    ctx().saveSettingsDebounced();
    for (const fn of listeners) { try { fn(key); } catch (e) { console.error(e); } }
}

export const isEnabled = () => settings().enabled !== false;
/** Группы пока не поддерживаем: пара — только {{char}} и {{user}} */
export const inGroup = () => !!ctx().groupId;
export const isActive = () => isEnabled() && !inGroup() && ctx().characterId !== undefined;
