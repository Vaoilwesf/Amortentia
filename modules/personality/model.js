import { kv } from '../../core/engine.js';
import { sourceLocator } from '../../core/store.js';

export const codes = 'psychopathic narcissistic schizoid paranoid depressive manic masochistic obsessive_compulsive hysterical'.split(' ');
export const actors = ['char', 'user'];
const contexts = 'closeness autonomy evaluation conflict loss responsibility uncertainty ordinary other'.split(' ');
const concerns = 'agency reciprocity worth connection privacy safety trust responsibility grief vitality dignity order spontaneity recognition'.split(' ');
export const allowedPair = pair => Array.isArray(pair) && pair.length === 2 && pair[0] !== pair[1] && pair.every(v => concerns.includes(v));
const all = [...codes, 'self_worth'];
const unique = xs => [...new Set(xs)];
export const init = () => ({ seq: 0, scenes: [], summaries: [], cue: null });
// Stored keys are immutable. mN is a display/prompt address and can change on each reload.
export const keyOf = x => x.key || [x.id, x.swipe, x.print].join(':');
export const valid = (x, chat) => sourceLocator(chat)(x) >= 0;
function resolveChoice(x, locate, chat) {
    const index = locate(x);
    if (index < 0) return null;
    return { ...x, key: keyOf(x), id: 'm' + index, index, hidden: !!chat[index].is_system };
}

// Hidden story still counts. Deleted, edited, excluded or swiped-away evidence does not.
function episode(id, choices) {
    const votes = {};
    for (const x of choices) {
        const rivals = unique(x.signals.filter(t => t.direction === 'support' && t.code !== 'self_worth').map(t => t.code));
        for (const { code, direction } of x.signals) {
            const clash = rivals.length > 1 && rivals.includes(code);
            const echo = direction === 'support' && choices.some(c => c.cue === code);
            if (echo || clash || (votes[code] && votes[code] !== direction)) votes[code] = 'ambiguous';
            else votes[code] = direction;
        }
    }
    const positive = codes.filter(k => votes[k] === 'support');
    if (positive.length > 2) for (const k of positive) votes[k] = 'ambiguous';
    return { id, choices, context: choices[0].context, votes };
}

function scores(scenes) {
    return all.map(code => {
        const hits = scenes.filter(s => s.votes[code] === 'support');
        const S = hits.length, C = scenes.filter(s => s.votes[code] === 'counter').length;
        const K = unique(hits.map(s => s.context)).length;
        const decisions = scenes.map(s => s.votes[code]).filter(v => v === 'support' || v === 'counter');
        const review = S > 0 && (C >= S || decisions.slice(-2).join() === 'counter,counter');
        const repeated = !review && S >= 2;
        const stable = repeated && scenes.length >= 6 && S >= 3 && K >= 2 && S - C >= 2;
        return { code, S, C, K, score: S - C, review, repeated, stable };
    }).sort((a, b) => b.score - a.score || b.S - a.S);
}

// Replay independent scenes. A continued episode or a reread cannot advance the streak.
function leadership(history) {
    let leader = '', challenger = '', streak = 0, tied = [];
    for (let i = 6; i <= history.length; i++) {
        const list = scores(history.slice(Math.max(0, i - 12), i)).filter(x => x.stable && codes.includes(x.code));
        const best = list[0];
        const old = list.find(x => x.code === leader);
        tied = list.filter(x => x.score === best.score).map(x => x.code);
        if (!old) leader = tied.length === 1 ? best.code : '';
        if (old && tied.length === 1 && best.code !== leader) {
            streak = challenger === best.code ? streak + 1 : 1;
            challenger = best.code;
            if (best.score - old.score >= 2 || streak >= 2) leader = best.code;
        } else {
            challenger = '';
            streak = 0;
        }
    }
    return { leader: tied.length > 1 ? '' : leader, tied: tied.length > 1 ? tied : [] };
}

// Allocate exactly 100 integer points by largest remainder. Unclassified choices stay visible.
export function sectors(scenes) {
    const weights = new Map();
    for (const scene of scenes) {
        const styles = codes.filter(k => scene.votes[k] === 'support');
        if (!styles.length) styles.push('neutral');
        for (const k of styles) weights.set(k, (weights.get(k) || 0) + 1 / styles.length);
    }
    const parts = Array.from(weights, ([code, w]) => {
        const raw = w * 100 / scenes.length;
        return { code, percent: Math.floor(raw), remainder: raw % 1 };
    }).sort((a, b) => b.remainder - a.remainder);
    const left = 100 - parts.reduce((n, p) => n + p.percent, 0);
    for (const item of parts.slice(0, left)) item.percent++;
    return Object.fromEntries(parts.map(x => [x.code, x.percent]));
}

export function profile(mod, actor, chat, pins = {}, locate = sourceLocator(chat)) {
    const history = [], excluded = [];
    for (const scene of mod.scenes) {
        const choices = [];
        for (const x of scene.choices) {
            if (x.actor !== actor) continue;
            const source = resolveChoice(x, locate, chat);
            if (!source) continue;
            if (pins.excluded?.[keyOf(x)]) excluded.push(source);
            else choices.push(source);
        }
        if (choices.length) history.push(episode(scene.id, choices));
    }
    const scenes = history.slice(-12);
    const rows = scores(scenes);
    const styles = rows.filter(x => x.code !== 'self_worth' && x.S);
    const p = { scenes, styles, excluded, worth: rows.find(x => x.code === 'self_worth'),
        ...leadership(history), parts: sectors(scenes), summaries: [] };
    p.summaries = mod.summaries.filter(s => s.actor === actor && grounded(s, p));
    const narrative = mod.patterns?.[actor];
    const current = new Set(scenes.flatMap(s => s.choices.map(keyOf)));
    if (narrative?.refs?.length >= 2 && narrative.refs.every(ref => current.has(ref))) p.pattern = narrative;
    return p;
}

function grounded(s, p) {
    if (!s.codes.every(k => p.styles.some(t => t.code === k && t.repeated))) return false;
    const matches = p.scenes.filter(e => s.codes.every(k => e.votes[k] === 'support'
        && e.choices.some(c => s.refs.includes(keyOf(c)) && c.signals.some(t => t.code === k && t.direction === 'support'))));
    return matches.length >= 2 && s.refs.every(ref => matches.some(e => e.choices.some(c => keyOf(c) === ref)));
}

const prose = (s, max = 240) => !!s && s !== 'none' && s.length <= max && !/[<>{}]/.test(s)
    && !/^(?:unknown|same|нет (?:данных|упоминаний)|not mentioned|no evidence)/i.test(s);
const optional = s => s === 'none' ? '' : prose(s) ? s : '';
const split = s => s.split('|').map(v => v.trim());
const belongs = (x, e) => x && e && x.index >= e.start && x.index <= e.end;

// Compare contiguous words, tolerating the typography and Markdown rendered by the client.
const normal = value => value.normalize('NFC').replace(/[*_~\u200B]/g, '').replace(/[«»„“”"]/g, '"')
    .replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
export function verified(body, excerpt) {
    const s = normal(excerpt).replace(/^"|"$/g, '').trim();
    return s.length >= 4 && s.length <= 120 && /\p{L}/u.test(s) && normal(body).includes(s);
}

export function merge(mod, lines, sources, chat, pins, lang, index, rejected = []) {
    const initial = !mod.started;
    const locate = sourceLocator(chat);
    const seen = new Set(mod.scenes.flatMap(e => e.choices.map(locate)).filter(i => i >= 0));
    const eligible = id => {
        const x = sources.evidence.get(id);
        return x?.eligible && (initial || x.fresh) && locate(x) >= 0 ? x : null;
    };
    const previous = profile(mod, 'char', chat, pins, locate);
    const old = mod.scenes.at(-1);
    const batch = new Map(), pending = [], used = new Map();
    let last = -1, current = null, count = 0;
    for (const line of lines.slice(0, 100)) {
        const [kind, value] = kv(line);
        const f = split(value);
        // Some providers omit context even when a literal, verifiable excerpt is present.
        if (kind === 'choice' && f.length === 8 && ['visible', 'private'].includes(f[3])) {
            const x = eligible(f[2]);
            if (x && !verified(x.body, f[5]) && verified(x.body, f[4])) f.splice(4, 0, 'other');
        }
        const [id, actor, ref, code, direction, basis, doubt] = f;
        if (kind === 'scene') {
            current = null;
            const start = eligible(ref)?.index, end = eligible(code)?.index;
            if (f.length !== 4 || id !== 's' + (batch.size + 1) || batch.size >= 4
                || start == null || end == null || start <= last || end < start
                || !(actor === 'new' || (actor === 'continue' && id === 's1' && old))) continue;
            last = end;
            batch.set(id, { start, end, choices: [], prior: actor === 'continue' ? old : null });
        } else if (kind === 'choice') {
            current = null;
            const e = batch.get(id), x = eligible(ref);
            // Trailing purpose and alternative can be omitted. Never guess authorship or a quotation.
            const issue = f.length < 7 || f.length > 9 ? 'формат' : !belongs(x, e) ? 'границы сцены'
                : x.actor !== actor ? 'автор' : pins.excluded?.[keyOf(x)] ? 'исключено'
                : !['visible', 'private'].includes(code) ? 'видимость'
                : !verified(x.body, basis) ? 'цитата'
                : !prose(doubt) ? 'описание' : seen.has(locate(x)) ? 'повтор' : '';
            if (issue) { rejected.push((x?.id || '?') + ' — ' + issue); continue; }
            const excerpts = used.get(ref) || [];
            const excerpt = normal(basis);
            if (excerpts.some(t => t.includes(excerpt) || excerpt.includes(t))
                || e.choices.filter(c => c.actor === actor).length >= 2) continue;
            used.set(ref, [...excerpts, excerpt]);
            current = { id: ref, index: x.index, print: x.print, swipe: x.swipe, stamp: x.stamp, actor, cue: x.cue,
                context: contexts.includes(direction) ? direction : 'other', private: code === 'private', text: doubt, purpose: optional(f[7]),
                alternative: optional(f[8]), lang, signals: [] };
            e.choices.push(current);
            count++;
        } else if (kind === 'signal') {
            if ((f.length !== 6 && f.length !== 7) || !current || current.actor !== actor || current.id !== ref
                || !batch.get(id)?.choices.includes(current) || !all.includes(code)
                || !['support', 'counter', 'ambiguous'].includes(direction) || !prose(basis)
                || current.signals.length >= 4) continue;
            current.signals.push({ code, direction, basis, doubt: optional(doubt) });
        } else if (['portrait', 'link', 'cue', 'pattern'].includes(kind)) pending.push([kind, f]);
    }
    mod.cue = null;
    if (!count && !pending.some(([kind]) => kind === 'pattern')) return 0;
    if (count) mod.started = true;
    for (const entry of batch.values()) {
        if (!entry.choices.length) continue;
        const scene = entry.prior || { id: ++mod.seq, choices: [] };
        if (!entry.prior) mod.scenes.push(scene);
        scene.choices.push(...entry.choices);
        // Keep early and recent observations in a long continuing episode.
        scene.choices = actors.flatMap(a => {
            const xs = scene.choices.filter(x => x.actor === a);
            return xs.length > 6 ? [...xs.slice(0, 2), ...xs.slice(-4)] : xs;
        });
        entry.saved = scene;
    }
    // Two extra episodes to reconstruct a leadership change at the window boundary.
    const retain = new Set(actors.flatMap(a => mod.scenes.filter(e => e.choices.some(x => x.actor === a)).slice(-14)));
    mod.scenes = mod.scenes.filter(e => retain.has(e));
    // Retain original votes and anchors for recounts. Compact older explanations
    // in the new snapshot only; historical snapshots keep their own detail.
    const short = (s, n) => s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
    for (const actor of actors) {
        const episodes = mod.scenes.filter(s => s.choices.some(x => x.actor === actor));
        for (const scene of episodes.slice(0, -4)) {
            for (const x of scene.choices.filter(c => c.actor === actor)) {
                x.text = short(x.text, 140);
                delete x.alternative;
                delete x.purpose;
                for (const signal of x.signals) {
                    signal.basis = short(signal.basis, 100);
                    delete signal.doubt;
                }
            }
        }
    }
    const profiles = Object.fromEntries(actors.map(a => [a, profile(mod, a, chat, pins, locate)]));
    for (const [kind, f] of pending) {
        const [actor, a, b, c, d, e] = f;
        if (!actors.includes(actor)) continue;
        const p = profiles[actor];
        if (kind === 'cue') {
            const source = eligible(b);
            if (actor === 'char' && f.length === 6 && source?.actor === 'char' && source.index === index
                && batch.get(a)?.saved === mod.scenes.at(-1) && batch.get(a)?.choices.some(x => x.id === b && x.signals.some(t => t.code === c))
                && [previous, p].every(v => v.styles.some(t => t.code === c && t.stable))
                && p.scenes.at(-1)?.votes[c] === 'support' && allowedPair([d, e])) {
                mod.cue = { index, code: c, pair: [d, e], key: keyOf(source) };
            }
            continue;
        }
        const choices = p.scenes.flatMap(x => x.choices);
        const resolveRefs = value => {
            const ids = unique(value.split(',').map(x => x.trim()));
            const refs = ids.map(id => {
                const x = sources.evidence.get(id);
                const expected = sources.prior?.get(id) || (x && keyOf(x));
                const found = choices.find(c => expected ? keyOf(c) === expected : c.id === id);
                return found && keyOf(found);
            });
            return refs.every(Boolean) ? unique(refs) : [];
        };
        if (kind === 'pattern') {
            if (f.length < 3 || f.length > 4 || !prose(b, 430)) continue;
            const refs = resolveRefs(a);
            if (refs.length < 2 || refs.length > 6 || choices.some(x => normal(x.text) === normal(b))) continue;
            if (p.pattern && !refs.some(ref => [...used.keys()].some(id => keyOf(sources.evidence.get(id)) === ref))) continue;
            mod.patterns ??= {};
            mod.patterns[actor] = { refs, text: b, nuance: optional(c), lang };
            continue;
        }
        const link = kind === 'link';
        if (link ? f.length !== 6 || a === b || !['parallel', 'protects', 'contextual'].includes(c) || !prose(e)
            : f.length !== 7 || !prose(c)) continue;
        const refs = resolveRefs(link ? d : b);
        const summary = { actor, codes: link ? [a, b] : [a], refs, lang,
            text: link ? e : c, details: link ? [] : f.slice(4).map(optional).filter(Boolean) };
        if (refs.length < 2 || !grounded(summary, p)) continue;
        mod.summaries = mod.summaries.filter(s => s.actor !== actor || s.codes.join() !== summary.codes.join());
        mod.summaries.push(summary);
    }
    mod.summaries = mod.summaries.filter(s => grounded(s, profiles[s.actor])).slice(-20);
    return count;
}
