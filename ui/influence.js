/*
 * Что расширение изменило в памяти пары после чтения — в живой журнал всегда, уведомлением — по настройке.
 * Всё записанное уйдёт основной модели в следующей скрытой заметке: так видно, как Амортенция влияет на ролевую.
 *   «Важные» — новое положение, сближение или отдаление, новые и закрытые обещания, планы, обиды, конфликты, тайны;
 *   «Все» — ещё черты, факты и изменения внутри открытых пунктов.
 * Сбой чтения — уведомление с кнопкой «Повторить» (кроме «Выкл»).
 */
import { TITLE, shortName, ctx } from '../core/const.js';
import { SHIFTS } from '../core/engine.js';
import { log } from '../core/log.js';
import { settings } from '../core/settings.js';
import { onReadDone, readReply } from '../core/reader.js';
import { toast } from './notify.js';

const KEY = new Set(['first', 'status', 'add', 'done', 'dropped', 'broken']);
const HOT = new Set(['grudge', 'conflict']);
const cut = (t, n = 120) => { const s = String(t || '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

/** Как выглядит уведомление: по самому заметному изменению */
function lookOf(state, list) {
    if (list.some(c => c.type === 'broken')) return { icon: 'fa-heart-crack', tone: 'down' };
    if (list.some(c => c.type === 'first')) return { icon: 'fa-book-open', tone: 'accent' };
    if (state.rel.shift === 'closer') return { icon: 'fa-arrow-trend-up', tone: 'up' };
    if (state.rel.shift === 'apart') return { icon: 'fa-arrow-trend-down', tone: 'down' };
    if (list.some(c => c.type === 'add' && HOT.has(c.kind))) return { icon: 'fa-bolt', tone: 'down' };
    if (list.some(c => c.type === 'done')) return { icon: 'fa-circle-check', tone: 'up' };
    return { icon: 'fa-heart-pulse', tone: 'accent' };
}

export function watchInfluence(openWindow) {
    onReadDone(({ index, state, error }) => {
        const mode = settings().notify;
        if (error) {
            if (mode === 'off') return;
            toast({ title: `${TITLE} · помощник не ответил`, lines: [cut(error, 160)], icon: 'fa-triangle-exclamation', tone: 'warn', time: 12000, action: 'Повторить', onAction: () => readReply(index, { again: true }), onOpen: () => openWindow('help') });
            return;
        }
        const last = state?.last;
        if (!last) return;
        const all = [...(last.changes || []), ...(last.mods || []).map(m => ({ ...m, type: 'module' }))];
        // в журнал — всё, что изменилось: там видно и то, что в уведомление не попало
        for (const c of all) log.event(c.text, c.type === 'module' ? 'модуль' : 'память');
        if (!all.length) log.event('без изменений: память та же, заметка прежняя', 'память');

        if (mode === 'off') return;
        const shown = mode === 'all' ? all : all.filter(c => KEY.has(c.type) || (c.type === 'change' && HOT.has(c.kind)));
        const moved = state.rel.shift === 'closer' || state.rel.shift === 'apart';
        if (!shown.length && !(moved && mode === 'all')) return;

        const shift = SHIFTS[state.rel.shift];
        const head = last.first ? 'прочитал историю' : moved ? shift.label : 'изменилось';
        const lines = shown.slice(0, 3).map(c => cut(c.text));
        if (shown.length > 3) lines[2] = `${cut(shown[2].text, 80)} · и ещё ${shown.length - 3}`;
        if (!lines.length) lines.push(`${shortName(ctx().name2)} и ${shortName(ctx().name1)}: ${shift.label}`);
        toast({ title: `${TITLE} · ${head}`, lines, ...lookOf(state, shown), time: 8000, onOpen: () => openWindow() });
    });
}
