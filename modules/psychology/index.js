/*
 * Модуль «Психология» (вместо «Реализма»): психологическая память о нём и её влияние на следующие ответы.
 * Заметка основной модели — причины, состояния и рамки непрерывности, а не готовые реплики и жесты:
 * слова и поступки персонаж выбирает сам по сцене.
 *
 *   Портрет — какой он обычно: привязанность (склонность или «не определено» + как проявляется у него),
 *     в конфликте, защиты, потребности, что задевает, что возвращает равновесие, с кем он разный.
 *     У каждого пункта основание (карточка / видно в РП / вывод / вручную) и уверенность.
 *     Ручная правка закрепляется в метаданных чата (pins) — помощник её не перезаписывает, свайпы её не трогают.
 *   Состояние — что с ним сейчас и почему: несколько чувств сразу (к кому, что поддерживает, фаза, показано
 *     или выведено, что изменило бы), нагрузка, доверие по темам, мотивы и противоречия, что не установлено.
 *   Непрерывность — 1–3 рамки для следующего ответа («обида не снята — не играть её решённой»).
 *
 * Фазы двигают события истории; время само по себе не лечит. Её мысли и поступки модуль не пишет.
 */
import { PSY_RULE } from '../personality/prompts.js';
import { esc, icon } from '../../core/const.js';
import { cleared, kv, recentClosed, similar } from '../../core/engine.js';

// #region Справочники

export const ATTACH = {
    unknown: { label: 'не определено', en: 'not established' },
    secure: { label: 'надёжная', en: 'secure' },
    anxious: { label: 'тревожная', en: 'anxious' },
    avoidant: { label: 'избегающая', en: 'avoidant' },
    fearful: { label: 'тревожно-избегающая', en: 'fearful-avoidant' },
};
/** Фазы чувства — словами, без таймеров; порядок не обязателен */
export const PHASE = {
    arising: { label: 'возникло', en: 'just arisen' },
    active: { label: 'держится', en: 'active' },
    easing: { label: 'ослабевает', en: 'easing' },
    resolved: { label: 'разрешилось', en: 'resolved' },
};
/** Части портрета: ключ → подпись */
export const PORTRAIT = {
    attach: 'Привязанность',
    conflict: 'В конфликте',
    defenses: 'Чем защищается',
    needs: 'Что ему важно',
    triggers: 'Что задевает',
    soothe: 'Что возвращает равновесие',
    contexts: 'С кем он разный',
};
const PORTRAIT_EN = {
    attach: 'Attachment', conflict: 'In conflict', defenses: 'Defenses', needs: 'What matters to him',
    triggers: 'Sensitive topics', soothe: 'How he regains balance', contexts: 'How he varies by company',
};
const BASIS_EN = { card: 'from card', seen: 'observed', inference: 'inferred', manual: 'manual' };
export const BASIS = { card: 'из карточки', seen: 'видно в РП', inference: 'вывод', manual: 'вручную' };
export const SURE = { confirmed: 'подтверждено', tentative: 'предположительно' };
const SHOWN = { shown: 'показано', inferred: 'выведено' };

/** Синонимы нужны только для поиска старой темы. Текст сохраняем на выбранном языке. */
const TOPICS = { general: 'в целом', 'in general': 'в целом', overall: 'в целом', honesty: 'откровенность', openness: 'откровенность', promises: 'обещания', promise: 'обещания', fidelity: 'верность', loyalty: 'верность', decisions: 'решения', safety: 'безопасность', reliability: 'надёжность' };
const topicOf = t => String(t || '').trim() || 'в целом';
const topicKey = t => TOPICS[t.toLowerCase()] || t;

const MAX = { emotions: 6, past: 8, trust: 4, motives: 4, unknown: 4, continuity: 3 };

// #endregion

// #region Мелочи

/** Подписи, которые модели вставляют внутрь значений («toward: …», «cause: …»), — не часть текста */
const LABEL = /^(?:toward|towards|at|about|object|cause|because|reason|phase|stage|basis|would change|change|helps|against|wants?|needs?|open|item)\s*:\s*/i;
export const unlabel = v => { let x = String(v ?? '').trim(); for (let i = 0; i < 3 && LABEL.test(x); i++) x = x.replace(LABEL, '').trim(); return x; };
const pieces = v => String(v).split('|').map(x => unlabel(x));
/** Фаза словом в любом месте строки; старые слова 0.5 тоже понимаем */
const PHASE_WORD = { arising: 'arising', active: 'active', easing: 'easing', resolved: 'resolved', flared: 'arising', fresh: 'active', fading: 'easing', gone: 'resolved' };
const phaseOf = v => PHASE_WORD[String(v || '').trim().toLowerCase().replace(/[^a-z]/g, '')] || null;
const basisOf = v => (/^(shown|inferred)$/i.test(String(v || '').trim()) ? String(v).trim().toLowerCase() : null);
const keep = v => !v || /^(same|unchanged|без изменений|прежнее|-|—|–)$/i.test(String(v).trim());
const word = (v, dict) => { const k = String(v || '').toLowerCase().match(/[a-z]+/)?.[0]; return k && dict[k] ? k : null; };
const short = (t, n = 240) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const cap = t => (t ? t[0].toUpperCase() + t.slice(1) : t);
const end = t => String(t || '').trim().replace(/[\s.;,]+$/, '');
const idIn = (v, letter) => (new RegExp(`^${letter}\\s*\\d+$`, 'i').test(String(v || '').trim()) ? String(v).replace(/\s/g, '').toLowerCase() : null);
const POSITIVE = /нежн|радост|облегч|благодар|довер|тепл|любов|любит|спокой|гордост|надежд/i;

export function init() {
    return { portrait: {}, emotions: [], past: [], load: null, trust: [], motives: [], unknown: [], continuity: [], doubts: {}, effect: null, seq: 0, mseq: 0 };
}

const optionalText = value => /^(unknown|none|same)$/i.test(value || '') ? '' : value || '';

/** Состояние старого формата (сегодняшняя 0.5 до правок) → новый; недостающее — по умолчанию */
export function normalize(m) {
    const mod = { ...init(), ...(m || {}) };
    const OLD_STAGE = { flared: 'arising', fresh: 'active', easing: 'easing', fading: 'easing' };
    mod.emotions = (mod.emotions || []).map(e => ({
        id: e.id, name: unlabel(e.name), at: optionalText(unlabel(e.at ?? e.about ?? '')), cause: phaseOf(e.cause) || basisOf(e.cause) ? '' : optionalText(unlabel(e.cause ?? '')),
        phase: PHASE[e.phase] ? e.phase : OLD_STAGE[e.stage] || 'active', basis: e.basis || 'shown',
        change: optionalText(e.change ?? e.helps), since: e.since, touched: e.touched,
    }));
    if (mod.trust && !Array.isArray(mod.trust)) {
        const OLD = { trusting: 'доверяет', wary: 'насторожен', checking: 'проверяет', closed: 'закрылся', rebuilding: 'восстанавливается' };
        mod.trust = [{ topic: 'в целом', text: [OLD[mod.trust.stage], mod.trust.why].filter(Boolean).join(' — '), basis: 'inferred' }];
    }
    if (mod.load && !mod.load.text) mod.load = mod.load.what ? { text: mod.load.what, basis: 'seen' } : null;
    for (const p of Object.values(mod.portrait || {})) if (p && !p.sure) p.sure = p.basis === 'guess' ? 'tentative' : 'confirmed';
    for (const p of Object.values(mod.portrait || {})) if (p?.basis === 'guess') p.basis = 'inference';
    delete mod.behave; delete mod.helps; delete mod.weighs;
    for (const k of ['past', 'motives', 'unknown', 'continuity']) if (!Array.isArray(mod[k])) mod[k] = [];
    mod.trust = (mod.trust || []).map(t => ({ ...t, topic: topicOf(t.topic) }));
    mod.motives = mod.motives.map(m => ({ ...m, want: unlabel(m.want), against: unlabel(m.against) }));
    mod.doubts ??= {};
    return mod;
}

/** Портрет с учётом закреплённых руками пунктов: закреплённое всегда сверху */
const missing = v => /^(?:unknown|неизвестно|не указано|нет (?:данных|информации|упоминаний|сведений)|(?:not |never )(?:mentioned|specified|stated|described|provided)|no (?:mention|information|data|evidence))(?=$|[ .,!])|(?:карточк|персон)[^.!?]{0,40}(?:нет упоминаний|не (?:указан|описан|упомина|задан))|(?:card|persona) (?:does not|doesn't) (?:mention|specify|describe)/i.test(v || '');

export function portraitOf(mod, pins = {}) {
    const out = {};
    for (const k of Object.keys(PORTRAIT)) {
        const pin = pins.portrait?.[k];
        const auto = mod.portrait?.[k];
        if (pin) out[k] = { ...pin, basis: 'manual', sure: 'confirmed', pinned: true };
        else if (auto?.edited) out[k] = { ...auto, basis: 'manual', sure: 'confirmed', pinned: true };     // правка до закреплений
        else if (auto && !missing(auto.text || auto.how)) out[k] = auto;
    }
    return out;
}
const low = t => (t && /^[А-ЯЁ][а-яё]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
const textOf = (k, p, en) => (k === 'attach' ? [(ATTACH[p.style] || ATTACH.unknown)[en ? 'en' : 'label'], low(p.how)].filter(Boolean).join(': ') : p.text);

// #endregion

// #region Задание помощнику

function memoryLines(mod, pins) {
    const L = [];
    const portrait = portraitOf(mod, pins);
    for (const k of Object.keys(PORTRAIT)) {
        const p = portrait[k];
        if (!p) continue;
        if (p.pinned && k !== 'attach' && !p.text) { L.push(`${k}: left empty by the player — do not fill it`); continue; }
        const text = k === 'attach' ? `${p.style || 'unknown'} | ${p.how || ''}` : p.text;
        L.push(`${k}: ${text} | ${p.basis} | ${p.sure}${p.pinned ? ' | SET BY THE PLAYER — never change it' : ''}`);
    }
    // в том же порядке полей, что и в ответе, без подписей: подписи модели копируют внутрь значений
    for (const e of mod.emotions) L.push(`emotion: ${e.id} | ${e.name} | ${e.at || 'unknown'} | ${e.cause || 'unknown'} | ${e.phase} | ${e.basis} | ${e.change || 'unknown'}`);
    for (const t of mod.trust) L.push(`trust: ${t.topic} | ${t.text} | ${t.basis}`);
    if (mod.load) L.push(`load: ${mod.load.text} | ${mod.load.basis}`);
    for (const m of mod.motives) L.push(`motive: ${m.id} | ${m.want} | ${m.against || 'none'} | ${m.open || 'none'}`);
    for (const u of mod.unknown) L.push(`unknown: ${u}`);
    for (const c of mod.continuity) L.push(`continuity: ${c}`);
    return L.length ? L.join('\n') : 'empty';
}

export const RULES = `Psychology of {{char}}: grounded, individual, no scripts.
- Describe this particular man; do not squeeze him into a type. Portrait lines are habits and patterns, not signature gestures (glasses, blushing, height): gestures in notes get repeated in every reply. No diagnoses; never attribute trauma or disorders from indirect signs.
- Attachment only with enough evidence, as a tendency (tentative unless repeatedly seen); "unknown" is a fine answer. The same man may be open with {{user}}, closed with his mother and hard at work: contexts are normal.
- Keep apart, unless the story itself links them: a secret is not guilt; jealousy is not control; wanting an explanation is not distrust; humour is not proof of avoiding closeness; tiredness is not irritability. Facts the reader knows but {{char}} does not cannot drive his choices; his mistaken belief is recorded as his belief.
- Several feelings at once, even contradictory (loves her, is angry with her, wants to make peace, is not ready to talk). Each has an object, a cause that keeps it going and a phase: arising, active, easing, resolved — in any order: anger can flare again, hurt can outlast an apology, peace can come without forgetting. Phases move by what happens in the story (talk, act, new information, a repeat, a real resolution); time alone does not heal. An apology changes things by its content; it does not reset the conflict.
- Load: only confirmed circumstances (sleep, pain, illness, work, a child, chores, or good things that restore him). It changes what is easy for him, not one fixed reaction; he may hold himself together.
- Trust is how far HE trusts HER, in words and, if needed, by topic (her honesty, her promises, fidelity, decisions). His own secrets are not his trust: they go to hides or [OPEN]. No ladder: a small lie need not ruin it, a betrayal may change it at once; an apology does not guarantee repair. No reason to doubt her yet — leave trust out.
- A refusal of an act is not a refusal of the person (no hug because she is tired is not rejection).
- Motives: what he needs or wants (a lasting pull) and what pulls against it. A motive is not a plan. Only a decision made in the story is a plan, and it belongs to [OPEN]; link it here by t#.
- Continuity: 1-3 short constraints for the next reply, as context: what must not be reset or treated as done, what is not established. Never prescribe lines, gestures or actions, and do not restate the feelings already listed.
- Each field once, in its own place: keys like toward:, cause: are not part of the text; a feeling in emotion is not repeated in motive or continuity.
- A quiet, ordinary or happy scene is normal: do not invent drama, jealousy, plans or feelings to fill lines.
- Never write {{user}}'s thoughts, feelings or decisions; use only what {{char}} could see, hear or know.`;

export function ask({ first, mod: m, pins = {} }) {
    const mod = normalize(m);
    const portrait = portraitOf(mod, pins);
    // портрета ещё нет (первое чтение или чат начат до модуля) — составить целиком
    const fresh = first || !Object.values(portrait).some(Boolean);
    const portraitTask = fresh
        ? `Portrait (every line: content | card / seen / inference | confirmed / tentative):
attach: <secure / anxious / avoidant / fearful / unknown> | <how closeness, trust and distance work for him, with whom and when> | <basis> | <sure>
conflict: <what usually hurts him in a clash and what he tries to achieve, how he reacts to blame, refusal, crossed lines> | <basis> | <sure>
defenses: <how he protects himself, only if card or scenes show it> | <basis> | <sure>
needs: <what matters to him: safety, freedom, respect, family, closeness, work…> | <basis> | <sure>
triggers: <sensitive topics and why> | <basis> | <sure>
soothe: <what really restores him> | <basis> | <sure>
contexts: <where he is different: with her, with family, at work; none if not seen> | <basis> | <sure>
Omit unsupported fields.`
        : `Portrait — only a line the new lines really clarified; usually none. Never change a line set by the player; if the scene contradicts it, write
doubt: <portrait key> | <what in the scene goes against it>`;
    return `${RULES}
${PSY_RULE}

His psychology so far:
${memoryLines(mod, pins)}

${portraitTask}

State — only what changed; write "same" if nothing did:
emotion: <new or e#> | <feeling> | <toward whom or what> | <the cause that keeps it going> | <arising / active / easing / resolved> | <shown / inferred> | <what could change it: conditions, not orders to {{user}}; or unknown>
trust: <short topic in the requested language> | <how it stands, in words; none removes it> | <shown / inferred>
load: <what weighs on him or restores him now; none if nothing> | <seen / card>
motive: <new or m#> | <what he needs or wants> | <what pulls against it, or none> | <t# of a decided open item it serves, or none>   ("motive: m# | none" removes it)
unknown: <what is not established or what he does not know that matters now> (0-3 lines; the lines replace the list; "unknown: none" clears it)
continuity: <a constraint for the next reply, as context, not an action> (1-3 lines when something changed; they replace the list)
effect: <one plain sentence for the player: what has changed in him that will matter in the next scenes, and why; no predicted words or acts; none if nothing meaningful changed> | <the reason in a few words>`;
}

// #endregion

// #region Применение ответа

export function apply({ state, mod: m, lines, first, pins = {}, lang = 'ru' }) {
    const en = lang === 'en';
    const titles = en ? PORTRAIT_EN : PORTRAIT;
    const mod = normalize(m);
    Object.assign(m, mod);
    for (const k of ['behave', 'helps', 'weighs']) delete m[k];
    const notes = [];
    const turn = state.turn;
    const pinned = portraitOf(m, pins);
    let unknown = null;
    let continuity = null;
    for (const line of lines) {
        const [k, v] = kv(line);
        if (!k || keep(v)) continue;
        const p = pieces(v);
        if (k in PORTRAIT) {
            if (pinned[k]?.pinned) continue;              // закреплено вручную — не трогаем
            if (missing(k === 'attach' ? p[1] : p[0]) || (k === 'attach' && p[0] === 'unknown' && !p[1])) continue;
            const was = m.portrait[k];
            const basis = word(k === 'attach' ? p[2] : p[1], BASIS) || was?.basis || 'inference';
            const sure = word(k === 'attach' ? p[3] : p[2], SURE) || (basis === 'inference' ? 'tentative' : 'confirmed');
            if (k === 'attach') {
                const style = word(p[0], ATTACH) || 'unknown';
                m.portrait.attach = { style, how: short(p[1] || was?.how || '', 260), basis, sure };
                if (!first && was && was.style !== style) notes.push({ type: 'psy', sign: 0, text: `${titles.attach}: ${ATTACH[style][en ? 'en' : 'label']}` });
            } else if (cleared(p[0]) || /^unknown$/i.test(p[0])) {
                if (!was) continue;
                delete m.portrait[k];
            } else {
                if (was && similar(was.text, p[0])) { was.basis = basis; was.sure = sure; continue; }
                m.portrait[k] = { text: short(p[0], 260), basis, sure };
                if (!first) notes.push({ type: 'psy', sign: 0, text: `${titles[k]}: ${short(p[0], 120)}` });
            }
            continue;
        }
        if (k === 'doubt') {
            const key = word(p[0], PORTRAIT) || Object.keys(PORTRAIT).find(x => p[0]?.toLowerCase().includes(x));
            if (key && p[1]) { m.doubts[key] = { text: short(p[1], 200), turn }; notes.push({ type: 'psy-doubt', sign: 0, text: `${en ? 'Scene contradicts pinned note' : 'Сцена расходится с ручной правкой'} «${titles[key]}»: ${short(p[1], 140)}` }); }
            continue;
        }
        if (k === 'emotion') {
            const id = idIn(p[0], 'e');
            const rest = id || /^new$/i.test(p[0]) ? p.slice(1) : p;
            // фаза и основание узнаются по слову где угодно; остальное по порядку: чувство, к кому, причина, что изменило бы.
            // Модели путают порядок и пропускают поля — слово «active» не должно оказаться причиной
            const phase = rest.map(phaseOf).find(Boolean) || null;
            const basisWord = rest.find(basisOf) || '';
            const plain = rest.filter(x => !phaseOf(x) && !basisOf(x));
            const [name, at, cause, change] = [plain[0], plain[1], plain[2], plain.slice(3).join(' | ')].map(optionalText);
            let item = id ? m.emotions.find(e => e.id === id) : m.emotions.find(e => similar(`${e.name} ${e.at}`, `${name} ${at}`));
            if (phase === 'resolved') {
                if (item) {
                    m.emotions = m.emotions.filter(e => e !== item);
                    m.past = [...m.past, { ...item, phase: 'resolved', how: short(cause || '', 160), endTurn: turn }].slice(-MAX.past);
                    notes.push({ type: 'psy', sign: POSITIVE.test(item.name) ? -1 : 1, text: `${en ? 'Resolved' : 'Разрешилось'}: ${item.name}${item.at ? ` (${item.at})` : ''}` });
                }
                continue;
            }
            const basis = word(basisWord, SHOWN) || 'inferred';
            if (!item) {
                if (!name || cleared(name)) continue;
                item = { id: `e${++m.seq}`, name: short(name, 60), at: short(at || '', 120), cause: short(cause || '', 200), phase: phase || 'arising', basis, change: short(change || '', 200), since: turn, touched: turn };
                m.emotions.push(item);
                if (!first) notes.push({ type: 'psy', sign: POSITIVE.test(name) ? 1 : -1, text: `${cap(item.name)}${item.at ? ` — ${item.at}` : ''}${item.cause ? `: ${item.cause}` : ''}` });
            } else {
                const before = item.phase;
                if (phase && phase !== item.phase) item.phase = phase;
                if (name && !cleared(name)) item.name = short(name, 60);
                if (at) item.at = short(at, 120);
                if (cause) item.cause = short(cause, 200);       // причина не теряется: пусто — остаётся прежняя
                if (basisWord) item.basis = basis;
                if (change) item.change = short(change, 200);
                if (before !== item.phase) notes.push({ type: 'psy', sign: item.phase === 'easing' ? 1 : item.phase === 'arising' ? -1 : 0, text: `${cap(item.name)}: ${PHASE[item.phase][en ? 'en' : 'label']}${item.at ? ` (${item.at})` : ''}` });
            }
            item.touched = turn;
            continue;
        }
        if (k === 'trust') {
            const topic = short(topicOf(p[0]), 40);
            const i = m.trust.findIndex(t => similar(topicKey(t.topic), topicKey(topic)));
            if (!p[1] || cleared(p[1])) { if (i >= 0) { m.trust.splice(i, 1); notes.push({ type: 'psy', sign: 0, text: en ? `Trust (${topic}) is no longer an issue` : `Доверие (${topic}): больше не вопрос` }); } continue; }
            const item = { topic, text: short(p[1], 200), basis: word(p[2], SHOWN) || 'inferred' };
            if (i >= 0 && similar(m.trust[i].text, item.text)) continue;
            if (i >= 0) m.trust[i] = item; else m.trust.push(item);
            if (!first) notes.push({ type: 'psy-trust', sign: 0, text: `${en ? 'Trust' : 'Доверие'} (${topic}): ${item.text}` });
            continue;
        }
        if (k === 'load') {
            if (cleared(p[0])) { if (m.load) notes.push({ type: 'psy', sign: 1, text: en ? 'Pressure eased' : 'Нагрузка спала' }); m.load = null; continue; }
            if (m.load && similar(m.load.text, p[0])) continue;
            m.load = { text: short(p[0], 200), basis: /card/i.test(p[1] || '') ? 'card' : 'seen' };
            if (!first) notes.push({ type: 'psy', sign: 0, text: `${en ? 'Pressure' : 'Нагрузка'}: ${m.load.text}` });
            continue;
        }
        if (k === 'motive') {
            const id = idIn(p[0], 'm');
            const rest = id || /^new$/i.test(p[0]) ? p.slice(1) : p;
            const [want, against, open] = rest;
            const i = id ? m.motives.findIndex(x => x.id === id) : m.motives.findIndex(x => similar(x.want, want));
            if (!want || cleared(want)) { if (i >= 0) { notes.push({ type: 'psy', sign: 0, text: `${en ? 'No longer wants' : 'Больше не тянет'}: ${m.motives[i].want}` }); m.motives.splice(i, 1); } continue; }
            const link = String(open || '').match(/t\s*\d+/i)?.[0]?.replace(/\s/g, '') || '';
            const item = { want: short(want, 160), against: against && !cleared(against) ? short(against, 160) : '', open: link };
            if (i >= 0) {
                const was = m.motives[i];
                if (!similar(was.against || '', item.against) && item.against) notes.push({ type: 'psy', sign: 0, text: `${en ? 'Conflict' : 'Противоречие'}: ${item.want} — ${en ? 'obstacle:' : 'мешает'} ${item.against}` });
                m.motives[i] = { ...was, ...item };
            } else {
                m.motives.push({ id: `m${++m.mseq}`, ...item });
                if (!first) notes.push({ type: 'psy', sign: 0, text: `${en ? 'Wants' : 'Хочет'}: ${item.want}${item.against ? ` — ${en ? 'obstacle:' : 'мешает'} ${item.against}` : ''}` });
            }
            continue;
        }
        if (k === 'unknown') { unknown ??= []; if (!cleared(v)) unknown.push(short(v, 200)); continue; }
        if (k === 'continuity') { continuity ??= []; if (!cleared(v)) continuity.push(short(v, 220)); continue; }
        if (k === 'effect') {
            if (p[0] && !cleared(p[0])) m.effect = { text: short(p[0], 260), why: short(p[1] || '', 160), turn };
        }
    }
    if (unknown) m.unknown = unknown.slice(0, MAX.unknown);
    if (continuity) {
        const was = m.continuity.join(' ');
        m.continuity = continuity.slice(0, MAX.continuity);
        if (!first && m.continuity.join(' ') !== was && m.continuity.length) notes.push({ type: 'psy-cont', sign: 0, text: `${en ? 'Keep in mind' : 'Рамки для следующих ответов'}: ${m.continuity.join('; ')}` });
    }
    // лишнее — в прошлое, а не в никуда: чувства, которых давно не касались
    if (m.emotions.length > MAX.emotions) {
        const old = [...m.emotions].sort((a, b) => (a.touched || 0) - (b.touched || 0)).slice(0, m.emotions.length - MAX.emotions);
        m.emotions = m.emotions.filter(e => !old.includes(e));
        m.past = [...m.past, ...old.map(e => ({ ...e, endTurn: turn, how: 'давно не проявлялось' }))].slice(-MAX.past);
    }
    m.trust = m.trust.slice(-MAX.trust);
    m.motives = m.motives.slice(-MAX.motives);
    // для уведомления: что изменилось в нём — первым
    if (m.effect?.turn === turn && !first) notes.unshift({ type: 'effect', sign: 0, text: m.effect.text, why: m.effect.why });
    return notes;
}

// #endregion

// #region Заметка основной модели

/** Ситуационные напоминания (бывший «Реализм»), без универсальных законов */
const word2 = list => new RegExp(`(^|[^а-яёa-z])(${list})([^а-яёa-z]|$)`, 'i');
const TOGETHER = word2('женаты?|жена|муж|мужем|супруги?|замужем|живут вместе|съехались|married|wife|husband|live together|living together');
const APART = word2('расстались|разошлись|бывшие|бывший|бывшая|в разводе|разведены|broke up|broken up|separated|exes?');
export function reminders(state) {
    const out = [];
    if (!state?.ready) return out;
    if ((state.open || []).some(x => !x.end && (x.kind === 'grudge' || x.kind === 'conflict'))) out.push('Something between them is still unsettled: do not play it as resolved unless the story resolves it.');
    if (recentClosed(state, 6).some(x => x.end === 'broken')) out.push('A promise was broken recently; it is not forgotten by itself.');
    const status = state.rel?.status || '';
    if (APART.test(status)) out.push('They have broken up: the old closeness does not come back by itself.');
    else if (TOGETHER.test(status)) out.push('They share a life: chores, work, tiredness and ordinary days are part of it.');
    return out;
}

export function inject({ state, mod: m, pins = {} }) {
    const mod = normalize(m);
    if (!state?.ready) return '';
    const portrait = portraitOf(mod, pins);
    const out = ['[Psychological continuity for {{char}} — apply as context, not as scripted actions]'];
    // устойчивое: только то, что держит сцену — как он защищается и что его задевает, плюс привязанность, если ясна
    const pattern = [];
    const a = portrait.attach;
    if (a?.how && a.style !== 'unknown') pattern.push(`${end(a.how)}${a.sure === 'tentative' ? ' (tentative)' : ''}`);
    for (const k of ['defenses', 'triggers']) if (portrait[k]?.text) pattern.push(`${end(portrait[k].text)}${portrait[k].sure === 'tentative' ? ' (tentative)' : ''}`);
    if (pattern.length) out.push(`Pattern: ${pattern.slice(0, 2).join('; ')}. A tendency, not his only possible reaction.`);
    const order = { arising: 0, active: 1, easing: 2 };
    const now = [...mod.emotions].sort((x, y) => (order[x.phase] ?? 3) - (order[y.phase] ?? 3) || (y.touched || 0) - (x.touched || 0)).slice(0, 3);
    if (now.length) {
        // «на неё», «из-за ревизии» — уже с предлогом; «Вера» — без него
        const toward = at => (/^(на|к|ко|за|из-за|о|об|от|с|со|перед|по|для|в|во|у|при)\s/i.test(at) ? ` ${end(at)}` : ` toward ${end(at)}`);
        out.push(`Current: ${now.map(e => `${e.name}${e.at ? toward(e.at) : ''}${e.cause ? ` — ${end(e.cause)}` : ''} (${PHASE[e.phase].en}${e.basis === 'inferred' ? ', inferred' : ''})`).join('; ')}.${now.length > 1 ? ' These coexist.' : ''}`);
    }
    if (mod.load) out.push(`Load: ${end(mod.load.text)}. It changes what is easy for him, not one fixed reaction.`);
    if (mod.trust.length) out.push(`Trust: ${mod.trust.map(t => `${t.topic} — ${end(t.text)}`).join('; ')}.`);
    if (mod.motives.length) out.push(`Pulls: ${mod.motives.slice(0, 2).map(x => `wants ${end(x.want)}${x.against ? `, but ${end(x.against)}` : ''}${x.open ? ` (${x.open})` : ''}`).join('; ')}.`);
    if (mod.unknown.length) out.push(`Not established / he does not know: ${mod.unknown.map(end).join('; ')}.`);
    if (mod.continuity.length) out.push(`Continuity: ${mod.continuity.map(end).join('; ')}.`);
    out.push(...reminders(state));
    if (out.length === 1) return '';
    out.push('Choose his actual words and actions from the scene, his personality and what is new.');
    return out.join('\n');
}

// #endregion

// #region Окно: панель с правкой портрета

export function panel({ state, mod: m, pins = {}, lang = 'ru' }) {
    const en = lang === 'en';
    const t = (ru, english) => en ? english : ru;
    const titles = en ? PORTRAIT_EN : PORTRAIT;
    const mod = normalize(m);
    if (!state?.ready) return { title: t('Психология', 'Psychology'), icon: 'fa-brain', html: `<div class="am-mod-p am-mod-empty">${t('Появится после первого чтения', 'Available after the first reading')}</div>` };
    const portrait = portraitOf(mod, pins);
    const row = (label, html) => (html ? `<div class="am-row"><span>${label}</span><div>${html}</div></div>` : '');
    const chip = (text, cls = '') => `<span class="am-psy-chip ${cls}">${esc(text)}</span>`;
    const label = t => `<div class="am-now-label am-now-label-2">${t}</div>`;

    const effect = mod.effect && mod.effect.turn === state.turn ? `<div class="am-mod-p am-psy-effect">${icon('fa-wand-magic-sparkles')}${esc(cap(mod.effect.text))}${mod.effect.why ? `<small> ${t('Почему', 'Why')}: ${esc(mod.effect.why)}</small>` : ''}</div>` : '';
    const cont = mod.continuity.length
        ? `<ul class="am-mod-list am-psy-cont">${mod.continuity.map(c => `<li>${esc(cap(c))}</li>`).join('')}</ul>`
        : `<div class="am-mod-p am-mod-empty">${t('Ничего особенного: обычная сцена', 'An ordinary scene')}</div>`;

    const emotions = mod.emotions.map(e => `<div class="am-psy-emo">
        <div><b>${esc(cap(e.name))}</b>${e.at ? ` — ${esc(e.at)}` : ''}${chip(PHASE[e.phase][en ? 'en' : 'label'], `am-ph-${e.phase}`)}${e.basis === 'inferred' ? chip(t('выведено', 'inferred'), 'am-psy-guess') : ''}</div>
        ${e.cause ? `<small>${t('Почему держится', 'What sustains it')}: ${esc(e.cause)}</small>` : ''}
        ${e.change ? `<small>${t('Что изменило бы', 'What could change it')}: ${esc(e.change)}</small>` : ''}
    </div>`).join('');

    const trust = mod.trust.map(item => row(`${t('Доверие', 'Trust')} · ${esc(item.topic)}`, `${esc(cap(item.text))}${item.basis === 'inferred' ? chip(t('выведено', 'inferred'), 'am-psy-guess') : ''}`)).join('');
    const motives = mod.motives.map(x => `<div class="am-psy-motive"><b>${esc(cap(x.want))}</b>${x.against ? `<small>${t('Мешает', 'Obstacle')}: ${esc(x.against)}</small>` : ''}${x.open ? chip(x.open, 'am-psy-link') : ''}</div>`).join('');
    const unknown = mod.unknown.length ? `<ul class="am-mod-list am-psy-unknown">${mod.unknown.map(u => `<li>${esc(cap(u))}</li>`).join('')}</ul>` : '';

    const portraitRows = Object.entries(titles).map(([k, name]) => {
        const p = portrait[k];
        if (!p || (k !== 'attach' && !p.text)) return '';
        const doubt = mod.doubts?.[k] && p.pinned ? `<small class="am-psy-doubt">${icon('fa-circle-exclamation')}${t('Сцена расходится', 'Scene contradicts this')}: ${esc(mod.doubts[k].text)}</small>` : '';
        const tools = p.pinned ? `<span class="am-psy-tools">
            <button type="button" class="am-link" data-rl-act="psychology:unpin" data-key="${k}" title="${t('Оставить текст, но разрешить помощнику уточнять', 'Keep the text and allow updates')}">${icon('fa-thumbtack-slash')}${t('Снять закрепление', 'Unpin')}</button>
            <button type="button" class="am-link" data-rl-act="psychology:auto" data-key="${k}" title="${t('Убрать ручной текст и вернуть вывод помощника', 'Restore the helper’s assessment')}">${icon('fa-rotate-left')}${t('Вернуть автоанализ', 'Restore analysis')}</button></span>` : '';
        return row(name, `${p.pinned ? icon('fa-thumbtack') : ''}${esc(cap(textOf(k, p, en)))}${chip((en ? BASIS_EN : BASIS)[p.basis] || '')}${p.sure === 'tentative' ? chip(t('предположительно', 'tentative'), 'am-psy-guess') : ''}${doubt}${tools}`);
    }).join('');

    const field = (k, name, value, tall = false) => `<label class="am-psy-field"><span>${name}</span><textarea name="${k}" rows="${tall ? 3 : 2}">${esc(value || '')}</textarea></label>`;
    const a = portrait.attach || {};
    const edit = `<details class="am-psy-edit"><summary>${icon('fa-pen')}${t('Поправить портрет', 'Edit portrait')}</summary>
        <label class="am-psy-field"><span>${t('Привязанность', 'Attachment')}</span><select name="style" class="am-select">${Object.entries(ATTACH).map(([id, x]) => `<option value="${id}"${(a.style || 'unknown') === id ? ' selected' : ''}>${t(x.label, x.en)}</option>`).join('')}</select></label>
        ${field('how', t('Как проявляется у него', 'How this shows up'), a.how, true)}
        ${Object.entries(titles).filter(([k]) => k !== 'attach').map(([k, name]) => field(k, name, portrait[k]?.text)).join('')}
        <div class="am-psy-note">${t('Изменённые пункты закрепляются в этом чате: помощник их не перезаписывает, свайпы и перегенерации их не трогают. Тип — склонность, а не сценарий.', 'Edits stay pinned in this chat across swipes, regenerations and helper updates. The style describes a tendency.')}</div>
        <div class="am-psy-actions">
            <button type="button" class="am-secondary" data-rl-act="psychology:save">${icon('fa-check')}${t('Сохранить', 'Save')}</button>
            <button type="button" class="am-secondary am-quiet" data-rl-act="psychology:reset">${icon('fa-rotate-left')}${t('Вернуть всё помощнику', 'Reset all edits')}</button>
        </div>
    </details>`;

    return {
        title: t('Психология', 'Psychology'),
        icon: 'fa-brain',
        html: `<div class="am-now-label">${t('Влияние на ролевую', 'Impact on the story')}</div>${effect}${cont}
            ${emotions ? `${label(t('Что с ним сейчас', 'How he feels now'))}${emotions}` : ''}
            ${mod.load ? row(t('Нагрузка', 'Pressure'), esc(cap(mod.load.text))) : ''}${trust}
            ${motives ? `${label(t('Чего хочет и что мешает', 'Wishes and obstacles'))}${motives}` : ''}
            ${unknown ? `${label(t('Не установлено', 'Not established'))}${unknown}` : ''}
            ${portraitRows ? `${label(t('Портрет', 'Portrait'))}${portraitRows}` : ''}
            ${edit}`,
    };
}

/** Кнопки панели. pins — закреплённое в метаданных чата; mod — память этого ответа */
export function action({ name, el, mod, pins = {} }) {
    pins.portrait ??= {};
    const key = el?.dataset?.key;
    if (name === 'unpin' && key) {
        // текст остаётся, но уже как вывод, который помощник может уточнить
        const p = pins.portrait[key] || (mod.portrait?.[key]?.edited ? mod.portrait[key] : null);
        if (p) mod.portrait[key] = { ...(key === 'attach' ? { style: p.style, how: p.how } : { text: p.text }), basis: 'manual', sure: 'tentative' };
        delete pins.portrait[key];
        if (mod.doubts) delete mod.doubts[key];
        return true;
    }
    if (name === 'auto' && key) {
        delete pins.portrait[key];
        if (mod.portrait?.[key]?.edited) delete mod.portrait[key].edited;
        if (mod.doubts) delete mod.doubts[key];
        return true;
    }
    if (name === 'reset') {
        pins.portrait = {};
        for (const p of Object.values(mod.portrait || {})) if (p) delete p.edited;
        mod.doubts = {};
        return true;
    }
    const box = el?.closest?.('.am-psy-edit');
    if (name !== 'save' || !box) return false;
    const val = n => box.querySelector(`[name="${n}"]`)?.value?.trim() ?? '';
    const now = portraitOf(normalize(mod), pins);
    const at = new Date().toISOString();
    const style = word(val('style'), ATTACH) || 'unknown';
    if (style !== (now.attach?.style || 'unknown') || val('how') !== (now.attach?.how || '')) pins.portrait.attach = { style, how: short(val('how'), 260), at };
    for (const k of Object.keys(PORTRAIT)) {
        if (k === 'attach') continue;
        const v = val(k);
        if (v !== (now[k]?.text || '')) pins.portrait[k] = { text: short(v, 260), at };
    }
    return true;
}

// #endregion

export default {
    id: 'psychology',
    title: 'Психология',
    icon: 'fa-brain',
    about: 'Его психология: портрет, чувства с причинами, нагрузка, доверие, мотивы и противоречия — основная модель получает их как контекст, а слова и поступки выбирает сама',
    defaultOn: true,
    section: 'PSY',
    init,
    ask,
    apply,
    inject,
    panel,
    action,
};
