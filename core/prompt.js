/*
 * Тексты для моделей:
 *   buildInject — скрытый блок для основной модели: что сейчас между ними (только главное);
 *   buildHelperMessages — задание помощнику: ядро + секции включённых модулей, одним запросом.
 * Чистые функции: имена и источники приходят снаружи.
 */
import { AXES, MILESTONES, STAGE, STAGES, attrWordEn, closeWordEn, conditions, nextStage, weatherOf } from './engine.js';

/** {{char}} и {{user}} в текстах модулей → имена */
/** Что последним ушло основной модели — для подробного журнала */
const sent = { state: '', rule: '' };
export const rememberPrompts = (state, rule) => { sent.state = state; sent.rule = rule; };
export const lastPrompts = () => ({ ...sent });

export const names = (t, char, user) => String(t).replace(/\{\{char\}\}/gi, char).replace(/\{\{user\}\}/gi, user);

const STAGE_EN = {
    unknown: 'strangers', met: 'acquainted', pals: 'on friendly terms', friends: 'close friends', spark: 'a spark between them',
    courting: 'courting', together: 'together as a couple', betrothed: 'engaged', wed: 'married', apart: 'broken up',
};

// #region Основная модель

export function buildInject(state, char, user, modLines = []) {
    if (!state?.ready) {
        // отношения ещё не прочитаны — только правила модулей (например, реализм), если они есть
        const rules = modLines.filter(Boolean);
        return rules.length ? [`[${char} & ${user} — private notes for the writer; never quote or mention them]`, ...rules].join('\n') : '';
    }
    const w = weatherOf(state.tension);
    const out = [
        `[${char} & ${user} — private notes for the writer; never quote or mention them]`,
        `Where they stand: ${STAGE_EN[state.stage] || state.stage}. Closeness: ${closeWordEn(state.close)}. ${char}'s pull toward ${user}: ${attrWordEn(state.attr)}. Tension: ${w.en}.`,
    ];
    if (state.feeling) out.push(`${char} feels: ${state.feeling}${state.cause ? ` (${state.cause})` : ''}.`);
    if (state.between) out.push(`Going on between them now: ${state.between.replace(/[.\s]+$/, '')}.`);
    const recent = (state.events || []).slice(-2).map(e => e.text).filter(Boolean);
    if (recent.length) out.push(`Recently: ${recent.join('; ')}.`);
    out.push(...modLines.filter(Boolean));
    out.push(`${char} acts from his own nature: feelings shift slowly, he may be pleased or put off by what ${user} does, and he owes her nothing.`);
    return out.join('\n');
}

// #endregion

// #region Помощник

const STAGE_IDS = [...STAGES, STAGE.apart].map(s => `${s.id} (${STAGE_EN[s.id]})`).join(', ');
const MS_EN = {
    confession: 'one of them openly confesses romantic feelings',
    family: "meets the other's family",
    breakup: 'they end a romantic relationship; an ordinary quarrel is not a breakup',
    reconcile: 'they get back together after a breakup; making up after a quarrel is not this',
};
const MS_IDS = Object.keys(MILESTONES).map(id => (MS_EN[id] ? `${id} (${MS_EN[id]})` : id)).join(', ');

/** Как писать заметки по-русски — одно правило для ядра и всех модулей, под любые модели */
const STYLE = (char, user) => `How to write every Russian note (feeling, between, reasons, events, module sections):
- Plain everyday Russian, the way a perceptive friend would say it: short, concrete, easy and pleasant to read. No metaphors, no poetic or bookish wording, no weather, fire or nature imagery.
- feeling: what ${char} feels toward ${user} right now, as a human emotion (trust, tenderness, gratitude, worry, hurt, attraction, jealousy, longing). Never ownership or animal instinct: no possessiveness, "she is mine", predatory, territorial, primal or beast-like wording.
- between: what is actually happening between them now and could shape what comes next, e.g. "they made up after the quarrel, but he is still hurt" or "they agreed to meet tonight" (written in Russian). Not a feeling, not a summary of the whole story.
- The value never repeats the field's name or its root (no "closeness: close", no "between: between them…").
- Sentence case, no quotes, no emoji.`;

function record(state, char) {
    if (!state?.ready) return 'Empty: this is the first reading.';
    const next = nextStage(state);
    const passed = Object.keys(state.milestones || {}).filter(id => MILESTONES[id]).join(', ') || 'none';
    const lines = [
        `stage: ${state.stage}`,
        `close: ${state.close} (${closeWordEn(state.close)})`,
        `attr: ${state.attr} (${attrWordEn(state.attr)})`,
        `tension: ${state.tension} (${weatherOf(state.tension).en})`,
        `${char} felt: ${state.feeling || '—'}`,
        `between them: ${state.between || '—'}`,
        `milestones: ${passed}`,
    ];
    if (next) lines.push(`to become ${next.id} they still need: ${conditions(state, next.id).filter(c => !c.ok).map(c => (c.key ? `${c.key} ≥ ${c.min}` : `milestone ${c.ms}`)).join(', ') || 'nothing — only the story'}`);
    return lines.join('\n');
}

/**
 * @param {object} o
 * @param {object} o.state отношения ДО этого ответа
 * @param {boolean} o.first первое чтение
 * @param {{card,persona,lore,story}} o.sources
 * @param {number} o.span сколько ответов охватывает чтение
 * @param {{feeling,cause}[]} o.notes скрытые строки основной модели за эти ответы, по порядку
 * @param {{section,task}[]} o.tasks задания модулей
 */
export function buildHelperMessages({ state, first, span = 1, sources, notes = [], tasks = [], char, user }) {
    const system = `You are the relationship keeper for a roleplay between ${char} (the character) and ${user} (the user's persona). You read the story and reply only with the sections the task asks for: "key: value" lines, notes in Russian, keys and ids in English.`;

    const material = [
        `<card name="${char}">\n${sources.card || '—'}\n</card>`,
        `<persona name="${user}">\n${sources.persona || '—'}\n</persona>`,
        sources.lore ? `<lore>\n${sources.lore}\n</lore>` : '',
        `<story>\n${sources.story || '—'}\n</story>`,
        `<record>\n${record(state, char)}\n</record>`,
        notes.length ? `<writer_notes>\n${notes.map(n => `${char} feels: ${n.feeling}${n.cause ? ` — ${n.cause}` : ''}`).join('\n')}\n</writer_notes>` : '',
    ].filter(Boolean).join('\n\n');

    const rng = k => `${AXES[k].min}…${AXES[k].max}`;
    // что значит каждая ось: без этого помощник путал напряжение между ними с опасностью от других людей
    const axes = `Axes — only about ${char} and ${user}, never about other people or outside danger:
- close ${rng('close')}: how warm and trusting ${char} is toward ${user} (−100 enmity, 0 neutral or strangers, 100 family-close).
- attr ${rng('attr')}: ${char}'s romantic and physical pull toward ${user}.
- tension ${rng('tension')}: unresolved friction between the two of them (resentment, a quarrel, hurt). Danger, fear or conflict with anyone else is not tension between them.`;
    const coreTask = first
        ? `[CORE]
First reading: describe where they stand at the end of the story so far, judging by the card, persona and story. Values are absolute. If they have only just met, close and tension stay near 0 unless they have already clashed with each other.
stage: <stage id>
close: <number> | <reason, a few words>
attr: <number> | <reason>
tension: <number> | <reason>
feeling: <${char}'s feeling toward ${user}, 2-6 words> | <cause>
between: <what is going on between them right now, one plain sentence>
milestone: <ids already behind them, comma separated, or none>
event: <+ or -> | <the most telling thing between them so far> | <why it matters to ${char}>
[/CORE]`
        : `[CORE]
Judge only the lines marked [NEW]: what ${user} did and how ${char} took it. Earlier lines are background.${span > 1 ? `
[NEW] covers ${span} replies: give the total change across all of them.` : ''}
stage: <stage id; keep it unless the story plainly moved it>
close: <change: +2, -5, 0> | <reason, a few words>
attr: <change> | <reason>
tension: <change> | <reason>
feeling: <${char}'s feeling toward ${user}, 2-6 words> | <cause>
between: <what is going on between them right now, one plain sentence; keep the old one if nothing changed>
milestone: <ids that happened in [NEW], or none>
event: <+ or -> | <what happened, one short line> | <why it pleases or bothers HIM, from his character>
(0 to 3 event lines; skip small talk)
[/CORE]`;

    const howTo = first ? '' : `How to judge:
- ${char}'s card decides what he values, what irritates him and what he will not tolerate. ${user} is not loved by default: he may stay indifferent, cool off or get hurt.
- Changes are small: a nice ordinary exchange +1…+2, a real moment +3…+6; a slight, coldness or clash −3…−12 with tension rising.
- Nothing between them happened (other people, errands): 0.
- A milestone only if it literally happened in [NEW].`;

    const task = [
        axes,
        `Stages: ${STAGE_IDS}. The stage follows romance, not closeness alone: pals and friends are for people with no romance between them; once romantic interest is plain or confessed, use spark or a later stage.`,
        `Milestones: ${MS_IDS}.`,
        howTo,
        STYLE(char, user),
        'Reply with these sections and nothing else:',
        coreTask,
        ...tasks.map(t => `[${t.section}]\n${names(t.task.trim(), char, user)}\n[/${t.section}]`),
    ].filter(Boolean).join('\n\n');

    return [
        { role: 'system', content: system },
        { role: 'user', content: `${material}\n\n<task>\n${task}\n</task>` },
    ];
}

// #endregion
