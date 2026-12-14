/*
 * Тексты для моделей:
 *   buildInject — скрытая заметка для основной модели: кто они друг другу, что он чувствует и хочет,
 *                 что показала она, живое незавершённое, слабые места, правило инициативы;
 *   buildHelperMessages — задание помощнику: прежняя память + новые сообщения → только то, что изменилось.
 * Обёртка по-английски, новые заметки — на выбранном языке. Чистые функции: имена и источники приходят снаружи.
 */
import { BOUNDARY, TRAIT_RULE } from '../modules/personality/prompts.js';
import { BASIS, KINDS, SHIFTS, TRAITS, covers, liveOpen, recentClosed, soreSpots } from './engine.js';
import { promptLanguage } from './language.js';
import { journalBuffer } from './log.js';

/** Что последним ушло основной модели — для подробного журнала */
export const rememberPrompts = (state, rule) => { journalBuffer().prompts = { state, rule }; };
export const lastPrompts = () => ({ ...journalBuffer().prompts });

/** {{char}} и {{user}} в текстах модулей → имена */
export const names = (t, char, user) => String(t).replace(/\{\{char\}\}/gi, char).replace(/\{\{user\}\}/gi, user);

const end = t => String(t || '').trim().replace(/[\s.;,]+$/, '');
/** Заметка короткая: длинное поле режем по слову */
const clip = (t, n) => { const x = end(t); if (x.length <= n) return x; const cut = x.slice(0, n); return `${cut.slice(0, cut.lastIndexOf(' ') > n * 0.6 ? cut.lastIndexOf(' ') : n).replace(/[\s,;:—-]+$/, '')}…`; };

// #region Основная модель

const head = (char, user) => `[${char} & ${user} — private notes for the writer; never quote or mention them]`;

/** Последняя строка заметки: он действует сам, но ничего не обязан */
export const initiative = (char, user) => `${char} acts from his own character and feelings. He may take initiative — make plans, invite, surprise, raise a hard topic — or not, as the moment allows; ordinary scenes are fine and not every scene is romantic. Open items are his own thoughts and business, not orders: he may act on them, delay, change his mind or drop them. Consequences stay until something real changes them. He owes ${user} nothing and does not wait for her to lead. He never writes ${user}'s thoughts or feelings. Vary how he shows things from reply to reply: habits are tendencies, not a refrain — do not reuse the same gestures, looks and descriptions every time.`;

/** Память отстаёт от чата — честно сказать об этом, а не выдавать старое за свежее */
export function staleLine({ behind = 0, busy = false } = {}) {
    if (!behind && !busy) return '';
    const what = behind ? `the last ${behind === 1 ? 'reply is' : `${behind} replies are`} not analysed yet${busy ? ' (analysis in progress)' : ''}` : 'the latest reply is still being analysed';
    return `Memory status: ${what}. Where these notes and the story differ, the story wins.`;
}

export function buildInject(state, char, user, modLines = [], stale = {}) {
    const mods = modLines.filter(Boolean);
    if (!state?.ready) return mods.length ? [head(char, user), ...mods].join('\n') : '';
    const { rel, him, her } = state;
    const out = [head(char, user)];
    const late = staleLine(stale);
    if (late) out.push(late);
    if (rel.status || rel.dynamic) out.push(`Where things stand: ${[end(rel.status), clip(rel.dynamic, 160)].filter(Boolean).join(' — ')}.`);
    // сцену основная модель видит сама: здесь только суть, коротко
    if (rel.summary) out.push(`Going on: ${clip(rel.summary, 180)}.`);
    const he = [];
    if (him.feels) he.push(`${clip(him.feels, 200)}.`);
    else if (him.feeling) he.push(`${end(him.feeling)}${him.cause ? ` (${end(him.cause)})` : ''}.`);
    if (him.wants) he.push(`Wants: ${clip(him.wants, 160)}.`);
    if (him.hides) he.push(`Keeps to himself: ${clip(him.hides, 160)}.`);
    if (he.length) out.push(`${char} now: ${he.join(' ')}`);
    out.push(`${user}, as she has shown it: ${her.shown ? `${clip(her.shown, 220)}.` : 'unclear so far — do not assume.'}`);

    // тайна, которая уже сказана в «Keeps to himself», второй раз не идёт: повторы в заметке становятся повторами в ответах
    const open = liveOpen(state, 6).filter(x => !(x.kind === 'secret' && x.who === 'him' && him.hides && covers(him.hides, x.text))).slice(0, 4);
    const closed = recentClosed(state, 3).slice(-1);
    const secret = x => (!x.private ? '' : x.who === 'her' ? ` (${char} doesn't know)` : x.who === 'him' ? ` (${user} doesn't know)` : ' (kept secret)');
    // пункт: что это и что с ним сейчас — без пересказа всей истории
    const item = x => (x.how ? `${clip(x.text, 80)} — now: ${clip(x.how, 130)}` : clip(x.text, 160));
    if (open.length || closed.length) {
        out.push('Open (his own thoughts and business; he may act on them, delay, change his mind or drop them — none is an order):');
        for (const x of open) out.push(`- ${KINDS[x.kind]?.en || x.kind}${x.who === 'her' ? ' (hers)' : x.who === 'both' ? ' (shared)' : ''}: ${item(x)}${secret(x)}`);
        for (const x of closed) out.push(`- just settled, ${x.end === 'broken' ? 'broken promise' : `${KINDS[x.kind]?.en || x.kind} ${x.end === 'done' ? 'done' : 'dropped'}`}: ${clip(x.text, 80)}${x.how ? ` — ${clip(x.how, 110)}` : ''}`);
    }
    const sore = who => soreSpots(state, who, 2).map(x => clip(x.text, 90)).join('; ');
    const [his, hers] = [sore('him'), sore('her')];
    if (his || hers) out.push(`Sore spots: ${[his && `his — ${his}`, hers && `hers — ${hers}`].filter(Boolean).join('; ')}.`);
    const facts = (state.facts || []).slice(-2).map(f => clip(f.text, 120));
    if (facts.length) out.push(`Facts so far (they stay true): ${facts.join('; ')}.`);
    if (rel.outlook) out.push(`Where it may lead: ${clip(rel.outlook, 200)}.`);
    out.push(...mods);
    out.push(initiative(char, user));
    return out.join('\n');
}

// #endregion

// #region Помощник

/** Как писать заметки — одно правило для ядра и модулей, под любые модели */
const STYLE = language => `How to write every note (in ${language}):
- Plain everyday words, the way a perceptive friend would say it: short, concrete, easy to read. No metaphors, no poetic or bookish wording, no weather, fire or nature imagery.
- Name feelings and behaviour as they are. Unhealthy things are named plainly and kept apart: jealousy is not control, fear of losing her is not possessiveness, control is not care, coercion or violence is not passion. Do not romanticise them and do not lecture.
- A value never repeats its field's name or root (no "dynamic: dynamic…", no "closeness: close").
- Sentence case, no quotes, no emoji.`;

/** Правила достоверности: помощник наблюдает и помнит, а не сочиняет */
const HONESTY = (char, user) => `Rules:
1. Only what is written. Never invent events, promises, decisions or feelings.
2. ${user}'s feelings and plans: only what she showed in words, actions or described thoughts. If she has not shown it, it is unknown — no guessing.
3. Keep fact, interpretation and guess apart. Facts go to [FACTS]; a guessed trait gets basis guess.
4. What an act means depends on these two people and their characters: the same surprise visit may please one person and anger another.
5. An intention is not an event. "Thought about buying flowers" stays an intent until the story shows him buying and giving them.
6. Attraction is not love. Mixed feelings and indifference are normal. ${char} does not have to love ${user}, though he may come to want a relationship on his own.
7. Real relationships are not always healthy: jealousy, control, possessiveness, selfishness and cheating happen. Record them plainly when the story shows them.
8. A weakness is not a permanent label: after conflicts a person may learn to speak openly or shut down further — but not from one good talk.
9. Nothing changed — leave the line out (or write same). Something no longer holds (he hides nothing now, wants nothing from her now) — write none: that clears it. An ordinary day with no change is a valid answer.
10. Close an open item only with what the new lines show. Nothing expires on its own. Check the open items every time: once one is settled or no longer stands, close it with done or dropped instead of changed.
11. An open item is something still unsettled that can shape what happens next: an intent, plan, promise, grudge, secret, lie or a question that really matters to them. What already happened is a fact, not an open item; a passing moment ("will they talk now?") is neither.
12. A trait is a lasting pattern, not one reaction. ${user}'s traits come from the persona, or once the same behaviour repeats in the story.
13. Keep every value short: one line, at most two sentences for summary and feels.
14. Marriage, moving in or a breakup is not an ending: the story and the relationship go on.
15. A hidden identity is a secret: a nickname, an anonymous gift or donation, a fake name — anything ${user} does not connect to him. Record it in [OPEN] as secret (lie, if he denies it), even when the story treats it lightly.
16. Lines marked (out of character: …) are notes between the player and the writer, not events. They may only settle a background fact (her age, job or studies); they never show feelings, decisions or what a character knows.
17. Say each thing once: a feeling already in feels is not repeated in hides, an open item or a fact. Describe habits, not signature gestures (adjusting glasses, blushing ears, height): repeating those in notes makes the writer repeat them in every reply.`;

/** Прежняя память для помощника: с id, чтобы он мог сказать «t3 выполнен» */
function memory(state) {
    if (!state?.ready) return 'Empty: this is the first reading.';
    const { rel, him, her } = state;
    const L = [];
    L.push('[NOW]', `status: ${rel.status || '—'}`, `dynamic: ${rel.dynamic || '—'}`, `summary: ${rel.summary || '—'}`, `outlook: ${rel.outlook || '—'}`, `shift: ${rel.shift || 'steady'}`);
    L.push('[HIM]', `feels: ${him.feels || '—'}`, `wants: ${him.wants || '—'}`, `hides: ${him.hides || '—'}`, `feeling: ${him.feeling || '—'}${him.cause ? ` | ${him.cause}` : ''}`);
    L.push('[HER]', `shown: ${her.shown || 'unknown'}`);
    L.push('[OPEN]');
    const open = (state.open || []).filter(x => !x.end);
    if (!open.length) L.push('none');
    for (const x of open) L.push(`${x.id} | ${x.kind} | ${x.who} | ${x.text}${x.how ? ` — now: ${x.how}` : ''}${x.private ? ' | private' : ''} | open since reading ${x.since}`);
    const closed = recentClosed(state, 6);
    if (closed.length) L.push('recently closed (do not add again):', ...closed.map(x => `${x.id} | ${x.kind} | ${x.text} | ${x.end}${x.how ? `: ${x.how}` : ''}`));
    L.push('[TRAITS]');
    if (!state.traits?.length) L.push('none');
    for (const x of state.traits || []) L.push(`${x.id} | ${x.who} | ${x.kind} | ${x.text} | ${x.basis}`);
    L.push('[FACTS]');
    const facts = (state.facts || []).slice(-15);
    if (!facts.length) L.push('none');
    for (const f of facts) L.push(`- ${f.text}`);
    return L.join('\n');
}

const KIND_IDS = Object.keys(KINDS).join(', ');
const TRAIT_IDS = Object.keys(TRAITS).join(', ');
const BASIS_IDS = Object.keys(BASIS).join(', ');
const SHIFT_IDS = Object.keys(SHIFTS).join(' | ');

function format(first, char, user) {
    const now = first
        ? `[NOW]
status: <who they are to each other now, 2-5 words, no details: just met, friends, dating, married, exes…>
dynamic: <the emotional dynamic between them, one short line>
summary: <what is going on between them, 2-3 plain sentences>
outlook: <where things lean under the present circumstances and why, one sentence; analysis, not a prophecy>
[/NOW]`
        : `[NOW] — only the lines that changed
status: <who they are to each other, 2-5 words>
dynamic: <emotional dynamic, one short line>
summary: <what is going on between them now, 2-3 sentences>
outlook: <where things lean and why>
shift: <${SHIFT_IDS}: how the [NEW] lines moved them>
[/NOW]`;
    const open = first
        ? `[OPEN] — what is already unfinished at this point (0-5 lines)
add: <kind> | <him / her / both> | <what exactly> | <private, if the other one does not know>
[/OPEN]`
        : `[OPEN] — 0 or more lines; ids from memory
add: <kind> | <him / her / both> | <what exactly> | <private, if the other one does not know>
done: <t#> | <what exactly was done or how it was settled>
dropped: <t#> | <why it no longer stands>
broken: <t#> | <how the promise was broken>
changed: <t#> | <what changed while it is still open: softened, deepened, now wants a book instead of flowers…>
[/OPEN]`;
    const traits = first
        ? `[TRAITS] — ${TRAIT_RULE}
add: <him / her> | <kind> | <the trait, plainly> | <basis>
[/TRAITS]`
        : `[TRAITS] — only a lasting pattern [NEW] revealed or changed, usually nothing; ids from memory
add: <him / her> | <kind> | <the trait, plainly> | <basis>
changed: <w#> | <what it is now> | <basis>
removed: <w#> | <why it no longer holds>
[/TRAITS]`;
    return `${now}
[HIM]${first ? '' : ' — only the lines that changed'}
feels: <what ${char} feels toward ${user}, with contradictions if any>
wants: <what he wants from her and from this relationship>
hides: <what he keeps to himself; none if nothing anymore>
feeling: <his feeling toward her now, 2-6 words> | <its cause, under 12 words>
[/HIM]
[HER]
shown: <what ${user} has shown of her feelings and wishes, or unknown>
[/HER]
${open}
${traits}
[FACTS] — ${first ? 'the key events between them so far (0-5 lines)' : 'only an event [NEW] that will still matter later (usually 0, at most 2)'}: a first meeting, a confession, a kiss, a lie told or uncovered, a promise broken, a breakup, a wedding. Not ordinary actions of the scene.
fact: <one plain sentence>
[/FACTS]
Kinds of open items: ${KIND_IDS}. Kinds of traits: ${TRAIT_IDS}. Basis: ${BASIS_IDS}.`;
}

/**
 * @param {object} o
 * @param {object} o.state память ДО этого ответа
 * @param {boolean} o.first первое чтение
 * @param {boolean} o.full карточка, персона и лор целиком (первое чтение, раз в 10 чтений, после правки)
 * @param {{card,persona,lore,story}} o.sources
 * @param {number} o.span сколько ответов охватывает чтение
 * @param {{feeling,cause}[]} o.notes скрытые строки основной модели за эти ответы, по порядку
 * @param {{section,task}[]} o.tasks задания модулей
 * @param {'ru'|'en'} [o.lang] язык текста для игрока
 * @param {boolean} [o.langSlip] напомнить о языке после ошибки
 */
export function buildHelperMessages({ state, first, full = first, span = 1, sources, notes = [], tasks = [], time = '', char, user, lang = 'ru', langSlip = false }) {
    const language = promptLanguage(lang);
    const system = `You are the relationship keeper for a roleplay between ${char} (the character, he) and ${user} (the user's persona, she). You observe and remember; you never write the story. You reply only with the sections the task asks for: "key: value" lines, all free text in ${language} only, including module notes. Keep headers, keys, kinds, ids, fixed choices and control words (same, none, unknown) in English. The language of the story, card, previous notes or examples never changes this choice.`;

    const material = [
        full ? `<card name="${char}">\n${sources.card || '—'}\n</card>` : '',
        full ? `<persona name="${user}">\n${sources.persona || '—'}\n</persona>` : '',
        sources.lore ? `<lore>\n${sources.lore}\n</lore>` : '',
        full ? '' : `<card>Not repeated this time: what matters from the card and persona is already in memory under TRAITS.</card>`,
        `<story>\n${sources.story || '—'}\n</story>`,
        time ? `<time>${time}</time>` : '',
        `<memory>\n${memory(state)}\n</memory>`,
        notes.length ? `<writer_notes>\n${notes.map(n => `${char} feels: ${n.feeling}${n.cause ? ` — ${n.cause}` : ''}`).join('\n')}\n</writer_notes>` : '',
    ].filter(Boolean).join('\n\n');

    const scope = first
        ? `First reading: fill everything from scratch, judging by the card, the persona, the opening and the story so far, as it stands at the end of the story.${sources.report?.earliest > 3 ? ` Only the end of a long story is shown (from message ${sources.report.earliest}): earlier events are not visible. Do not invent their shared history; what is unclear stays unknown or general.` : ''}`
        : `Judge only the lines marked [NEW]: what happened and how each of them took it. Earlier lines and memory are background.${span > 1 ? ` [NEW] covers ${span} replies: report the total change.` : ''} Reply only with what changed, but always write every section header, even for a section with nothing new.${full ? ' The card and persona are shown in full again: add a trait only if memory does not have it yet.' : ''}`;

    const task = [
        scope,
        tasks.some(t => t.section === 'TYPES') ? 'The NEW-only and changed-only rules apply to factual updates. In TYPES add choices from the assigned turns and reassess both interpretations across earlier and current evidence. Only inside that private section, explicitly tentative explanations of motives or feelings are allowed. Never treat them as story facts.' : '',
        langSlip ? `Your previous notes used the wrong language. Write all free text in ${language} this time.` : '',
        state?.ready && (state.lang !== lang || langSlip) ? `Exception to the changed-lines rule: restate current status, dynamic, summary, outlook, feelings and shown behaviour in ${language}, even if unchanged. Keep existing facts and ids intact. Do not duplicate open items.` : '',
        HONESTY(char, user),
        tasks.some(t => t.section === 'TYPES') ? BOUNDARY : '',
        STYLE(language),
        'Reply with these sections and nothing else:',
        format(first, char, user),
        ...tasks.map(t => `[${t.section}]\n${names(t.task.trim(), char, user)}\n[/${t.section}]`),
        `Check every free-text value, including feelings, causes and trust topics: ${language} only. Keep the requested format.${tasks.some(t => t.section === 'TYPES') ? ' Only the verification excerpt retains its source language.' : ''}`,
    ].filter(Boolean).join('\n\n');

    return [
        { role: 'system', content: system },
        { role: 'user', content: `${material}\n\n<task>\n${task}\n</task>` },
    ];
}

// #endregion
