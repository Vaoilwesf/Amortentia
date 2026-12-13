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
import { hintFor } from '../core/side.js';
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
        const en = settings().lang === 'en';
        if (error) {
            if (mode === 'off') return;
            const hint = hintFor(error);
            toast({ title: `${TITLE} · чтение не прошло`, lines: [cut(error, 140), ...(hint ? [cut(hint, 160)] : [])], icon: 'fa-triangle-exclamation', tone: 'warn', time: 12000, action: 'Повторить', onAction: () => readReply(index, { again: true }), onOpen: () => openWindow('help') });
            return;
        }
        const last = state?.last;
        if (!last) return;
        const mods = (last.mods || []).map(m => ({ ...m, module: true }));
        const all = [...(last.changes || []), ...mods];
        // в журнал — всё, что изменилось: там видно и то, что в уведомление не попало
        for (const c of all) log.event(c.type === 'effect' ? `влияние: ${c.text}${c.why ? ` (почему: ${c.why})` : ''}` : c.text, c.module ? 'психология' : 'память');

        if (mode === 'off') return;
        const effect = mods.find(m => m.type === 'effect');
        const key = all.filter(c => c !== effect && (KEY.has(c.type) || (c.type === 'change' && HOT.has(c.kind)) || (c.module && (c.type === 'psy-trust' || c.type === 'psy-doubt'))));
        const shown = mode === 'all' ? all.filter(c => c !== effect) : key;
        const moved = state.rel.shift === 'closer' || state.rel.shift === 'apart';

        // главное — как Амортенция меняет его поведение сейчас: одно предложение и почему
        if (effect) {
            const extra = shown.slice(0, mode === 'all' ? 2 : 1).map(c => cut(c.text, 160));
            toast({ title: `${TITLE} · ${en ? 'impact' : 'влияние'}`, lines: [effect.text, ...extra], why: effect.why ? `${en ? 'Why' : 'Почему'}: ${effect.why}` : '', icon: 'fa-brain', tone: lookOf(state, shown).tone === 'down' || effect.sign < 0 ? 'down' : 'accent', time: 10000, onOpen: () => openWindow() });
            return;
        }
        // «все»: даже без новых пунктов показываем, что обновилось в заметке (чувства, что происходит)
        if (mode === 'all' && !shown.length && last.updated?.length) shown.push({ type: 'updated', text: `${en ? 'Updated' : 'Обновлено'}: ${last.updated.join(', ')}` });
        if (!shown.length && !(moved && mode === 'all')) return;

        const shift = SHIFTS[state.rel.shift];
        const direction = en ? shift.en : shift.label;
        const head = last.first ? (en ? 'first reading' : 'прочитал историю') : moved ? direction : (en ? 'changes' : 'изменилось');
        const lines = shown.slice(0, 3).map(c => cut(c.text, 160));
        if (shown.length > 3) lines[2] = `${cut(shown[2].text, 100)} · ${en ? 'more' : 'и ещё'} ${shown.length - 3}`;
        if (!lines.length) lines.push(`${shortName(ctx().name2)} ${en ? 'and' : 'и'} ${shortName(ctx().name1)}: ${direction}`);
        toast({ title: `${TITLE} · ${head}`, lines, ...lookOf(state, shown), time: 9000, onOpen: () => openWindow() });
    });
}
