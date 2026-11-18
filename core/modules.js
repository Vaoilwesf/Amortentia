/*
 * Реестр модулей. Ядро (стадии, шкалы, вехи, чувство) работает всегда; всё остальное — модули,
 * которые включаются и выключаются в меню. Каждый модуль — объект:
 *
 * {
 *   id: 'taste',                        // латиница, уникально; ключ в state.mods и в настройках
 *   title: 'Вкус', icon: 'fa-…',        // для меню и вкладки
 *   about: 'одна строка — что делает',  // подпись в меню модулей
 *   defaultOn: true,
 *   section: 'TASTE',                   // имя своей секции в ответе помощника: [TASTE] … [/TASTE]
 *
 *   init(state)                         // → начальное состояние модуля (кладётся в state.mods[id])
 *   ask({ state, mod, first })          // → текст задания помощнику для своей секции ('' — в этот раз не нужно)
 *   apply({ state, mod, lines, first }) // разобрать свои строки ответа, поменять mod; → [{ sign, text }] — что изменилось
 *   inject({ state, mod })              // → строки для основной модели (скрытый инджект) или ''
 *   panel({ state, mod })               // → { title, icon, html } — панель в инфоблоке и в окне, или null
 *   action(name, el, { state, mod })    // кнопки с data-rl-act="<id>:<name>"; вернуть true, если состояние поменялось
 * }
 *
 * Все функции необязательны. Ядро собирает задания всех включённых модулей в ОДИН запрос к помощнику,
 * каждый модуль разбирает только свою секцию: сломанная секция одного модуля не ломает остальные.
 */
import { settings, isEnabled } from './settings.js';
import { log } from './log.js';

const list = [];

export function register(mod) {
    if (!mod?.id || !/^[a-z][a-z0-9_]*$/.test(mod.id)) throw new Error(`модуль без правильного id: ${mod?.id}`);
    if (list.some(m => m.id === mod.id)) return;
    mod.section ??= mod.id.toUpperCase();
    list.push(mod);
}

export const allModules = () => list.slice();
export const moduleOn = m => isEnabled() && (settings().modules?.[m.id] ?? m.defaultOn ?? true);
export const activeModules = () => list.filter(moduleOn);

/** Своё состояние модуля в состоянии отношений: создаётся при первом обращении */
export function modState(state, m) {
    state.mods ??= {};
    if (state.mods[m.id] === undefined) {
        try { state.mods[m.id] = m.init ? m.init(state) : {}; } catch (e) { log.error(`модуль ${m.id}: init — ${e.message}`); state.mods[m.id] = {}; }
    }
    return state.mods[m.id];
}

/** Вызвать функцию модуля, не уронив ядро */
export function call(m, fn, arg, fallback) {
    if (typeof m[fn] !== 'function') return fallback;
    try { return m[fn](arg); } catch (e) { log.error(`модуль ${m.id}: ${fn} — ${e.message}`); return fallback; }
}
