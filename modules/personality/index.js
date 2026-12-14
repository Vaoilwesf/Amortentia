import { ctx } from '../../core/const.js';
import { promptLanguage } from '../../core/language.js';
import { log } from '../../core/log.js';
import { settings } from '../../core/settings.js';
import { pinsOf, sourceLocator } from '../../core/store.js';
import { actors, allowedPair, init, keyOf, merge, profile, valid } from './model.js';
import { OBSERVE, STYLES, INITIAL, UPDATE, CONTEXT, FORMAT, REMINDER, WRITER } from './prompts.js';
import { panel } from './panel.js';

// Keep full evidence local. Only the recent choices and a compact history go back to the helper.
export function contextFor(p) {
    const earlier = p.scenes.slice(0, -3).map(s => [
        s.id, s.context, [...new Set(s.choices.map(x => x.id))].slice(-2), Object.entries(s.votes).slice(0, 3),
        s.choices.at(-1).text.slice(0, 60),
    ]);
    const recent = p.scenes.slice(-3).map(s => [
        s.id, s.context, s.choices.slice(-2).map(x => [x.id, x.private ? 'private' : 'visible', x.text.slice(0, 110)]),
        Object.entries(s.votes).slice(0, 4),
    ]);
    return { earlier, recent };
}

function ask({ mod, pins, sources, lang, langSlip }) {
    const chat = ctx().chat;
    const locate = sourceLocator(chat);
    const profiles = actors.map(a => profile(mod, a, chat, pins, locate));
    const observations = Object.fromEntries(actors.map((a, i) => [a, contextFor(profiles[i])]));
    const allChoices = profiles.flatMap(p => p.scenes.flatMap(s => s.choices));
    sources.prior = new Map(allChoices.map(x => [x.id, keyOf(x)]));
    const data = {
        OPEN_EPISODE: allChoices.length ? mod.scenes.at(-1)?.id : null,
        BOUNDED_OBSERVATIONS: observations,
        PATTERNS: profiles.flatMap((p, i) => p.pattern ? [[actors[i], p.pattern.text, p.pattern.nuance]] : []),
        EXCLUSIONS: profiles.flatMap(p => p.excluded.map(x => x.id)),
        CUE_HISTORY: Array.from(sources.evidence.values()).filter(x => x.cue).map(x => [x.id, x.cue]),
        ELIGIBLE_CODES: settings().personalityInfluence ? profiles[0].styles.filter(t => t.stable).map(t => t.code) : [],
    };
    const context = CONTEXT.replace(/\$([A-Z_]+)/g, (_, key) => key === 'LANG' ? promptLanguage(lang)
        : JSON.stringify(data[key]).replace(/[<>{}]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
    return [OBSERVE, STYLES, mod.started ? UPDATE : INITIAL,
        context, langSlip ? REMINDER.replace('$LANG', promptLanguage(lang)) : '', FORMAT].filter(Boolean).join('\n\n');
}

function apply({ mod, lines, sources, pins, lang, index, previousTypes }) {
    const rejected = [];
    const priorPatterns = mod.patterns && { ...mod.patterns };
    const count = merge(mod, lines, sources, ctx().chat, pins, lang, index, rejected);
    if (!count && previousTypes?.scenes?.length) {
        const freshPatterns = Object.fromEntries(actors.filter(a => mod.patterns?.[a] !== priorPatterns?.[a]).map(a => [a, mod.patterns[a]]));
        Object.assign(mod, structuredClone(previousTypes), { cue: null });
        mod.patterns = { ...previousTypes.patterns, ...freshPatterns };
    }
    const proposed = lines.filter(l => /^choice\s*[:=]/i.test(l)).length;
    if (proposed > count) log.warn(`Принято наблюдений: ${count} из ${proposed}. Пропущено: ${rejected.join(', ') || 'повтор'}.`, 'типы личности');
    // Analysis remains local to this panel. Do not copy persona observations into shared notes.
    return [];
}

function inject({ mod, pins, stale, state }) {
    const cue = mod.cue;
    if (!cue || !settings().personalityInfluence || stale?.busy || stale?.behind) return '';
    const chat = ctx().chat;
    if (Object.keys(pinsOf('psychology').portrait || {}).length || state.mods?.psychology?.effect?.turn === state.turn) return '';
    const p = profile(mod, 'char', chat, pins);
    const source = p.scenes.at(-1)?.choices.find(x => keyOf(x) === cue.key);
    if (!source || source.hidden || chat.slice(source.index + 1).some(m => !m.is_user && !m.is_system && m.mes)) return '';
    if (!p.styles.some(t => t.code === cue.code && t.stable)
        || p.scenes.at(-1)?.votes[cue.code] !== 'support'
        || p.scenes.slice(-2).some(s => s.choices.some(x => x.cue))) return '';
    if (!allowedPair(cue.pair)) return '';
    return WRITER.replace('$CONCERN_A', cue.pair[0]).replace('$CONCERN_B', cue.pair[1]);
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
    id: 'personality', title: 'Типы личности', icon: 'fa-chart-pie', section: 'TYPES', optional: true,
    about: 'Психологические портреты и диаграммы по игре. Анализ идёт вместе с обычным чтением.',
    defaultOn: false, init, ask, apply, inject, panel, action,
};
