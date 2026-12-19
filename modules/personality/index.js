import { ctx } from '../../core/const.js';
import { promptLanguage } from '../../core/language.js';
import { log } from '../../core/log.js';
import { sourceLocator } from '../../core/store.js';
import { actors, allowedPair, init, keyOf, merge, profile, regulation, turnMap, valid } from './model.js';
import { OBSERVE, STYLES, INITIAL, UPDATE, CONTEXT, FORMAT, REMINDER, WRITER } from './prompts.js';
import { panel } from './panel.js';

// Keep full evidence local. Only the recent choices and a compact history go back to the helper.
export function contextFor(p) {
    const pack = (s, recent) => [
        s.id,
        s.choices.map(x => [x.id, x.private ? 'private' : 'visible', x.context,
            x.text.slice(0, recent ? 175 : 100), x.purpose?.slice(0, recent ? 110 : 64) || '',
            ...(recent && x.alternative ? [x.alternative.slice(0, 100)] : [])]),
        Object.entries(s.votes).slice(0, 4),
    ];
    return {
        earlier: p.scenes.slice(0, -3).map(s => pack(s, false)),
        recent: p.scenes.slice(-3).map(s => pack(s, true)),
    };
}

function ask({ mod, pins, sources, lang, langSlip, first }) {
    const chat = ctx().chat;
    const locate = sourceLocator(chat);
    const profiles = actors.map(a => profile(mod, a, chat, pins, locate));
    const observations = Object.fromEntries(actors.map((a, i) => [a, contextFor(profiles[i])]));
    const allChoices = profiles.flatMap(p => p.scenes.flatMap(s => s.choices));
    sources.prior = new Map(allChoices.map(x => [x.id, keyOf(x)]));
    sources.anchors = new Map(allChoices.map(x => [x.id, x]));
    sources.initialTurns = !!first;
    sources.turns = turnMap(sources.evidence, first || !mod.started);
    for (const id of sources.prior.keys()) sources.turns.delete(id);
    for (const p of profiles) for (const x of p.excluded) sources.turns.delete(x.id);
    const data = {
        TURNS: Object.fromEntries(sources.turns),
        BOUNDED_OBSERVATIONS: observations,
        PATTERNS: profiles.flatMap((p, i) => p.pattern ? [[actors[i], p.pattern.text, p.pattern.nuance]] : []),
        EXCLUSIONS: profiles.flatMap(p => p.excluded.map(x => x.id)),
        CUE_HISTORY: Array.from(sources.evidence.values()).filter(x => x.cue).map(x => [x.id, x.cue]),
    };
    const context = CONTEXT.replace(/\$([A-Z_]+)/g, (_, key) => key === 'LANG' ? promptLanguage(lang)
        : JSON.stringify(data[key]).replace(/[<>{}]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
    return [OBSERVE, STYLES, mod.started ? UPDATE : INITIAL,
        context, langSlip ? REMINDER.replace('$LANG', promptLanguage(lang)) : '', FORMAT].filter(Boolean).join('\n\n');
}

function apply({ mod, lines, sources, pins, lang, index, previousTypes }) {
    const rejected = [];
    const count = merge(mod, lines, sources, ctx().chat, pins, lang, index, rejected);
    if (!count && !mod.scenes.length && previousTypes?.scenes?.length) {
        Object.assign(mod, structuredClone(previousTypes), { cue: null });
    }
    const proposed = lines.filter(l => /^choice\s*[:=]/i.test(l)).length;
    if (proposed > count) log.warn(`Принято наблюдений: ${count} из ${proposed}. Пропущено: ${rejected.join(', ') || 'повтор'}.`, 'типы личности');
    const totals = actors.map(a => {
        const p = profile(mod, a, ctx().chat, pins);
        return (a === 'char' ? 'персонаж' : 'персона') + ' — сцен ' + p.scenes.length
            + ', типов с поддержкой ' + p.styles.length + ', обобщение ' + (p.pattern ? 'есть' : 'пока нет');
    });
    log.info('Новых наблюдений ' + count + '. ' + totals.join('. '), 'типы личности');
    return [];
}

// Only predefined English concerns derived from the bot's own evidence can
// enter the writer's prompt. No free text, type labels or persona hypotheses.
function inject({ mod, pins, stale }) {
    const chat = ctx().chat;
    const p = profile(mod, 'char', chat, pins);
    const cue = mod.cue;
    let pair = p.focus?.pair;
    if (!pair && cue && !stale?.busy && !stale?.behind) {
        const source = p.scenes.at(-1)?.choices.find(x => keyOf(x) === cue.key);
        if (source && !source.hidden && !chat.slice(source.index + 1).some(m => !m.is_user && !m.is_system && m.mes)
            && p.styles.some(t => t.code === cue.code && t.stable) && p.scenes.at(-1)?.votes[cue.code] === 'support'
            && !p.scenes.slice(-2).some(s => s.choices.some(x => x.cue))) pair = cue.pair;
    }
    if (allowedPair(pair)) {
        const strategy = regulation(p.focus?.strategy);
        const focus = 'For {{char}}, ' + pair[0] + ' and ' + pair[1] + ' may both matter here.'
            + (strategy ? ' A previously observed way of managing this tension is ' + strategy.replace('_', ' ') + '. Consider its limits and how it may evolve.' : '');
        return WRITER.replace('$FOCUS', focus);
    }
    if (cue || mod.focus || !p.scenes.length || p.scenes.at(-1).choices.some(x => x.cue)) return '';
    // Older snapshots and shorter reads may not yet contain a focus. Only
    // use source contexts already shown in the story, never predicted feelings.
    const known = ['closeness', 'autonomy', 'evaluation', 'conflict', 'loss', 'responsibility', 'uncertainty'];
    const choices = p.scenes.flatMap(s => s.choices).filter(x => !p.pattern || p.pattern.refs.includes(keyOf(x)));
    const contexts = [...new Set(choices.reverse().map(x => x.context).filter(x => known.includes(x)))].slice(0, 2);
    if (!contexts.length) return '';
    return WRITER.replace('$FOCUS', 'Consider how {{char}} has handled ' + contexts.join(' and ')
        + ' in the story so far. Distinguish situational pressure from an established tendency.');
}

function action({ name, el, mod, pins }) {
    const key = el.dataset.key;
    if (name !== 'exclude' || !mod.scenes.some(s => s.choices.some(x => keyOf(x) === key && valid(x, ctx().chat)))) return false;
    pins.excluded ??= {};
    if (pins.excluded[key]) delete pins.excluded[key];
    else pins.excluded[key] = true;
    return true;
}

export default {
    id: 'personality', title: 'Типы личности', icon: 'fa-chart-pie', section: 'TYPES',
    about: 'Портреты формируются по игре. Наблюдения о персонаже влияют на его отыгрыш. За персону решает игрок.',
    defaultOn: false, init, ask, apply, inject, panel, action,
};
