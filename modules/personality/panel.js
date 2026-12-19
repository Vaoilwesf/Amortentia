import { ctx, esc, icon } from '../../core/const.js';
import { sourceLocator } from '../../core/store.js';
import { settings } from '../../core/settings.js';
import { avatarHtml } from '../../ui/avatar.js';
import { profile, keyOf, actors } from './model.js';

const dictionary = {
    psychopathic: ['психопатический', 'psychopathic', '#e08f88',
        'Власть над другими помогает чувствовать себя защищённее. Важны повторяющиеся пренебрежение чужой волей, жестокость или слабый отклик на причинённый вред. Понимание чужих чувств и сопереживание могут расходиться.',
        'Control over others can serve a sense of security. Look for repeated disregard of autonomy, cruelty or limited concern about harm. Understanding feelings and sharing them can differ.'],
    narcissistic: ['нарциссический', 'narcissistic', '#e7acbe',
        'Самоощущение сильно зависит от того, как героя видят другие. Особенно важно, что происходит с самооценкой при признании или разочаровании.',
        'A sense of worth depends heavily on how others see the character. Recognition and disappointment can change how they value themselves.'],
    schizoid: ['шизоидный', 'schizoid', '#a8bbeb',
        'Желание близости соседствует с потребностью сохранять внутреннюю свободу. Важна связь между ощущением вторжения и уходом в собственный мир.',
        'The wish for contact coexists with a need for inner freedom. Withdrawal may protect a sense of self when closeness feels intrusive.'],
    paranoid: ['параноидальный', 'paranoid', '#e3be80',
        'Уязвимость связана с ожиданием чужого злого умысла. Важно, как герой проверяет подозрения и меняет мнение с появлением новых сведений.',
        'Vulnerability may be managed by anticipating hostile intent. What matters is how suspicions are tested and revised.'],
    depressive: ['депрессивный', 'depressive', '#a1c9b0',
        'Сохранить связь с другим помогает принятие вины на себя. Значимы переживание потери и то, как распределяется ответственность.',
        'Taking blame inward can protect attachment. Loss, guilt and the distribution of responsibility matter.'],
    manic: ['маниакальный', 'manic', '#efab76',
        'Активность может помогать избегать переживания утраты, зависимости или беспомощности. Энергичность сама по себе мало о чём говорит.',
        'Activity can ward off grief, dependence or helplessness. Energy alone tells us little.'],
    masochistic: ['мазохистический', 'masochistic', '#c3a2dd',
        'Самоограничение может помогать сохранить отношения или чувство собственного достоинства. Пережитый вред ничего не говорит о желании или согласии.',
        'Self-denial may protect connection or dignity. Suffering never implies desire or consent.'],
    obsessive_compulsive: ['обсессивно-компульсивный', 'obsessive-compulsive', '#77c9c6',
        'Порядок, обдумывание и самоконтроль помогают справляться с неопределённостью, гневом или виной. Важно, насколько этого требует сама ситуация.',
        'Order, deliberation and self-control may contain uncertainty, anger or guilt. Actual demands of the situation matter.'],
    hysterical: ['истерический', 'hysterical', '#e4d7a1',
        'Через эмоциональный отклик значимого человека герой ищет взаимность и ощущение собственного влияния, особенно при неравенстве сил.',
        'Emotional engagement with significant others may sustain reciprocity and agency, particularly when power feels unequal.'],
    self_worth: ['чувствительность самооценки', 'self-worth sensitivity', '#aaa',
        'Чувствительность к оценке отмечается отдельно. Её причины остаются открытыми.',
        'Sensitivity around self-worth is tracked separately. Its origins remain open.'],
    neutral: ['без ясного типа', 'no clear pattern', '#80818c'],
};
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const dot = code => '<i class="amt-dot" aria-hidden="true" style="background:' + dictionary[code][2] + '"></i>';

function ring(p, t) {
    const n = p.scenes.length;
    let end = 0;
    const stops = [...p.styles.map(x => x.code), 'neutral'].filter(k => p.parts[k]).map(k => {
        const start = end;
        end += p.parts[k];
        return dictionary[k][2] + ' ' + start + '% ' + end + '%';
    });
    const word = n >= 11 && n <= 14 ? 'сцен' : n === 1 ? 'сцена' : n >= 2 && n <= 4 ? 'сцены' : 'сцен';
    return '<div class="amt-ring" style="--amt-sectors:' + stops.join(',') + '"><strong>' + n
        + '</strong><small>' + t(word, 'scenes') + '</small></div>';
}

const joinList = (items, t) => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + t(' и ', ' and ') + items.at(-1);
const instrumental = word => word.replace(/ый$/, 'ым').replace(/ий$/, 'им');

export function heading(p, t, label) {
    const more = p.styles.filter(x => x.repeated && x.code !== p.leader && !p.tied.includes(x.code));
    const list = more.map(x => label(x.code));
    if (p.tied.length) {
        const equal = p.tied.map(label);
        return t('Смешанный тип — ', 'Mixed type — ') + joinList([...equal, ...list], t);
    }
    if (p.leader) {
        const lead = cap(label(p.leader));
        if (!more.length) return lead;
        return lead + t(', смешанный с ', ', mixed with ') + joinList(list.map(v => t(instrumental(v), v)), t);
    }
    if (more.length) return t('Предварительно — ', 'Tentative — ') + joinList(list, t);
    return p.styles.some(x => x.review) ? t('Пересматриваю вывод', 'Reassessing the pattern') : t('Собираю наблюдения', 'Gathering observations');
}

function card(p, actor, name, avatar, en, t, show) {
    const label = k => dictionary[k][en ? 1 : 0];
    const n = p.scenes.length;
    const last = p.scenes.at(-1);
    const chart = show && n >= 6;
    const prose = p.summaries.slice().reverse();
    const mixed = prose.find(s => s.codes.length > 1 && (!p.leader || s.codes.includes(p.leader)));
    const main = p.pattern || mixed || prose.find(s => !p.leader || s.codes.includes(p.leader));
    const uncertain = p.reviews.filter(r => r.direction !== 'counter' && !p.styles.some(x => x.code === r.code));
    const why = t('Наблюдения по сценам', 'Scene evidence');
    const fold = (id, title, content) => '<details data-am-person="' + actor + '-' + id + '"><summary>' + title
        + icon('fa-chevron-down') + '</summary><div class="amt-inside">' + content + '</div></details>';
    const controls = (x, restore = false) => '<div class="amt-actions"><button type="button" data-am-source="' + x.index + '">'
        + t('Сообщение', 'Message') + ' #' + x.index + '</button><button type="button" data-rl-act="personality:exclude" data-key="'
        + esc(keyOf(x)) + '">' + (restore ? t('Вернуть', 'Restore') : t('Исключить', 'Exclude')) + '</button></div>';
    const sceneList = (code = '', scenes = p.scenes) => scenes.slice().reverse().map(scene => {
        const items = scene.choices.filter(x => !code || x.signals.some(z => z.code === code));
        if (!items.length) return '';
        const controlsById = new Map(items.map(x => [x.id, x]));
        const observations = items.map(x => {
            const notes = x.signals.filter(z => (!code || z.code === code) && !z.review).map(z => {
                const vote = scene.votes[z.code];
                const kind = vote === 'counter' ? t('Иначе', 'Exception') : vote === 'support' ? t('В пользу', 'Support') : t('Неоднозначно', 'Ambiguous');
                return '<div><b>' + kind + (code ? '' : ' · ' + label(z.code)) + '</b> — ' + esc(z.basis)
                    + (z.doubt ? '<small>' + esc(z.doubt) + '</small>' : '') + '</div>';
            }).join('');
            return (x.private ? '<small>' + t('Внутренний текст', 'Private narration') + '</small>' : '')
                + '<p>' + esc(x.text) + '</p>'
                + (x.purpose ? '<div>' + esc(x.purpose) + '</div>' : '') + notes
                + (x.alternative ? '<small>' + t('Другое объяснение', 'Alternative') + ' — ' + esc(x.alternative) + '</small>' : '');
        }).join('');
        return '<div class="amt-source"><strong>' + t('Сцена', 'Scene') + ' ' + (p.scenes.indexOf(scene) + 1)
            + '</strong>' + observations + [...controlsById.values()].map(x => controls(x)).join('') + '</div>';
    }).join('');
    const explanation = r => r ? '<p>' + esc(r.basis) + '</p>' + (r.doubt ? '<small>' + esc(r.doubt) + '</small>' : '') : '';
    const row = x => {
        const k = x.code;
        const status = x.review ? t('Вывод пересматривается', 'Under review')
            : x.S === 1 ? t('Разовое наблюдение', 'One observation')
            : x.stable ? t('Устойчивая тенденция', 'Established pattern')
            : x.K === 1 ? t('В одном контексте', 'Context specific') : t('Повторяется', 'Recurring');
        const text = prose.find(s => s.codes.length === 1 && s.codes[0] === k);
        const title = dot(k) + '<span>' + cap(label(k)) + '<small>' + status + ' · ' + x.S + t(' из ', ' of ') + n + '</small></span>'
            + (chart && k !== 'self_worth' ? '<b>' + p.parts[k] + '%</b>' : '');
        const analysis = p.reviews.find(r => r.code === k);
        return fold(k, title, explanation(analysis) + '<p>' + dictionary[k][en ? 4 : 3] + '</p>'
            + (text ? '<p>' + esc([text.text, ...text.details].join(' · ')) + '</p>' : '') + sceneList(k));
    };
    const earlier = p.scenes.slice(0, -3);
    const history = sceneList('', p.scenes.slice(-3)) + (earlier.length
        ? fold('earlier', '<span>' + t('Раньше', 'Earlier') + ' · ' + earlier.length + '</span>', sceneList('', earlier)) : '');
    const pending = n
        ? t('Пока собираю наблюдения. Для общего вывода нужно сопоставить несколько реплик.', 'Gathering observations across messages before drawing a conclusion.')
        : t('Здесь появятся наблюдения по игре после первого самостоятельного выбора.', 'Observations will appear after the first independent choice in play.');
    const role = actor === 'char' ? t('Персонаж', 'Character') : t('Персона', 'Persona');
    const active = p.styles.filter(x => x.repeated && last?.votes[x.code] === 'support').map(x => label(x.code));
    return '<article class="amt-card"><header>' + avatarHtml(avatar, actor, true)
        + '<div><small>' + role + '</small><strong>' + esc(name) + '</strong></div>'
        + (chart ? ring(p, t) : '<span class="amt-count">' + t('Сцен', 'Scenes') + ' · ' + n + '</span>')
        + '</header>'
        + (main ? '<p class="amt-portrait">' + esc(main.text) + '</p>' : '<p class="amt-pending">' + pending + '</p>')
        + (main?.nuance ? '<div class="amt-now"><small>' + t('Динамика и границы', 'Changes and limits') + '</small>' + esc(main.nuance) + '</div>' : '')
        + (p.styles.some(x => x.repeated || x.review) ? '<div class="amt-headline">' + heading(p, t, label) + '</div>' : '')
        + (active.length ? '<small class="amt-recent">' + t('В последней сцене', 'Latest scene') + ' · ' + active.join(' · ') + '</small>' : '')
        + p.styles.map(row).join('')
        + uncertain.map(r => fold(r.code, dot(r.code) + '<span>' + cap(label(r.code)) + '<small>'
            + t('Гипотеза', 'Tentative') + '</small></span>', explanation(r) + sceneList(r.code))).join('')
        + (chart && p.parts.neutral ? '<div class="amt-neutral">' + dot('neutral') + '<span>' + cap(label('neutral')) + '</span><b>' + p.parts.neutral + '%</b></div>' : '')
        + (p.worth.S >= 2 ? row(p.worth) : '')
        + (n ? fold('why', '<span>' + why + '</span>', history) : '')
        + (p.excluded.length ? fold('removed', '<span>' + t('Исключённые сообщения', 'Excluded messages') + '</span>',
            [...new Map(p.excluded.map(x => [x.id, x])).values()].map(x => controls(x, true)).join('')) : '')
        + '</article>';
}

export function panel({ mod, pins, names = {}, avatars = {}, lang }) {
    const en = lang === 'en', t = (ru, eng) => en ? eng : ru;
    const s = settings(), c = ctx();
    const chat = c.chat || [], locate = sourceLocator(chat);
    const cards = actors.map(a => card(profile(mod, a, chat, pins, locate), a, names[a] || (a === 'char' ? c.name2 : c.name1) || '·', avatars[a], en, t, s.personalityPercent));
    return { title: t('Психологический портрет', 'Psychological portrait'), html: '<div class="amt-wrap"><div class="amt-caption">'
        + t('Типы личности', 'Personality types')
        + '</div><div class="amt-grid">' + cards.join('') + '</div><div class="amt-hint">'
        + t('В каждом портрете учитываются до 12 последних сцен с выбором. Нажми на тип, чтобы увидеть основания.', 'Each portrait uses up to 12 recent scenes with a choice. Open a type for its meaning and evidence.')
        + '</div></div>' };
}
