/*
 * Память пары {{char}} и {{user}} (версия 3): без шкал, стадий и порогов.
 * Чистые функции над обычным JSON — ничего не импортирует, проверяется в Node (tests/engine.test.mjs).
 *
 * Что хранится (всё — текст помощника, по событиям):
 *   rel    — отношения сейчас: фактическое положение, динамика, что происходит, куда склоняются, направление;
 *   him    — что он чувствует к ней, чего хочет, что скрывает, короткое чувство для строки в чате;
 *   her    — только то, что она показала (пусто — «пока неясно»);
 *   open   — незавершённое: намерения, планы, обещания, обиды, тайны… с id t1, t2 и итогом;
 *   traits — личности и слабости обоих с id w1, w2 и основанием (карточка, видно в РП, предположение);
 *   facts  — что реально произошло; не исчезает и не переписывается;
 *   events — журнал изменений по чтениям (карточка «События»).
 * Движок ничего не считает: сливает ответ помощника со старой памятью по id, отсеивает повторы,
 * не даёт закрыть то, чего нет, и держит списки в разумных размерах.
 */

// #region Справочники

/** Виды незавершённого: подпись, по-английски для промптов и чем закрывается «done» */
export const KINDS = {
    intent: { label: 'намерение', en: 'intent', done: 'сделал' },
    plan: { label: 'план', en: 'plan', done: 'состоялось' },
    wish: { label: 'желание', en: 'wish', done: 'сбылось' },
    promise: { label: 'обещание', en: 'promise', done: 'сдержал' },
    grudge: { label: 'обида', en: 'grudge', done: 'прошла' },
    conflict: { label: 'конфликт', en: 'conflict', done: 'разрешился' },
    secret: { label: 'тайна', en: 'secret', done: 'раскрыта' },
    lie: { label: 'ложь', en: 'lie', done: 'раскрыта' },
    question: { label: 'вопрос', en: 'open question', done: 'прояснилось' },
};
/** Чем закончился пункт (open — ещё висит) */
export const ENDS = {
    done: { label: 'сделано', sign: 1 },
    dropped: { label: 'передумал', sign: 0 },
    broken: { label: 'нарушено', sign: -1 },
};
export const WHO = { him: 'его', her: 'её', both: 'общее' };

/** Виды черт личности */
export const TRAITS = {
    weakness: { label: 'слабость', en: 'weakness' },
    fear: { label: 'страх', en: 'fear' },
    need: { label: 'потребность', en: 'need' },
    boundary: { label: 'граница', en: 'boundary' },
    trigger: { label: 'раздражает', en: 'trigger' },
    value: { label: 'ценит', en: 'values' },
    trait: { label: 'черта', en: 'trait' },
};
/** Откуда известно */
export const BASIS = { card: 'из карточки', persona: 'из персоны', seen: 'видно в РП', guess: 'предположение' };

/** Направление последнего изменения */
export const SHIFTS = {
    closer: { label: 'сближаются', en: 'growing closer', sign: 1, arrow: '↗' },
    apart: { label: 'отдаляются', en: 'drifting apart', sign: -1, arrow: '↘' },
    steady: { label: 'без перемен', en: 'steady', sign: 0, arrow: '→' },
    mixed: { label: 'противоречиво', en: 'mixed', sign: 0, arrow: '↕' },
};

/** Поля «отношения сейчас» и чувств — как они называются в журнале */
const FIELDS = [
    ['rel', 'status', 'кто они друг другу'], ['rel', 'dynamic', 'динамика'], ['rel', 'summary', 'что происходит'], ['rel', 'outlook', 'куда движутся'],
    ['rel', 'shift', 'направление'], ['him', 'feels', 'что он чувствует'], ['him', 'wants', 'чего хочет'], ['him', 'hides', 'что скрывает'],
    ['him', 'feeling', 'его чувство'], ['her', 'shown', 'что показала она'],
];

const MAX = { open: 30, closed: 12, traits: 24, facts: 80, events: 60, archive: 300, text: 240, long: 600 };

// #endregion

// #region Состояние

export function createState() {
    return {
        v: 3,
        ready: false,        // первое чтение было
        turn: 0,             // номер чтения
        rel: { status: '', dynamic: '', summary: '', outlook: '', shift: 'steady' },
        him: { feels: '', wants: '', hides: '', feeling: '', cause: '' },
        her: { shown: '' },
        open: [],            // [{ id, kind, who, text, private, since, touched, end, how, endTurn }]
        traits: [],          // [{ id, who, kind, text, basis, since, touched }]
        facts: [],           // [{ turn, text }]
        events: [],          // [{ turn, sign, text }]
        archive: { open: [], traits: [], facts: [] },   // что не поместилось в рабочие списки: не теряется, в заметку не идёт
        seq: { t: 0, w: 0 },
        full: { turn: 0, hash: '' },   // когда помощник последний раз видел карточку и персону целиком
        last: null,          // что изменило последнее чтение
        mods: {},
    };
}

export const clone = s => JSON.parse(JSON.stringify(s));

// #endregion

// #region Разбор ответа помощника

const ODD_SPACES = /[  -   　]/g;

/** Ответ помощника по секциям: «[NAME]» открывает, «[/NAME]» (необязательно) закрывает → { NAME: [строки] } */
export function parseSections(text) {
    const out = {};
    let cur = null;
    for (const raw of String(text ?? '').replace(ODD_SPACES, ' ').split(/\r?\n/)) {
        const line = raw.trim().replace(/^[-*•]\s+/, '').replace(/^\*\*(.+?)\*\*/, '$1');
        if (!line || line.startsWith('```')) continue;
        const head = line.match(/^\[\s*(\/)?\s*([A-Za-z_]+)\s*\](.*)$/);
        if (head) {
            cur = head[1] ? null : head[2].toUpperCase();
            if (cur) out[cur] ??= [];
            // «[NOW] status: …» в одну строку — содержимое после заголовка тоже берём
            const rest = head[3].trim().replace(/^[—–-]\s*/, '');
            if (cur && /^[A-Za-z_]+\s*[:=]/.test(rest)) out[cur].push(rest);
            continue;
        }
        if (cur) out[cur].push(line);
    }
    return out;
}

/** «ключ: значение» → [ключ, значение] */
export function kv(line) {
    const m = String(line).match(/^([A-Za-z_]+)\s*[:=]\s*(.*)$/);
    return m ? [m[1].toLowerCase(), m[2].trim()] : [null, line];
}

const unquote = s => String(s || '').trim().replace(/^["«“]|["»”]$/g, '').trim();
/** «ничего не изменилось» — поле не трогаем (строку можно и не писать) */
const KEEP = /^(|-|—|–|same|unchanged|no change|n\/a|без изменений|прежнее|то же)$/i;
/** «больше нет» — поле очищается: ничего не скрывает, ничего не хочет от неё */
const CLEAR = /^(none|nothing|clear|cleared|nothing now|no longer|нет|ничего|больше нет|уже нет)$/i;
const bare = v => unquote(v).replace(/[.\s]+$/, '');
const said = v => !KEEP.test(bare(v));
export const cleared = v => CLEAR.test(bare(v));
const parts = v => String(v).split('|').map(x => x.trim());
const idOf = (v, letter) => { const m = String(v).match(new RegExp(`\\b${letter}\\s*(\\d+)\\b`, 'i')); return m ? `${letter}${m[1]}` : null; };
const oneOf = (v, dict, fallback) => { const k = String(v || '').toLowerCase().match(/[a-z]+/)?.[0]; return k && dict[k] ? k : fallback; };

/** Секции ядра → изменения: { now, him, her, open: [op], traits: [op], facts: [text] } */
export function parseMemory(sections) {
    const out = { now: {}, him: {}, her: {}, open: [], traits: [], facts: [] };
    for (const line of sections.NOW || []) {
        const [k, v] = kv(line);
        if (!k || !said(v)) continue;
        if (k === 'shift') out.now.shift = oneOf(v, SHIFTS, 'steady');
        else if (['dynamic', 'outlook'].includes(k)) out.now[k] = cleared(v) ? '' : unquote(v);
        else if (['status', 'summary'].includes(k) && !cleared(v)) out.now[k] = unquote(v);
    }
    for (const line of sections.HIM || []) {
        const [k, v] = kv(line);
        if (!k || !said(v)) continue;
        if (k === 'feeling') { if (cleared(v)) continue; const [f, c] = parts(v); out.him.feeling = unquote(f); out.him.cause = unquote(c || ''); }
        else if (['feels', 'wants', 'hides'].includes(k)) out.him[k] = cleared(v) ? '' : unquote(v);
    }
    for (const line of sections.HER || []) {
        const [k, v] = kv(line);
        if (k === 'shown' && said(v)) out.her.shown = cleared(v) || /^unknown|^unclear|^неясно|^пока неясно/i.test(unquote(v)) ? '' : unquote(v);
    }
    for (const line of sections.OPEN || []) {
        const [k, v] = kv(line);
        if (!k || !said(v) || cleared(v)) continue;
        const p = parts(v);
        if (k === 'add') {
            // add: kind | whose | text | private; номер в начале («add: t3 | intent | …») — лишний, отбрасываем
            if (/^t\s*\d+$/i.test(p[0])) p.shift();
            const kind = oneOf(p[0], KINDS, null);
            const who = oneOf(p[1], WHO, null);
            const text = unquote(kind ? (who ? p[2] : p[1]) : p[0]);
            const rest = p.slice(kind ? (who ? 3 : 2) : 1).join(' ');
            if (text) out.open.push({ op: 'add', kind: kind || 'intent', who: who || 'him', text, private: /private|secret|hidden|only|не знает|тайно/i.test(rest) });
        } else if (['done', 'dropped', 'broken', 'changed'].includes(k)) {
            const id = idOf(p[0], 't');
            if (id) out.open.push({ op: k, id, text: unquote(p.slice(1).join(' | ')) });
        }
    }
    for (const line of sections.TRAITS || []) {
        const [k, v] = kv(line);
        if (!k || !said(v) || cleared(v)) continue;
        const p = parts(v);
        if (k === 'add') {
            // add: whose | kind | text | basis
            if (/^w\s*\d+$/i.test(p[0])) p.shift();
            const who = oneOf(p[0], WHO, null);
            const kind = oneOf(who ? p[1] : p[0], TRAITS, null);
            const at = (who ? 1 : 0) + (kind ? 1 : 0);
            const text = unquote(p[at]);
            if (text) out.traits.push({ op: 'add', who: who === 'both' ? 'him' : who || 'him', kind: kind || 'trait', text, basis: oneOf(p[at + 1], BASIS, 'seen') });
        } else if (k === 'changed' || k === 'removed') {
            const id = idOf(p[0], 'w');
            const tail = p.slice(1);
            const basis = tail.length > 1 && BASIS[oneOf(tail[tail.length - 1], BASIS, '')] ? oneOf(tail.pop(), BASIS, '') : '';
            // «changed: w2 | seen» — только основание
            const only = tail.length === 1 && BASIS[oneOf(tail[0], BASIS, '')] && tail[0].trim().split(/\s+/).length === 1;
            if (id) out.traits.push({ op: k, id, text: only ? '' : unquote(tail.join(' | ')), basis: only ? oneOf(tail[0], BASIS, '') : basis });
        }
    }
    for (const line of sections.FACTS || []) {
        const [k, v] = kv(line);
        const text = unquote(k === 'fact' ? v : k ? '' : line);
        if (text && said(text) && !cleared(text)) out.facts.push(text);
    }
    return out;
}

// #endregion

// #region Повторы

/** Слова без окончаний: «выставку» и «выставка» — одно */
const stems = t => new Set(String(t || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\d\s]/gu, ' ').split(/\s+/).filter(w => w.length > 2).map(w => w.slice(0, w.length > 5 ? 5 : 4)));
/** Почти одно и то же по смыслу слов */
export function similar(a, b) {
    const A = stems(a), B = stems(b);
    if (!A.size || !B.size) return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
    let both = 0;
    for (const w of A) if (B.has(w)) both++;
    return both / Math.min(A.size, B.size) >= 0.8 && both / Math.max(A.size, B.size) >= 0.6;
}

/** Смысл a почти целиком уже есть в b (чтобы не повторять одно и то же в заметке) */
export function covers(b, a) {
    const A = stems(a), B = stems(b);
    if (!A.size || !B.size) return false;
    let both = 0;
    for (const w of A) if (B.has(w)) both++;
    return both / A.size >= 0.6;
}

// #endregion

// #region Ход

const short = (t, n = MAX.text) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

/**
 * Применить ответ помощника к памяти до ответа → новая память (prev не меняется).
 * first — первое чтение: всё заполняется с нуля, операции над id не имеют смысла и пропускаются.
 * tag — скрытая строка основной модели { feeling, cause }: короткое чувство берём у неё.
 * span — сколько ответов охватывает чтение (для журнала).
 * fullHash — помощник видел карточку и персону целиком (отпечаток их текста).
 */
export function applyTurn(prev, mem, { first = false, tag = null, span = 1, fullHash = '', lang = 'ru' } = {}) {
    const en = lang === 'en';
    const kindName = kind => cap(en ? KINDS[kind].en : KINDS[kind].label);
    const s = clone(prev);
    s.lang = lang;
    const turn = s.turn = (s.turn || 0) + 1;
    s.seq ??= { t: 0, w: 0 };
    const changes = [];      // [{ sign, text }] — карточка «События»
    const skipped = [];      // что отброшено и почему — для журнала
    const was = { status: s.rel.status, shift: s.rel.shift };
    const old = JSON.stringify({ rel: s.rel, him: s.him, her: s.her });

    // отношения сейчас и чувства: пусто — не трогаем
    for (const [k, v] of Object.entries(mem.now || {})) s.rel[k] = k === 'shift' ? v : short(v, k === 'summary' || k === 'outlook' ? MAX.long : MAX.text);
    if (!mem.now?.shift && !first) s.rel.shift = 'steady';
    for (const [k, v] of Object.entries(mem.him || {})) s.him[k] = short(v, k === 'feeling' ? 80 : k === 'cause' ? 140 : MAX.long);
    if ('shown' in (mem.her || {})) s.her.shown = short(mem.her.shown, MAX.long);
    if (tag?.feeling) { s.him.feeling = short(tag.feeling, 80); s.him.cause = short(tag.cause || '', 140); }
    // что из «отношений сейчас» и чувств обновилось — тоже уходит основной модели
    const updated = [];
    if (!first) {
        const prev = JSON.parse(old);
        for (const [part, key, label] of FIELDS) if ((prev[part][key] || '') !== (s[part][key] || '')) updated.push(en ? key : label);
    }
    if (!first && s.rel.status && was.status && s.rel.status !== was.status) changes.push({ type: 'status', sign: SHIFTS[s.rel.shift]?.sign || 0, text: `${en ? 'Now' : 'Теперь'}: ${s.rel.status}` });

    // незавершённое
    const byId = id => s.open.find(x => x.id === id);
    for (const op of mem.open || []) {
        if (op.op === 'add') {
            const twin = s.open.find(x => !x.end && similar(x.text, op.text));
            if (twin) { twin.touched = turn; skipped.push(`повтор ${twin.id}`); continue; }
            const item = { id: `t${++s.seq.t}`, kind: op.kind, who: op.who, text: short(op.text), private: !!op.private, since: turn, touched: turn, end: '', how: '', endTurn: null };
            s.open.push(item);
            if (!first) changes.push({ type: 'add', kind: op.kind, sign: op.kind === 'grudge' || op.kind === 'conflict' || op.kind === 'lie' ? -1 : 0, text: `${kindName(op.kind)}: ${item.text}` });
            continue;
        }
        if (first) { skipped.push(`${op.op} ${op.id} в первом чтении`); continue; }
        const item = byId(op.id);
        if (!item) { skipped.push(`${op.op} ${op.id}: нет такого`); continue; }
        if (item.end) { skipped.push(`${op.op} ${op.id}: уже закрыт`); continue; }
        item.touched = turn;
        if (op.op === 'changed') {
            if (op.text && !similar(op.text, item.text)) { item.how = short(op.text); changes.push({ type: 'change', kind: item.kind, sign: 0, text: `${kindName(item.kind)} — ${item.how}` }); }
            continue;
        }
        // нарушить можно только обещание; у остального «нарушено» — это «не случилось»
        const end = op.op === 'broken' && item.kind !== 'promise' ? 'dropped' : op.op;
        item.end = end;
        item.how = short(op.text);
        item.endTurn = turn;
        const word = en ? { done: 'resolved', dropped: 'dropped', broken: 'broken' }[end] : end === 'done' ? KINDS[item.kind].done : ENDS[end].label;
        changes.push({ type: end, kind: item.kind, sign: end === 'done' && (item.kind === 'secret' || item.kind === 'lie') ? -1 : ENDS[end].sign, text: `${kindName(item.kind)} «${item.text}» — ${word}${item.how ? `: ${item.how}` : ''}` });
        // нарушенное обещание и раскрытая тайна — это уже факт
        if (end === 'broken') addFact(s, `${en ? 'Broken promise' : 'Нарушил обещание'}: ${item.text}${item.how ? ` — ${item.how}` : ''}`, turn);
        if (end === 'done' && (item.kind === 'secret' || item.kind === 'lie')) addFact(s, `${en ? 'Revealed' : 'Раскрылось'}: ${item.text}`, turn);
    }

    // личности и слабости
    for (const op of mem.traits || []) {
        if (op.op === 'add') {
            const twin = s.traits.find(x => x.who === op.who && similar(x.text, op.text));
            if (twin) {
                twin.touched = turn;
                if (twin.basis === 'guess' && op.basis !== 'guess') twin.basis = op.basis;     // догадка подтвердилась
                skipped.push(`повтор ${twin.id}`);
                continue;
            }
            const item = { id: `w${++s.seq.w}`, who: op.who, kind: op.kind, text: short(op.text), basis: op.basis, since: turn, touched: turn };
            s.traits.push(item);
            if (!first) changes.push({ type: 'trait', sign: 0, text: `${op.who === 'her' ? (en ? 'About her' : 'О ней') : (en ? 'About him' : 'О нём')}: ${item.text}` });
            continue;
        }
        if (first) continue;
        const i = s.traits.findIndex(x => x.id === op.id);
        if (i < 0) { skipped.push(`${op.op} ${op.id}: нет такого`); continue; }
        const item = s.traits[i];
        if (op.op === 'removed') {
            s.traits.splice(i, 1);
            changes.push({ type: 'trait', sign: 0, text: `${en ? (item.who === 'her' ? 'No longer true of her' : 'No longer true of him') : (item.who === 'her' ? 'Она больше не так' : 'Он больше не так')}: ${item.text}${op.text ? ` — ${op.text}` : ''}` });
        } else {
            if (op.text && !similar(op.text, item.text)) { changes.push({ type: 'trait', sign: 0, text: `${item.who === 'her' ? (en ? 'She' : 'Она') : (en ? 'He' : 'Он')}: ${short(op.text)} (${en ? 'previously' : 'было'}: ${item.text})` }); item.text = short(op.text); }
            if (op.basis) item.basis = op.basis;
            item.touched = turn;
        }
    }

    // факты: не больше двух за чтение — это вехи истории, а не пересказ сцены
    for (const f of (mem.facts || []).slice(0, first ? 6 : 2)) {
        if (addFact(s, f, turn) && !first) changes.push({ type: 'fact', sign: 0, text: short(f) });
    }

    // размеры: лишнее уходит в архив (не пропадает и видно в журнале), в работе — самое живое
    s.archive ??= { open: [], traits: [], facts: [] };
    const toArchive = (list, items, label) => {
        if (!items.length) return;
        list.push(...items);
        skipped.push(`в архив (${label}): ${items.map(x => x.id || short(x.text, 40)).join(', ')}`);
    };
    const openNow = s.open.filter(x => !x.end);
    const closed = s.open.filter(x => x.end).sort((a, b) => b.endTurn - a.endTurn);
    let keepOpen = openNow;
    if (openNow.length > MAX.open) {
        // дольше всех не тронутые и не обиды/обещания — первыми в архив
        const rank = x => x.touched + (WEIGHT[x.kind] || 0);
        const stay = new Set([...openNow].sort((a, b) => rank(b) - rank(a)).slice(0, MAX.open));
        toArchive(s.archive.open, openNow.filter(x => !stay.has(x)), 'открытое');
        keepOpen = openNow.filter(x => stay.has(x));
    }
    toArchive(s.archive.open, closed.slice(MAX.closed), 'закрытое');
    s.open = [...keepOpen, ...closed.slice(0, MAX.closed).reverse()];
    if (s.traits.length > MAX.traits) {
        const stay = new Set([...s.traits].sort((a, b) => b.touched - a.touched).slice(0, MAX.traits));
        toArchive(s.archive.traits, s.traits.filter(x => !stay.has(x)), 'черты');
        s.traits = s.traits.filter(x => stay.has(x));
    }
    if (s.facts.length > MAX.facts) { toArchive(s.archive.facts, s.facts.slice(0, s.facts.length - MAX.facts), 'факты'); s.facts = s.facts.slice(-MAX.facts); }
    for (const k of ['open', 'traits', 'facts']) s.archive[k] = s.archive[k].slice(-MAX.archive);

    if (first) {
        changes.push({ type: 'first', sign: 0, text: s.rel.status ? `${en ? 'Start' : 'Начало'}: ${s.rel.status}` : (en ? 'First reading' : 'Первое чтение') });
    }
    if (fullHash) s.full = { turn, hash: fullHash };

    s.events = [...(s.events || []), ...changes.map(c => ({ turn, sign: c.sign, text: short(c.text) }))].slice(-MAX.events);
    s.last = { turn, first, span, changes, updated, skipped, shift: s.rel.shift, mods: [] };
    s.ready = true;
    return s;
}

const cap = t => (t ? t[0].toUpperCase() + t.slice(1) : t);

function addFact(s, text, turn) {
    const t = short(text);
    if (!t || s.facts.some(f => similar(f.text, t))) return false;
    s.facts.push({ turn, text: t });
    return true;
}

// #endregion

// #region Что показывать

/** Открытые пункты по живости: сначала тронутые недавно, обиды и обещания — выше */
const WEIGHT = { grudge: 3, conflict: 3, promise: 2, lie: 2, secret: 1 };
export function liveOpen(state, n = 5) {
    return (state.open || []).filter(x => !x.end)
        .sort((a, b) => (b.touched + (WEIGHT[b.kind] || 0)) - (a.touched + (WEIGHT[a.kind] || 0)))
        .slice(0, n);
}
/** Закрытые за последние несколько чтений */
export const recentClosed = (state, within = 3) => (state.open || []).filter(x => x.end && state.turn - x.endTurn < within);

/** Слабые места одного из них: слабости, страхи, раздражители, границы, потребности */
const SORE = ['weakness', 'fear', 'trigger', 'boundary', 'need'];
export const soreSpots = (state, who, n = 3) => (state.traits || []).filter(x => x.who === who && SORE.includes(x.kind)).sort((a, b) => b.touched - a.touched).slice(0, n);

// #endregion

// #region Перенос старых записей (v2: стадии и шкалы)

const OLD_STATUS = {
    unknown: 'Незнакомы', met: 'Знакомы', pals: 'Приятели', friends: 'Друзья', spark: 'Пока не определились',
    courting: 'Он ухаживает за ней', together: 'Встречаются', betrothed: 'Помолвлены', wed: 'Женаты', apart: 'Расстались',
};
const OLD_MS = {
    meeting: 'Познакомились', first_date: 'Первое свидание', first_kiss: 'Первый поцелуй', confession: 'Признались в чувствах',
    family: 'Познакомились с семьёй', moved_in: 'Съехались', proposal: 'Предложение', wedding: 'Свадьба', breakup: 'Расстались', reconcile: 'Помирились',
};
const oldClose = v => (v <= -60 ? 'вражда' : v <= -25 ? 'неприязнь' : v < 0 ? 'холодно' : v < 15 ? 'держатся нейтрально' : v < 35 ? 'тепло' : v < 60 ? 'доверяет ей' : v < 80 ? 'глубоко доверяет' : 'родной человек');
const oldAttr = v => (v < 10 ? '' : v < 30 ? 'интерес' : v < 50 ? 'она ему нравится' : v < 70 ? 'влюблён' : 'сильно влюблён');
const oldTension = v => (v < 10 ? '' : v < 30 ? 'лёгкое недопонимание' : v < 50 ? 'обида' : v < 70 ? 'ссора' : 'на грани разрыва');

/** Любая старая запись → память v3. Уже v3 — как есть. Числа остаются в legacy только для журнала */
export function upgrade(old) {
    if (!old || typeof old !== 'object') return createState();
    if (old.v === 3) return old;
    const s = createState();
    s.ready = !!old.ready;
    s.turn = old.turn || 0;
    s.legacy = { stage: old.stage, close: old.close, attr: old.attr, tension: old.tension };
    if (old.ready) {
        s.rel.status = OLD_STATUS[old.stage] || '';
        const dyn = [oldClose(old.close || 0), oldAttr(old.attr || 0), oldTension(old.tension || 0)].filter(Boolean).join(', ');
        s.rel.dynamic = cap(dyn);
        s.rel.summary = old.between || '';
        s.rel.shift = old.last?.trend > 0 ? 'closer' : old.last?.trend < 0 ? 'apart' : 'steady';
        s.him.feeling = old.feeling || '';
        s.him.cause = old.cause || '';
        for (const [id, t] of Object.entries(old.milestones || {})) if (OLD_MS[id]) s.facts.push({ turn: t, text: OLD_MS[id] });
        s.facts.sort((a, b) => a.turn - b.turn);
        s.events = (old.events || []).map(e => ({ turn: e.turn, sign: e.sign || 0, text: short(e.why ? `${e.text} — ${e.why}` : e.text) })).slice(-MAX.events);
    }
    // «Вкус» → черты: что ценит в ней, что раздражает, чего не простит
    const taste = old.mods?.taste;
    if (taste) {
        const put = (kind, list, prefix = '') => { for (const x of list || []) s.traits.push({ id: `w${++s.seq.w}`, who: 'him', kind, text: short(prefix + x), basis: 'card', since: s.turn, touched: s.turn }); };
        put('value', taste.likes, 'В ней: ');
        put('trigger', taste.dislikes);
        put('boundary', taste.never, 'Не простит: ');
    }
    s.mods = { ...(old.mods || {}) };
    delete s.mods.taste;
    delete s.mods.realism;
    return s;
}

// #endregion
