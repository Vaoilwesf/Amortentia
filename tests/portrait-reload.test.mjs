import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorOf, printOf, sourceLocator, stateNow, recordOf, putRecord } from '../core/store.js';
import { createState } from '../core/engine.js';
import { gatherSources, storyText } from '../core/side.js';
import { onReadDone, readReply } from '../core/reader.js';
import { checkLanguage } from '../core/language.js';
import { register } from '../core/modules.js';
import { settings } from '../core/settings.js';
import { init, merge, profile, keyOf } from '../modules/personality/model.js';
import personality, { contextFor } from '../modules/personality/index.js';
import { windowHtml } from '../ui/view.js';

const c = { chatMetadata: {}, characters: [{ avatar: 'test.png' }], characterId: 0, name1: 'А', name2: 'Б',
    extensionSettings: {}, getCurrentChatId: () => 'test', chat: [] };
globalThis.SillyTavern = { getContext: () => c };
register(personality);
settings().modules.personality = true;
const summary = { is_system: true, extra: { type: 'narrator' }, mes: 'Конспект' };

test('старый снимок из 7 эпизодов после двух вставок, скрытия истории и перезагрузки', () => {
    // Only structural counts and positions. No user text or hashes from the report.
    const chat = Array.from({ length: 43 }, (_, i) => ({ mes: 'message ' + i, is_system: i <= 22 }));
    chat[1] = chat[23] = summary;
    const mod = init();
    for (const [bots, users] of [[[2,2,4],[3]], [[6],[5]], [[8],[7]], [[12,14],[9,11]], [[],[18]], [[],[20]], [[37],[24,34,36]]]) {
        const choices = [];
        for (const [actor, refs] of [['char', bots], ['user', users]]) {
            for (const index of refs) {
                const i = index + Number(index <= 14 || index >= 23);
                chat[i].is_user = actor === 'user';
                choices.push({ id: 'm' + index, actor, index, print: printOf(chat[i].mes), swipe: 0,
                    text: 'Наблюдение', context: 'conflict', signals: [] });
            }
        }
        mod.scenes.push({ id: ++mod.seq, choices });
    }
    const state = createState();
    state.ready = true;
    state.mods.personality = mod;
    putRecord(chat[38], printOf(chat[38].mes), state);
    c.chat = JSON.parse(JSON.stringify(chat));
    const restored = stateNow();
    const profiles = ['char','user'].map(a => profile(restored.mods.personality, a, c.chat));
    assert.deepEqual(profiles.map(p => p.scenes.length), [5,7]);
    assert.deepEqual(profiles.map(p => p.scenes.flatMap(e => e.choices).length), [8,10]);
    const moved = profiles[0].scenes.at(-1).choices[0];
    assert.equal(moved.id, 'm38');
    assert.equal(keyOf(moved), keyOf(mod.scenes.at(-1).choices[0]));
    const pins = { excluded: { [keyOf(moved)]: true } };
    assert.equal(profile(mod, 'char', c.chat, pins).scenes.length, 4);
    const html = windowHtml(restored, { lang: 'ru' }, { char: { name: 'Б' }, user: { name: 'А' } });
    assert.equal((html.match(/class="amt-ring"/g) || []).length, 1);
    assert.ok(html.indexOf('Психологический портрет') > html.indexOf('Что между ними сейчас'));
    assert.ok(html.indexOf('Психологический портрет') < html.indexOf('Черты и уязвимости'));
    assert.match(html, /data-am-source="38"/);
    assert.doesNotMatch(html, /Последний выбор/);
    c.chat[38].swipe_id = 1;
    assert.equal(profile(mod, 'char', c.chat).scenes.length, 4);
});

test('не привязываем к дублю, другому автору, удалённому сообщению или рассказчику', () => {
    const m = { mes: 'Повторённый текст', send_date: 'today' };
    const x = anchorOf(m, 0);
    const chat = [summary, { ...m, send_date: 'yesterday' }, { ...m }, { ...m, is_user: true }];
    assert.equal(sourceLocator(chat)(x), 2);
    assert.equal(sourceLocator(chat)({ ...x, stamp: '' }), -1);
    chat.splice(2, 1);
    assert.equal(sourceLocator(chat)(x), -1);
});

test('восемь полей и нестандартный контекст, общий вывод по двум репликам без назначения типа', async () => {
    c.chat = [{ mes: 'Приветствие' }, { is_user: true, mes: 'первый выбор' }, { mes: 'другая сторона' }, { is_user: true, mes: 'второй выбор' }];
    const src = await gatherSources(3, 10, null, { types: true });
    const mod = init(), pins = {};
    const lines = [
        'scene: s1 | new | m1 | m3',
        'choice: s1 | user | m1 | visible | personal | первый выбор | первое наблюдение | none',
        'choice: s1 | user | m3 | visible | второй выбор | второе наблюдение | none | none',
        'pattern: user | m1,m3 | Уточняет границы в ходе разговора. | В другой ситуации это пока не проверено.',
        'pattern: char | m1,m3 | Не должно появиться. | none',
    ];
    assert.equal(merge(mod, lines, src, c.chat, pins, 'ru', 3), 2);
    const get = () => profile(mod, 'user', c.chat, pins);
    assert.equal(get().scenes.length, 1);
    assert.equal(get().styles.length, 0);
    assert.ok(get().pattern);
    assert.ok(!mod.patterns.char);
    assert.deepEqual(checkLanguage({ TYPES: ['pattern: char | m1,m3 | wrong language | none'] }, 'ru').wrong, ['TYPES.pattern']);
    c.chat.unshift(summary);
    assert.ok(get().pattern);
    const prompt = personality.ask({ mod, pins, sources: src, lang: 'ru' });
    assert.match(prompt, /Уточняет границы/);
    assert.match(prompt, /"m4","visible"/);
    pins.excluded = { [keyOf(get().scenes[0].choices[0])]: true };
    assert.ok(!get().pattern);
    assert.doesNotMatch(personality.ask({ mod, pins, sources: src, lang: 'ru' }), /Уточняет границы/);
});

test('за кулисами и служебные черновики удаляются до обрезки', async () => {
    const raw = '<backstage>' + 'черновик '.repeat(1300) + '</backstage>Реальная реплика';
    assert.equal(storyText(raw), 'Реальная реплика');
    c.chat = [{ mes: 'Приветствие' }, { is_user: true, mes: 'текст' }, { mes: raw }];
    const s = await gatherSources(2, 10, 0, { types: true });
    assert.equal(s.evidence.get('m2').body, 'Реальная реплика');
    assert.equal(s.evidence.get('m2').print, printOf(raw));
    assert.doesNotMatch(s.story, /черновик/);
});

test('окно расчёта ограничено, три последние сцены подробнее, исключения не исчезают при переносе', () => {
    const mod = init();
    c.chat = [{ mes: 'Приветствие' }];
    for (let i = 1; i <= 40; i++) {
        const body = 'Реплика ' + i, id = 'm' + i;
        c.chat.push({ mes: body });
        const source = { ...anchorOf(c.chat[i], i), id, body, fresh: true, eligible: true };
        const src = { evidence: new Map([[id, source]]) };
        merge(mod, ['scene: s1 | new | ' + id + ' | ' + id,
            'choice: s1 | char | ' + id + ' | visible | ordinary | Реплика | Описание ' + i + ' | мотив | контекст'],
        src, c.chat, {}, 'ru', i);
    }
    assert.equal(mod.scenes.length, 14);
    const p = profile(mod, 'char', c.chat), packed = contextFor(p);
    assert.equal(p.scenes.length, 12);
    assert.equal(packed.earlier.length, 9);
    assert.equal(packed.recent.length, 3);
    assert.equal(p.scenes[0].choices[0].alternative, undefined);
    assert.equal(p.scenes.at(-1).choices[0].alternative, 'контекст');
});

test('перенос при активном запросе и повторное чтение с пустой секцией не стирают портрет', {timeout: 3000}, async () => {
    c.chatMetadata = {};
    c.chat = [{ mes: 'Приветствие' }, { is_user: true, mes: 'первый выбор' }, { mes: 'второй выбор', send_date: 'today' }];
    settings().profile = 'fake';
    let calls = 0;
    c.ConnectionManagerRequestService = {
        getSupportedProfiles: () => [{ id: 'fake' }],
        sendRequest: async () => {
            const base = '[NOW]\nstatus: Знакомы\n[HIM]\nfeeling: радость | встреча\n';
            if (++calls > 1) return base;
            c.chat = [summary, ...structuredClone(c.chat)];
            return base + '[TYPES]\nscene: s1 | new | m1 | m2\nchoice: s1 | char | m2 | visible | other | второй выбор | Договаривается о встрече. | none | none\n[/TYPES]';
        },
    };
    const callbacks = [];
    onReadDone(res => callbacks.shift()?.(res));
    const read = index => new Promise(resolve => { callbacks.push(resolve); readReply(index, { again: true }); });
    const result = await read(2);
    assert.equal(result.index, 3);
    assert.equal(recordOf(c.chat[2]), null);
    assert.equal(profile(stateNow().mods.personality, 'char', c.chat).scenes.length, 1);
    await read(3);
    assert.equal(calls, 2);
    assert.equal(profile(stateNow().mods.personality, 'char', c.chat).scenes.length, 1);
});
