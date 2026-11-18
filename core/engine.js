/*
 * Движок отношений {{char}} и {{user}}: стадии, шкалы, вехи, напряжение, разбор ответа помощника.
 * Чистые функции над обычным JSON — ничего не импортирует, проверяется в Node (tests/engine.test.mjs).
 *
 * Две оси карты отношений:
 *   close — близость: доверие, «свой человек»   (−100 вражда … 100 родные)
 *   attr  — влечение: тяга, романтика           (0 … 100)
 * И напряжение между ними (0 — без напряжения … 100 — на грани разрыва): обиды копятся и сами стихают, если их не подпитывать.
 * Помощник присылает СДВИГИ за ход; движок режет их потолком. Стадия меняется, только когда выполнены её условия:
 * обе оси и нужные вехи.
 */

// #region Справочники

export const AXES = {
    close: { label: 'Близость', min: -100, max: 100, up: 6, down: 12 },
    attr: { label: 'Влечение', min: 0, max: 100, up: 6, down: 12 },
    tension: { label: 'Напряжение', min: 0, max: 100, up: 20, down: 15, calm: 3 },
};

export const MILESTONES = {
    meeting: 'Познакомились',
    first_date: 'Первое свидание',
    first_kiss: 'Первый поцелуй',
    confession: 'Признались в чувствах',
    family: 'Познакомились с семьёй',
    moved_in: 'Съехались',
    proposal: 'Предложение',
    wedding: 'Свадьба',
    breakup: 'Разошлись',
    reconcile: 'Помирились',
};

/** Стадии по порядку. need — пороги осей, ms — нужные вехи */
export const STAGES = [
    { id: 'unknown', label: 'Незнакомы', icon: 'fa-user-secret', need: {}, ms: [] },
    { id: 'met', label: 'Знакомы', icon: 'fa-handshake-simple', need: {}, ms: ['meeting'] },
    { id: 'pals', label: 'Приятели', icon: 'fa-mug-hot', need: { close: 15 }, ms: ['meeting'] },
    { id: 'friends', label: 'Близкие друзья', icon: 'fa-user-group', need: { close: 40 }, ms: ['meeting'] },
    { id: 'spark', label: 'Искра', icon: 'fa-fire-flame-curved', need: { close: 10, attr: 30 }, ms: ['meeting'] },
    { id: 'courting', label: 'Ухаживание', icon: 'fa-seedling', need: { close: 20, attr: 45 }, ms: ['first_date'] },
    { id: 'together', label: 'Вместе', icon: 'fa-heart', need: { close: 45, attr: 55 }, ms: ['confession'] },
    { id: 'betrothed', label: 'Обручены', icon: 'fa-ring', need: { close: 65, attr: 55 }, ms: ['proposal'] },
    { id: 'wed', label: 'Супруги', icon: 'fa-house-chimney-window', need: { close: 60, attr: 40 }, ms: ['wedding'] },
];
export const APART = { id: 'apart', label: 'Разошлись', icon: 'fa-heart-crack', need: {}, ms: ['breakup'] };
export const STAGE = Object.fromEntries([...STAGES, APART].map(s => [s.id, s]));
export const orderOf = id => STAGES.findIndex(s => s.id === id);

/** Напряжение между ними — простыми словами, без метафор (id остались прежние: на них завязаны записи и тесты) */
export const WEATHER = [
    { max: 9, id: 'clear', label: 'спокойно', en: 'calm', icon: 'fa-check' },
    { max: 29, id: 'cloudy', label: 'лёгкое недопонимание', en: 'slight friction', icon: 'fa-minus' },
    { max: 49, id: 'windy', label: 'обида', en: 'resentment', icon: 'fa-face-frown' },
    { max: 69, id: 'storm', label: 'ссора', en: 'open conflict', icon: 'fa-bolt' },
    { max: 100, id: 'tempest', label: 'на грани разрыва', en: 'on the verge of breaking', icon: 'fa-heart-crack' },
];
export const weatherOf = v => WEATHER.find(w => v <= w.max) || WEATHER[WEATHER.length - 1];

/** Оси словами для окна: просто и без повтора названия шкалы («Близость — близко» нельзя) */
export function closeWord(v) {
    if (v <= -60) return 'враждуют';
    if (v <= -25) return 'неприязнь';
    if (v < 0) return 'холодно';
    if (v < 15) return 'нейтрально';
    if (v < 35) return 'тепло';
    if (v < 60) return 'доверяет ей';
    if (v < 80) return 'глубоко доверяет';
    return 'родной человек';
}
export function attrWord(v) {
    if (v < 10) return 'не тянет';
    if (v < 30) return 'интерес';
    if (v < 50) return 'нравится';
    if (v < 70) return 'влюблён';
    if (v < 90) return 'сильно влюблён';
    return 'глубоко влюблён';
}

/**
 * Пометки помощника и основной модели — только человеческие чувства. Собственничество, «инстинкты», животное
 * поведение отбрасываем, даже если модель их написала: вместо них остаётся прежняя пометка.
 */
const NOT_HUMAN = /собственни|присво|хищн|звер|животн|инстинкт|самец|самк|территори|помет(ить|ил)|добыч|первобытн|альф[аы](?![а-яё])|(^|[\s,(«"])(моя|моё|мой)([\s,.!»")]|$)|(её|ее)\s+сво(ей|ю)|possess|predat|feral|prey|claim|mine\b/i;
export const isHumanNote = t => !!String(t || '').trim() && !NOT_HUMAN.test(String(t));

/** То же по-английски — для промптов (промпты на английском, вывод на русском) */
export function closeWordEn(v) {
    if (v <= -60) return 'hostile';
    if (v <= -25) return 'dislike';
    if (v < 0) return 'cold';
    if (v < 15) return 'neutral';
    if (v < 35) return 'warm';
    if (v < 60) return 'close';
    if (v < 80) return 'very close';
    return 'family-close';
}
export function attrWordEn(v) {
    if (v < 10) return 'none';
    if (v < 30) return 'mild interest';
    if (v < 50) return 'attracted';
    if (v < 70) return 'falling in love';
    if (v < 90) return 'deeply in love';
    return 'madly in love';
}

/** Четверть карты: как это выглядит со стороны */
export function zoneOf(close, attr) {
    const warm = close >= 20, drawn = attr >= 40;
    if (close <= -25) return drawn ? 'тянет к врагу' : 'чужие, даже враги';
    if (warm && drawn) return 'любовь';
    if (warm) return 'дружба';
    if (drawn) return 'тянет, но не доверяет';
    return 'пока чужие';
}

const PATH_LEN = 10;
const MAX_EVENTS = 40;

// #endregion

// #region Состояние

export function createState() {
    return {
        v: 2,
        ready: false,        // первое чтение было
        turn: 0,
        stage: 'unknown',
        close: 0, attr: 0, tension: 0,
        path: [],            // последние точки на карте: [[close, attr], …]
        feeling: '', cause: '',
        between: '',         // что сейчас между ними — одной простой фразой
        milestones: {},      // id → номер хода
        events: [],          // [{ turn, sign, text, why }]
        last: null,          // что изменил последний прочитанный ответ
        mods: {},            // состояние модулей
    };
}

export const clone = s => JSON.parse(JSON.stringify(s));
const fit = (v, key) => Math.max(AXES[key].min, Math.min(AXES[key].max, Math.round(v)));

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
        const head = line.match(/^\[\s*(\/)?\s*([A-Za-z_]+)\s*\]$/);
        if (head) { cur = head[1] ? null : head[2].toUpperCase(); if (cur) out[cur] ??= []; continue; }
        if (cur) out[cur].push(line);
    }
    return out;
}

/** «ключ: значение» → [ключ, значение] */
export function kv(line) {
    const m = String(line).match(/^([A-Za-z_]+)\s*[:=]\s*(.*)$/);
    return m ? [m[1].toLowerCase(), m[2].trim()] : [null, line];
}
const withWhy = v => { const i = v.indexOf('|'); return i < 0 ? [v.trim(), ''] : [v.slice(0, i).trim(), v.slice(i + 1).trim()]; };
const numberIn = v => { const m = String(v).replace(/[−–]/g, '-').match(/[-+]?\d+(?:[.,]\d+)?/); return m ? Number(m[0].replace(',', '.')) : null; };
const signIn = v => (/^\s*(\+|plus|плюс)/i.test(v) ? 1 : /^\s*(-|−|–|minus|минус)/i.test(v) ? -1 : 0);

/** Секция CORE → { stage, close, attr, tension, feeling, cause, between, events, milestones } */
export function parseCore(lines) {
    const core = { stage: null, close: null, attr: null, tension: null, feeling: '', cause: '', between: '', events: [], milestones: [] };
    for (const line of lines || []) {
        const [key, val] = kv(line);
        if (!key) continue;
        if (key === 'stage') {
            const id = val.toLowerCase().match(/[a-z_]+/)?.[0];
            if (STAGE[id]) core.stage = id;
        } else if (key in AXES) {
            const [v, why] = withWhy(val);
            const n = numberIn(v);
            if (n !== null) core[key] = { v: n, why };
        } else if (key === 'feeling') {
            const [f, c] = withWhy(val);
            core.feeling = f.replace(/^["«]|["»]$/g, '');
            core.cause = c;
        } else if (key === 'between') {
            core.between = val.replace(/^["«]|["»]$/g, '').trim();
        } else if (key === 'event') {
            const parts = val.split('|').map(s => s.trim());
            const sign = signIn(parts[0]);
            const rest = /^([+\-−–0]|plus|minus|neutral)$/i.test(parts[0]) ? parts.slice(1) : parts;
            if (rest[0]) core.events.push({ sign, text: rest[0], why: rest[1] || '' });
        } else if (key === 'milestone') {
            for (const id of val.toLowerCase().split(/[,\s]+/)) if (MILESTONES[id]) core.milestones.push(id);
        }
    }
    return core;
}

// #endregion

// #region Стадии

/** Условия стадии с отметкой, что выполнено: [{ text, ok }] */
export function conditions(state, stageId) {
    const st = STAGE[stageId];
    if (!st) return [];
    const list = [];
    for (const [k, min] of Object.entries(st.need)) list.push({ text: `${AXES[k].label.toLowerCase()} от ${min}`, ok: state[k] >= min, key: k, min });
    for (const ms of st.ms) list.push({ text: MILESTONES[ms], ok: state.milestones?.[ms] != null, ms });
    // из «Разошлись» назад — только после примирения позже расставания
    if (state.stage === 'apart' && stageId !== 'apart') {
        list.push({ text: MILESTONES.reconcile, ok: (state.milestones.reconcile ?? -1) > (state.milestones.breakup ?? -1), ms: 'reconcile' });
    }
    return list;
}
export const canReach = (state, stageId) => conditions(state, stageId).every(c => c.ok);

/** Куда дальше: следующая стадия по порядку (у «Разошлись» — снова «Ухаживание») */
export function nextStage(state) {
    if (state.stage === 'apart') return STAGE.courting;
    return STAGES[orderOf(state.stage) + 1] || null;
}

/** Насколько близка следующая стадия, 0…1: оси — по доле пути до порога, вехи — есть или нет */
export function nextProgress(state) {
    const next = nextStage(state);
    if (!next) return 1;
    const list = conditions(state, next.id);
    if (!list.length) return 1;
    const part = c => {
        if (c.ok) return 1;
        if (c.key) { const lo = c.key === 'close' ? Math.min(0, state.close) : 0; return Math.max(0, (state[c.key] - lo) / (c.min - lo || 1)); }
        return 0;
    };
    return list.reduce((a, c) => a + part(c), 0) / list.length;
}

// #endregion

// #region Ход

/**
 * Применить разобранную секцию CORE к состоянию до ответа → новое состояние (prev не меняется).
 * first — первое чтение: значения абсолютные, стадия любая, вехи нижних стадий считаются пройденными.
 * tag — скрытая строка основной модели { feeling, cause }: чувство берём у неё.
 * span — сколько ответов охватывает это чтение (помощник читает раз в несколько ответов):
 *        во столько раз шире потолок сдвига и столько раз стихает напряжение.
 */
export function applyTurn(prev, core, { first = false, tag = null, span = 1 } = {}) {
    span = Math.max(1, Math.min(10, Math.round(span) || 1));
    const s = clone(prev);
    const turn = s.turn = (s.turn || 0) + 1;
    const moved = [];
    const from = s.stage;

    const fresh = [];
    for (const id of core.milestones || []) {
        const again = id === 'breakup' || id === 'reconcile';
        if (s.milestones[id] != null && !again) continue;
        // помириться можно только после расставания, а расстаться — только если были парой; обычная ссора — не то и не другое
        if (id === 'reconcile' && !(s.milestones.breakup != null && (s.milestones.reconcile ?? -1) < s.milestones.breakup)) continue;
        if (id === 'breakup' && !first && orderOf(s.stage) < orderOf('courting') && s.stage !== 'apart') continue;
        s.milestones[id] = turn;
        fresh.push(id);
    }

    for (const key of Object.keys(AXES)) {
        const ax = AXES[key];
        const said = core[key];
        const was = s[key];
        if (first) {
            if (said) s[key] = fit(said.v, key);
        } else {
            let d = said ? Math.max(-ax.down * span, Math.min(ax.up * span, said.v)) : 0;
            if (key === 'tension' && d <= 0) d = Math.min(d, -ax.calm * span);   // не подпитали — стихает
            s[key] = fit(was + d, key);
        }
        if (s[key] !== was) moved.push({ key, delta: s[key] - was, why: said?.why || (key === 'tension' && !said ? 'стихает' : '') });
    }

    let blocked = null;
    if (first) {
        if (core.stage) s.stage = core.stage;
        const upto = s.stage === 'apart' ? orderOf('courting') : orderOf(s.stage);
        const implied = STAGES.slice(0, upto + 1).flatMap(x => x.ms).concat(s.stage === 'apart' ? ['breakup'] : []);
        for (const ms of implied) s.milestones[ms] ??= turn;
    } else if (fresh.includes('breakup') && orderOf(s.stage) >= orderOf('courting')) {
        s.stage = 'apart';
    } else if (core.stage && core.stage !== s.stage) {
        const want = core.stage;
        if (want === 'apart') {
            if (s.milestones.breakup != null) s.stage = 'apart';
        } else if (s.stage === 'apart' || orderOf(want) > orderOf(s.stage)) {
            if (canReach(s, want)) s.stage = want;
            else blocked = { stage: want, missing: conditions(s, want).filter(c => !c.ok).map(c => c.text) };
        } else {
            s.stage = STAGES[Math.max(orderOf(want), orderOf(s.stage) - 1)].id;   // вниз — на ступень за ход
        }
    }

    // чувство: из скрытой строки основной модели, иначе от помощника; «собственничество» и т. п. не берём
    const fromTag = isHumanNote(tag?.feeling) && isHumanNote(tag?.cause || 'ок');
    const fromCore = isHumanNote(core.feeling);
    if (fromTag || fromCore) {
        s.feeling = String(fromTag ? tag.feeling : core.feeling).trim().slice(0, 80);
        s.cause = String(fromTag ? tag.cause || '' : core.cause || '').slice(0, 140);
    }
    if (isHumanNote(core.between)) s.between = core.between.slice(0, 180);

    const events = (core.events || []).slice(0, 5).map(e => ({ turn, sign: e.sign, text: String(e.text).slice(0, 200), why: String(e.why || '').slice(0, 200) }));
    s.events = [...(s.events || []), ...events].slice(-MAX_EVENTS);
    s.path = [...(s.path || []), [s.close, s.attr]].slice(-PATH_LEN);

    const score = moved.reduce((a, m) => a + (m.key === 'tension' ? -m.delta / 2 : m.delta), 0);
    s.last = { turn, first, span, moved, events, milestones: fresh, from, to: s.stage, blocked, trend: first ? 0 : Math.sign(Math.round(score)), mods: [] };
    s.ready = true;
    return s;
}

// #endregion
