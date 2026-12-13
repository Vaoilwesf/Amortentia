import { ctx } from '../../core/const.js';
import { promptLanguage } from '../../core/language.js';
import { log } from '../../core/log.js';
import { settings } from '../../core/settings.js';
import { pinsOf } from '../../core/store.js';
import { actors, allowedPair, init, keyOf, merge, profile, valid } from './model.js';
import { OBSERVE, STYLES, INITIAL, UPDATE, CONTEXT, FORMAT, REMINDER, WRITER } from './prompts.js';
import { panel } from './panel.js';

function ask({ mod, pins, sources, lang, langSlip }) {
    const chat = ctx().chat;
    const profiles = actors.map(a => profile(mod, a, chat, pins));
    const observations = profiles.flatMap((p, i) => p.scenes.map(s => [
        s.id, actors[i], s.context, s.choices.map(x => [x.id, x.private ? 'private' : 'visible', x.text.slice(0, 100)]), Object.entries(s.votes),
    ]));
    const data = {
        OPEN_EPISODE: observations.length ? mod.scenes.at(-1)?.id : null,
        BOUNDED_OBSERVATIONS: observations,
        EXCLUSIONS: profiles.flatMap(p => p.excluded.map(x => x.id)),
        CUE_HISTORY: Array.from(sources.evidence.values()).filter(x => x.cue).map(x => [x.id, x.cue]),
        ELIGIBLE_CODES: settings().personalityInfluence ? profiles[0].styles.filter(t => t.stable).map(t => t.code) : [],
    };
    const context = CONTEXT.replace(/\$([A-Z_]+)/g, (_, key) => key === 'LANG' ? promptLanguage(lang)
        : JSON.stringify(data[key]).replace(/[<>{}]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
    return [OBSERVE, STYLES, mod.started ? UPDATE : INITIAL,
        'Prior rows contain episode id, actor, context, choices with ownership and visibility, then votes. Use only eligible messages for scene endpoints. An empty reviewable list forbids cues.',
        context, langSlip ? REMINDER.replace('$LANG', promptLanguage(lang)) : '', FORMAT].filter(Boolean).join('\n\n');
}

function apply({ mod, lines, sources, pins, lang, index }) {
    const rejected = [];
    const count = merge(mod, lines, sources, ctx().chat, pins, lang, index, rejected);
    const proposed = lines.filter(l => /^choice\s*[:=]/i.test(l)).length;
    if (proposed > count) log.warn(`Принято наблюдений: ${count} из ${proposed}. Пропущено: ${rejected.join(', ') || 'повтор'}.`, 'типы личности');
    // Analysis remains local to this panel. Do not copy persona observations into shared notes.
    return [];
}

function inject({ mod, pins, stale, state }) {
    const cue = mod.cue;
    if (!cue || !settings().personalityInfluence || stale?.busy || stale?.behind) return '';
    const chat = ctx().chat;
    if (chat.slice(cue.index + 1).some(m => !m.is_user && !m.is_system && m.mes)) return '';
    if (Object.keys(pinsOf('psychology').portrait || {}).length || state.mods?.psychology?.effect?.turn === state.turn) return '';
    const p = profile(mod, 'char', chat, pins);
    if (!p.styles.some(t => t.code === cue.code && t.stable)
        || !p.scenes.at(-1)?.choices.some(x => keyOf(x) === cue.key)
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
    about: 'Два портрета по поступкам в игре. Увеличивает объём обычного чтения.',
    defaultOn: false, init, ask, apply, inject, panel, action,
};
