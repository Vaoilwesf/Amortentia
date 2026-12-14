import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorOf, printOf } from '../core/store.js';
import { checkLanguage } from '../core/language.js';
import { settings } from '../core/settings.js';
import { gatherSources } from '../core/side.js';
import personality, { contextFor } from '../modules/personality/index.js';
import { init, merge, profile, keyOf } from '../modules/personality/model.js';

const c = { chat: [], extensionSettings: {}, chatMetadata: {} };
globalThis.SillyTavern = { getContext: () => c };
const begin = n => {
    c.chat = Array.from({length: 2 * n + 1}, (_, i) => ({
        is_user: !!(i % 2), mes: 'Реплика номер ' + i, send_date: String(i),
    }));
};
const choice = (i, code = 'conflict') => ({
    ...anchorOf(c.chat[i], i), id: 'm' + i, context: code, text: 'Наблюдение ' + i,
    purpose: 'Мотив ' + i, alternative: 'Оговорка ' + i, signals: [],
});

test('старое сохранение с 24 наблюдениями в двух сценах, повтор одного источника и скрытие', () => {
    begin(12);
    const mod = { started: true, seq: 2, summaries: [], scenes: [0,1].map(n => ({
        id: n + 1, choices: Array.from({length:12}, (_, i) => choice(12 * n + i + 1)),
    })) };
    mod.scenes[1].choices[3] = { ...choice(14), context: 'autonomy' };
    for (const m of c.chat.slice(0, 10)) m.is_system = true;
    c.chat.splice(8, 0, {is_system: true, extra: {type:'narrator'}, mes:'Конспект'});
    const snapshot = JSON.stringify(mod);
    const char = profile(mod, 'char', c.chat);
    const user = profile(mod, 'user', c.chat);
    assert.deepEqual([char.scenes.length, user.scenes.length], [11,12]);
    assert.deepEqual([char, user].map(p => p.scenes.flatMap(s => s.choices).length), [12,12]);
    assert.equal(JSON.stringify(mod), snapshot);
    const html = personality.panel({ mod, pins:{}, lang:'ru' }).html;
    assert.equal(html.match(/class="amt-ring"/g).length, 2);
    assert.equal(html.match(/<strong>Сцена 2<\/strong>/g).length, 2);
    assert.equal(html.match(/<strong>Сцена 12<\/strong>/g).length, 1);
    assert.equal(html.match(/data-am-source="15"/g).length, 1);
    const brief = JSON.stringify(contextFor(user));
    for (const s of user.scenes) for (const x of s.choices) assert.ok(brief.includes('"' + x.id + '"'));
    assert.ok(brief.includes('Мотив 1'));
    assert.equal(user.styles.length, 0);
    const sources = { evidence: new Map() };
    personality.ask({mod, pins:{}, sources, lang:'ru'});
    merge(mod, ['review: user | schizoid | ambiguous | m1,m3 | Гипотеза | Границы'], sources, c.chat, {}, 'ru', 25);
    assert.equal(profile(mod,'user',c.chat).reviews.length, 1);
    assert.equal(profile(mod,'user',c.chat).styles.length, 0);
    assert.match(personality.panel({mod, pins:{}, lang:'ru'}).html, /Гипотеза/);
});

async function play(every) {
    begin(10);
    const mod = init(), pins = {};
    for (let first = 1; first <= 20; first += every * 2) {
        const last = Math.min(20, first + every * 2 - 1);
        const sources = await gatherSources(last, 24, first - 1, { types: true });
        const prompt = personality.ask({mod, pins, sources, lang:'ru'});
        assert.match(prompt, /<new_turns>/);
        assert.doesNotMatch(prompt, /Continue an open episode|\$[A-Z_]+/);
        const lines = ['scene: s1 | continue | m' + first + ' | m' + last];
        for (let i=first; i<=last; i++) {
            const who = i % 2 ? 'user' : 'char';
            const turn = sources.turns.get('m' + i);
            assert.ok(turn);
            lines.push('choice: ' + turn + ' | ' + who + ' | m' + i + ' | visible | ' +
                (i % 4 < 2 ? 'closeness' : 'conflict') + ' | Реплика номер ' + i + ' | Наблюдение ' + i + ' | Возможная причина | none');
        }
        assert.equal(merge(mod,lines,sources,c.chat,pins,'ru',last),last - first + 1);
    }
    return mod;
}

test('частота чтения 1, 3, 5 не меняет счётчики и источники двух портретов', async () => {
    const results = [];
    for (const every of [1,3,5]) {
        const mod = await play(every);
        assert.equal(mod.scenes.length, 10);
        results.push(['char','user'].map(a => profile(mod,a,c.chat).scenes.map(s => s.choices.map(x => x.id))));
    }
    assert.deepEqual(results[0], results[1]);
    assert.deepEqual(results[0], results[2]);
});

test('пересмотр старых наблюдений обоих авторов, английская подсказка без информации персоны, исключение', async () => {
    const mod = await play(5), pins = {}, sources = { evidence: new Map() };
    const task = personality.ask({ mod, pins, sources, lang:'ru' });
    assert.ok(task.includes('Наблюдение 1'));
    const lines = [
        'pattern: user | m1,m5,m19 | Личное предположение о переживаниях | Ограничение',
        'review: user | depressive | support | m1,m5,m19 | Возможная причина поведения | Ограничение',
        'review: char | obsessive_compulsive | support | m2,m6,m8,m20 | Сравнение реакций | Наедине иначе',
        'pattern: char | m2,m20 | Видна связь между мотивами и действиями | Изменение',
        'focus: char | m2,m20 | order | trust | deliberation',
        'focus: user | m1,m19 | privacy | trust',
        'review: user | manic | support | m1,m2 | Чужой автор | none',
        'review: user | paranoid | support | m1,m1 | Повтор источника | none',
        'review: user | psychopathic | support | m1,m843 | Ложная ссылка | none',
    ];
    merge(mod,lines,sources,c.chat,pins,'ru',20);
    assert.equal(profile(mod,'char',c.chat).leader,'obsessive_compulsive');
    const p = profile(mod,'user',c.chat);
    assert.equal(p.styles.length,1);
    assert.equal(p.styles[0].S,3);
    assert.equal(p.parts.depressive,30);
    const html = personality.panel({mod,pins,lang:'ru'}).html;
    assert.ok(html.includes('Сравнение реакций') && html.includes('Личное предположение'));
    settings().personalityInfluence = false; // legacy flag must have no effect
    const text = personality.inject({mod,pins,state:{turn:1,mods:{psychology:{effect:{turn:1}}}}});
    assert.match(text,/order and trust/);
    assert.match(text,/deliberation/);
    assert.doesNotMatch(text,/\$FOCUS/);
    assert.match(text,/Never complete/);
    assert.doesNotMatch(text,/[а-яё]|obsessive_compulsive|depressive/i);
    pins.excluded = { [keyOf(p.scenes[0].choices[0])]:true };
    assert.equal(profile(mod, 'user', c.chat, pins).styles.length,0);
    assert.equal(profile(mod, 'user', c.chat, pins).pattern,undefined);
    c.chat[2].mes = 'Изменено';
    assert.equal(personality.inject({mod,pins}), '');
    assert.equal(profile(mod,'char',c.chat).styles.length, 0);
    assert.deepEqual(checkLanguage({TYPES:['review: user | manic | ambiguous | m1,m3 | wrong language | none']}, 'ru').wrong,['TYPES.review']);
});

test('служебный комментарий и дубли не становятся наблюдением', async () => {
    begin(1);
    c.chat[2].mes += ' [NYCHAST|a|Посторонний текст]';
    const sources = await gatherSources(2, 10, 0, { types:true });
    assert.doesNotMatch(sources.story,/Посторонний/);
    assert.equal(sources.evidence.get('m2').print,printOf(c.chat[2].mes));
});

test('пересмотр исправляет раннюю трактовку, две конкурирующие версии не удваивают доли', async () => {
    const mod = await play(3);
    const sources = { evidence: new Map() };
    const revise = lines => {
        personality.ask({mod, pins:{}, sources, lang:'ru'});
        merge(mod, lines, sources, c.chat, {}, 'ru', 20);
        return profile(mod,'char',c.chat);
    };
    const a = 'review: char | paranoid | support | m2,m4 | Основание | none';
    const b = 'review: char | obsessive_compulsive | support | m2,m4 | Пересмотр | none';
    assert.equal(revise([a]).parts.paranoid, 20);
    const p = revise([b]);
    assert.equal(p.parts.obsessive_compulsive,20);
    assert.equal(p.parts.paranoid,undefined);
    assert.equal(revise([a,b]).parts.neutral,100);
});

test('переход окна за 12 сцен сохраняет обобщение по оставшимся источникам', async () => {
    const mod = await play(5);
    for (let i=21; i<=30; i++) c.chat.push({is_user: !!(i%2), mes:'Реплика номер ' + i});
    const src = await gatherSources(30, 12, 20, { types:true });
    personality.ask({mod, pins:{}, sources:src, lang:'ru'});
    const lines = [21,23,25,27,29].map(i=>'choice: ' + src.turns.get('m' + i) + ' | user | m' + i +
        ' | visible | conflict | Реплика номер ' + i + ' | Основание | none | none');
    lines.push('pattern: user | m1,m17,m25,m29 | Обобщение по нескольким ходам | none');
    merge(mod, lines, src, c.chat, {}, 'ru', 30);
    const p = profile(mod, 'user', c.chat);
    assert.equal(p.scenes.length,12);
    assert.equal(p.pattern.refs.length,3);
    assert.equal(p.pattern.text,'Обобщение по нескольким ходам');
});
