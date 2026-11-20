// node --test tests/ — память пары, скрытая строка, промпты, перенос и откат свайпа без таверны
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTurn, createState, liveOpen, parseMemory, parseSections, similar, upgrade } from '../core/engine.js';
import { readTag, thinTags, thinTagsText, withoutTags } from '../core/tag.js';

const mem = text => parseMemory(parseSections(text));
const first = text => applyTurn(createState(), mem(text), { first: true, fullHash: 'h1' });
const next = (s, text, o = {}) => applyTurn(s, mem(text), o);

const START = `[NOW]
status: Знакомы
dynamic: Взаимный интерес
summary: Познакомились после спектакля, он проводил её до метро.
outlook: Если встретятся снова, интерес может перерасти в симпатию.
[/NOW]
[HIM]
feels: Любопытство, ему с ней легко
wants: Увидеть её снова
hides: none
feeling: любопытство и лёгкость | долгий разговор
[/HIM]
[HER]
shown: Ей было весело
[/HER]
[OPEN]
add: promise | him | прийти на её выставку в субботу
add: intent | him | купить ей цветы | private
[/OPEN]
[TRAITS]
add: him | weakness | серьёзные разговоры переводит в шутку | card
add: her | need | важна ясность | persona
[/TRAITS]
[FACTS]
fact: Познакомились после спектакля
[/FACTS]`;

test('секции: с закрывающими и без, мусор вокруг, звёздочки и маркеры', () => {
    const s = parseSections('Вот:\n```\n[NOW]\nstatus: Друзья\n- dynamic: тепло\n[/NOW]\n[TASTE]\n**likes**: смех\n```');
    assert.deepEqual(s.NOW, ['status: Друзья', 'dynamic: тепло']);
    assert.deepEqual(s.TASTE, ['likes: смех']);
    assert.deepEqual(parseSections('[NOW]\na: 1\n[HIM]\nb: 2').HIM, ['b: 2']);
});

test('первое чтение заполняет всё: id по порядку, тайное помечено, основание у черт', () => {
    const s = first(START);
    assert.equal(s.rel.status, 'Знакомы');
    assert.equal(s.him.feeling, 'любопытство и лёгкость');
    assert.equal(s.him.hides, '');                                   // none — не записываем
    assert.equal(s.her.shown, 'Ей было весело');
    assert.deepEqual(s.open.map(x => [x.id, x.kind, x.private]), [['t1', 'promise', false], ['t2', 'intent', true]]);
    assert.deepEqual(s.traits.map(x => [x.id, x.who, x.basis]), [['w1', 'him', 'card'], ['w2', 'her', 'persona']]);
    assert.equal(s.facts.length, 1);
    assert.equal(s.full.hash, 'h1');
    assert.ok(s.ready);
});

test('честность: её «unknown» — пусто; ничего не изменилось — поле прежнее', () => {
    let s = first(START);
    s = next(s, '[HER]\nshown: unknown\n[/HER]\n[HIM]\nwants: same\nfeels: —\n[/HIM]');
    assert.equal(s.her.shown, '');
    assert.equal(s.him.wants, 'Увидеть её снова');
    assert.equal(s.him.feels, 'Любопытство, ему с ней легко');
    assert.equal(s.rel.shift, 'steady');
});

test('намерение не становится событием само; закрывается только по id и один раз', () => {
    let s = first(START);
    s = next(s, '[OPEN]\nchanged: t2 | хочет подарить книгу, а не цветы\n[/OPEN]');
    const t2 = s.open.find(x => x.id === 't2');
    assert.equal(t2.end, '');                                        // изменилось, но всё ещё намерение
    assert.equal(t2.how, 'хочет подарить книгу, а не цветы');
    assert.equal(s.facts.length, 1);                                 // фактом не стало
    s = next(s, '[OPEN]\ndone: t9 | что-то\ndropped: t2 | забыл\n[/OPEN]');
    assert.ok(s.last.skipped.some(x => x.includes('t9')));
    assert.equal(s.open.find(x => x.id === 't2').end, 'dropped');
    s = next(s, '[OPEN]\ndone: t2 | всё-таки купил\n[/OPEN]');
    assert.ok(s.last.skipped.some(x => x.includes('уже закрыт')));
    assert.equal(s.open.find(x => x.id === 't2').end, 'dropped');
});

test('нарушенное обещание — факт и событие; «нарушить» намерение нельзя — оно просто не случилось', () => {
    let s = first(START);
    s = next(s, '[NOW]\nshift: apart\n[/NOW]\n[OPEN]\nbroken: t1 | не пришёл и не предупредил\nbroken: t2 | не купил\n[/OPEN]');
    assert.equal(s.open.find(x => x.id === 't1').end, 'broken');
    assert.equal(s.open.find(x => x.id === 't2').end, 'dropped');
    assert.ok(s.facts.some(f => f.text.startsWith('Нарушил обещание: прийти на её выставку')));
    assert.ok(s.last.changes.some(c => c.sign < 0));
    assert.equal(s.rel.shift, 'apart');
});

test('обида не закрывается одним «прости»: changed оставляет её открытой', () => {
    let s = first(START);
    s = next(s, '[OPEN]\nadd: grudge | her | обида из-за пропущенной выставки\n[/OPEN]');
    const id = s.open.find(x => x.kind === 'grudge').id;
    s = next(s, `[OPEN]\nchanged: ${id} | приняла извинение, но сказала «посмотрим»\n[/OPEN]`);
    const g = s.open.find(x => x.id === id);
    assert.equal(g.end, '');
    assert.equal(liveOpen(s, 1)[0].id, id);                          // обида — самое живое в заметке
});

test('повторы не копятся: тот же пункт и та же черта второй раз не добавляются', () => {
    let s = first(START);
    s = next(s, '[OPEN]\nadd: promise | him | прийти на выставку в субботу\n[/OPEN]\n[TRAITS]\nadd: him | weakness | серьёзные разговоры переводит в шутки | seen\n[/TRAITS]');
    assert.equal(s.open.length, 2);
    assert.equal(s.traits.length, 2);
    assert.ok(similar('купить ей цветы', 'Купить цветы ей'));
    assert.ok(!similar('купить ей цветы', 'прийти на выставку'));
    // догадка подтвердилась в сцене
    s = next(s, '[TRAITS]\nadd: him | weakness | обещает больше, чем может выполнить | guess\n[/TRAITS]');
    s = next(s, '[TRAITS]\nadd: him | weakness | обещает больше, чем может выполнить | seen\n[/TRAITS]');
    assert.equal(s.traits.filter(x => x.text.startsWith('обещает')).length, 1);
    assert.equal(s.traits.find(x => x.text.startsWith('обещает')).basis, 'seen');
});

test('черты меняются и уходят по id', () => {
    let s = first(START);
    s = next(s, '[TRAITS]\nchanged: w1 | начал говорить прямо, без шуток | seen\nremoved: w2 | теперь спокойно ждёт\n[/TRAITS]');
    assert.equal(s.traits.find(x => x.id === 'w1').text, 'начал говорить прямо, без шуток');
    assert.ok(!s.traits.some(x => x.id === 'w2'));
});

test('скрытая строка основной модели — свежее чувство; нездоровое называется прямо, без фильтра', () => {
    let s = first(START);
    s = next(s, '[HIM]\nfeeling: ревность | она смеялась с другим\n[/HIM]');
    assert.equal(s.him.feeling, 'ревность');
    s = next(s, '[HIM]\nfeeling: тревога | ссора\n[/HIM]', { tag: { feeling: 'хочет контролировать её', cause: 'поздно вернулась' } });
    assert.equal(s.him.feeling, 'хочет контролировать её');
});

test('свадьба — не конец, расставание — не возврат: память продолжается, реализм напоминает', async () => {
    const realism = (await import('../modules/psychology/index.js')).default;
    let s = first(START);
    s = next(s, '[NOW]\nstatus: Женаты\nshift: closer\n[/NOW]\n[FACTS]\nfact: Поженились\n[/FACTS]');
    s = next(s, '[OPEN]\nadd: plan | both | съездить к её родителям\n[/OPEN]');
    assert.equal(s.open.filter(x => !x.end).length, 3);
    assert.ok(realism.inject({ state: s }).includes('ordinary days'));
    s = next(s, '[NOW]\nstatus: Расстались\nshift: apart\n[/NOW]');
    const text = realism.inject({ state: s });
    assert.ok(text.includes('does not come back by itself') && !text.includes('ordinary days'));
    assert.equal(realism.inject({ state: createState() }), '');           // до первого чтения — ничего
});

test('перенос записи 0.3: стадия, шкалы словами, вехи — факты, «Вкус» — черты', () => {
    const old = {
        v: 2, ready: true, turn: 7, stage: 'together', close: 50, attr: 60, tension: 35, feeling: 'нежность', cause: 'утро',
        between: 'помирились после ссоры', milestones: { meeting: 1, confession: 5 }, events: [{ turn: 5, sign: 1, text: 'признался', why: 'давно хотел' }],
        last: { trend: 1 }, mods: { taste: { likes: ['смех'], dislikes: ['ложь'], never: ['измену'] }, realism: {} },
    };
    const s = upgrade(old);
    assert.equal(s.v, 3);
    assert.equal(s.rel.status, 'Встречаются');
    assert.equal(s.rel.dynamic, 'Доверяет ей, влюблён, обида');
    assert.equal(s.rel.summary, 'помирились после ссоры');
    assert.equal(s.rel.shift, 'closer');
    assert.deepEqual(s.facts.map(f => f.text), ['Познакомились', 'Признались в чувствах']);
    assert.deepEqual(s.traits.map(x => x.kind), ['value', 'trigger', 'boundary']);
    assert.equal(s.mods.taste, undefined);
    assert.equal(s.legacy.close, 50);
    assert.equal(upgrade(s), s);                                     // v3 не трогаем
    assert.equal(upgrade(null).v, 3);
});

test('откат свайпа: память берётся с ответа, который сейчас на экране', async () => {
    const chat = [];
    const meta = {};
    globalThis.SillyTavern = { getContext: () => ({ chat, chatMetadata: meta, extensionSettings: {}, saveChat() {} }) };
    const { putRecord, printOf, stateBefore, stateAfter } = await import('../core/store.js');
    const s0 = first(START);
    chat.push({ is_user: true, mes: 'привет' }, { is_user: false, mes: 'Ответ один', swipe_id: 0, extra: {} });
    putRecord(chat[1], printOf(chat[1].mes), s0);
    chat.push({ is_user: true, mes: 'суббота' }, { is_user: false, mes: 'Он забыл про выставку', swipe_id: 0, extra: {} });
    const broken = next(s0, '[OPEN]\nbroken: t1 | не пришёл\n[/OPEN]');
    putRecord(chat[3], printOf(chat[3].mes), broken);
    assert.equal(stateAfter(3).open.find(x => x.id === 't1').end, 'broken');
    // свайп: другой текст — записи нет, память — как до ответа
    chat[3].swipe_id = 1;
    chat[3].mes = 'Он пришёл с цветами';
    assert.equal(stateAfter(3).open.find(x => x.id === 't1').end, '');
    assert.equal(stateBefore(3).turn, s0.turn);
    const kept = next(stateBefore(3), '[OPEN]\ndone: t1 | пришёл с цветами\n[/OPEN]');
    putRecord(chat[3], printOf(chat[3].mes), kept);
    assert.equal(stateAfter(3).open.find(x => x.id === 't1').end, 'done');
    // вернулись на первый свайп — снова нарушено
    chat[3].swipe_id = 0;
    chat[3].mes = 'Он забыл про выставку';
    assert.equal(stateAfter(3).open.find(x => x.id === 't1').end, 'broken');
    // старая запись 0.3 на сообщении переносится при чтении
    chat[1].extra.amortentia[printOf(chat[1].mes)].state = { v: 2, ready: true, turn: 1, stage: 'met', close: 5, attr: 10, tension: 0, milestones: { meeting: 1 } };
    assert.equal(stateAfter(1).rel.status, 'Знакомы');
    delete globalThis.SillyTavern;
});

test('скрытая строка: чтение, текст без неё, особые пробелы', () => {
    assert.deepEqual(readTag('Текст ответа\n<!-- RL\u2002вина и нежность | пропустил выставку -->'), { feeling: 'вина и нежность', cause: 'пропустил выставку' });
    assert.equal(readTag('просто текст'), null);
    assert.equal(withoutTags('Он ушёл.<!-- RL a | b -->').trim(), 'Он ушёл.');
});

test('в промпте остаются две последние строки, системные не трогаем', () => {
    const msgs = [
        { role: 'assistant', content: 'a <!-- RL 1 -->' },
        { role: 'assistant', content: 'b <!-- RL 2 -->' },
        { role: 'assistant', content: 'c <!-- RL 3 -->' },
        { role: 'system', content: 'rule <!-- RL feeling | cause -->' },
    ];
    thinTags(msgs);
    assert.equal(msgs[0].content, 'a');
    assert.ok(msgs[1].content.includes('RL 2') && msgs[2].content.includes('RL 3') && msgs[3].content.includes('RL feeling'));
    const rule = 'RULE <!-- RL x | y -->';
    const out = thinTagsText(`a <!-- RL 1 --> b <!-- RL 2 --> c <!-- RL 3 --> ${rule}`, rule);
    assert.ok(!out.includes('RL 1') && out.includes('RL 2') && out.includes('RL 3') && out.endsWith(rule));
});

test('заметка для основной модели: по-английски обёртка, по делу, без чисел и с правилом инициативы', async () => {
    const { buildInject } = await import('../core/prompt.js');
    let s = first(START);
    s = next(s, '[OPEN]\nbroken: t1 | не пришёл\n[/OPEN]');
    const text = buildInject(s, 'Глеб', 'Вера');
    assert.ok(text.startsWith('[Глеб & Вера — private notes'));
    assert.ok(text.includes('Where things stand: Знакомы — Взаимный интерес.'));
    assert.ok(text.includes('intent: купить ей цветы (Вера doesn\'t know)'));
    assert.ok(text.includes('just settled, broken promise: прийти на её выставку в субботу — не пришёл'));
    assert.ok(text.includes('Sore spots: his — серьёзные разговоры переводит в шутку; hers — важна ясность.'));
    assert.ok(text.includes('He owes Вера nothing'));
    assert.ok(!/\d/.test(text.replace(/[\u0400-\u04FF][^\n]*/g, '')), 'без чисел');
    s.her.shown = '';
    assert.ok(buildInject(s, 'Глеб', 'Вера').includes('Вера, as she has shown it: unclear so far'));
    assert.equal(buildInject(createState(), 'A', 'B'), '');
});

test('задание помощнику: служебный текст по-английски; карточка целиком — только когда нужно', async () => {
    const { buildHelperMessages } = await import('../core/prompt.js');
    const s = first(START);
    const sources = { card: 'КАРТОЧКА', persona: 'ПЕРСОНА', lore: '', story: '[NEW] Вера: привет' };
    const [sys, user] = buildHelperMessages({ state: s, first: false, full: false, sources, char: 'Char', user: 'User' });
    assert.ok(!user.content.includes('КАРТОЧКА') && user.content.includes('Not repeated this time'));
    assert.ok(user.content.includes('t1 | promise | him |'));
    const service = (sys.content + user.content).replace(/<story>[\s\S]*?<\/memory>/, '');
    assert.ok(!/[а-яё]/i.test(service), service.match(/.{0,40}[а-яё].{0,40}/i)?.[0]);
    const [, full] = buildHelperMessages({ state: s, first: false, full: true, sources, char: 'Char', user: 'User' });
    assert.ok(full.content.includes('КАРТОЧКА') && full.content.includes('ПЕРСОНА'));
    const [, firstMsg] = buildHelperMessages({ state: createState(), first: true, sources, char: 'Char', user: 'User' });
    assert.ok(firstMsg.content.includes('КАРТОЧКА') && firstMsg.content.includes('First reading'));
});

test('журнал: ключи, ссылки, адреса, почта, пути, профили и имена вычищаются', async () => {
    const { scrub } = await import('../core/report.js');
    const dirty = [
        'request to https://api.example-router.net/v1/chat/completions failed, reason: connect ETIMEDOUT 10.20.30.40:443',
        'Authorization: Bearer abc.DEF-123_xyz', 'api_key=sk-proj-AbCdEf1234567890XyZ', 'key AIzaSyA1234567890abcdefghijKLMNOP',
        'профиль 00000000-1111-4222-8333-444444444444', 'token: "q9w8e7r6t5y4"', 'почта someone.test@example.com',
        'C:\\Users\\Someone\\SillyTavern', '/home/someone/st', 'сервер api.example-router.net и localhost:8000',
        'Мой профиль 1 ответил', 'Иван Петров обнял Олю; Иван сказал', 'антисептиком и хакера — обычные слова', 'модель google/gemini-3.8-flash',
    ].join('\n');
    const out = scrub(dirty, { names: [['Иван Петров', '{{char}}'], ['Иван', '{{char}}'], ['Петров', '{{char}}'], ['Оля', '{{user}}']], profiles: ['Мой профиль 1', 'Мой профиль', 'септ', 'хак'] });
    for (const bad of ['example-router', '10.20.30', 'abc.DEF', 'sk-proj', 'AIza', '00000000-1111', 'q9w8e7', 'someone.test', 'Someone', 'someone', 'localhost', 'Мой профиль', 'Иван', 'Петров']) {
        assert.ok(!out.includes(bad), `осталось: ${bad}\n${out}`);
    }
    assert.ok(out.includes('{{char}} обнял'));
    assert.ok(out.includes('антисептиком и хакера'), 'короткое название профиля внутри слов не трогаем');
    assert.ok(out.includes('google/gemini-3.8-flash'), 'название модели не трогаем');
});

test('журнал: устройство ответа помощника без его текста', async () => {
    const { shapeOf } = await import('../core/reader.js');
    const shape = shapeOf(parseSections('[NOW]\nstatus: Встречаются\nshift: closer\n[HIM]\nfeeling: нежность | поцелуй\n[OPEN]\nadd: promise | him | позвонить вечером\ndone: t3 | позвонил\n[TRAITS]\nchanged: w2 | стал прямее'));
    assert.ok(shape.includes('shift=closer') && shape.includes('+promise') && shape.includes('done=t3') && shape.includes('changed=w2'), shape);
    for (const text of ['Встречаются', 'нежность', 'позвонить', 'позвонил', 'прямее']) assert.ok(!shape.includes(text), text);
});

test('ответ «думающей» модели: заголовок с текстом в той же строке, номер в add, рассуждения между секциями', () => {
    const text = `[NOW] status: знакомые
Need not repeat dynamic root? Check wants: fine.
[HIM]
feeling: облегчение | пёс, а не мужчина
[OPEN]
add: t3 | intent | him | поговорить с Ольгой в понедельник | private
Wait add t3 kind intent him, private?
[TRAITS]
add: w7 | him | weakness | ревнует молча | seen`;
    const m = mem(text);
    assert.equal(m.now.status, 'знакомые');
    assert.equal(m.him.feeling, 'облегчение');
    assert.equal(m.open.length, 1);
    assert.deepEqual([m.open[0].kind, m.open[0].text, m.open[0].private], ['intent', 'поговорить с Ольгой в понедельник', true]);
    assert.equal(m.traits[0].text, 'ревнует молча');
});

test('журнал видит, что обновились поля, даже без новых пунктов', () => {
    let s = first(START);
    s = next(s, '[NOW]\nsummary: Гуляют в сквере с дочкой.\n[HIM]\nwants: Побыть с ними до отъезда.');
    assert.deepEqual(s.last.updated, ['что происходит', 'чего хочет']);
    assert.equal(s.last.changes.length, 0);
});

test('реализм: «по-мужски» — не «муж», «бывшие» — расстались', async () => {
    const realism = (await import('../modules/psychology/index.js')).default;
    const s = first(START);
    s.rel.status = 'знакомые, он ухаживает сдержанно'; s.rel.dynamic = 'он по-мужски ревнует';
    assert.ok(!realism.inject({ state: s }).includes('share a life'));
    s.rel.status = 'Женаты';
    assert.ok(realism.inject({ state: s }).includes('share a life'));
    s.rel.status = 'бывшие жених и невеста';
    assert.ok(realism.inject({ state: s }).includes('does not come back'));
});

// #region Психология 0.5 — сценарии из ТЗ (то, что проверяется без модели: разбор, память, заметка, правки)

const PSY_FIRST = [
    'attach: unknown | пока не видно, как он сближается | card | tentative',
    'conflict: на обвинения отвечает шуткой, потом замолкает | card | confirmed',
    'defenses: прячет обиду за юмором | card | confirmed',
    'triggers: упрёки, что работа ему важнее семьи | card | confirmed',
    'emotion: new | любовь | Вера | двадцать лет брака | active | shown | unknown',
];
async function psyStart() {
    const psy = (await import('../modules/psychology/index.js')).default;
    const s = first(START);
    const mod = psy.init();
    psy.apply({ state: s, mod, first: true, lines: PSY_FIRST });
    return { psy, s, mod };
}
const step = (psy, s, mod, lines, pins) => { s.turn += 1; return psy.apply({ state: s, mod, first: false, lines, pins }); };

test('психология: тип привязанности может быть «не определено», у пунктов портрета — основание и уверенность', async () => {
    const { psy, s, mod } = await psyStart();
    assert.equal(mod.portrait.attach.style, 'unknown');
    assert.equal(mod.portrait.attach.sure, 'tentative');
    assert.equal(mod.portrait.defenses.basis, 'card');
    const text = psy.inject({ state: s, mod });
    assert.ok(text.startsWith('[Psychological continuity for {{char}} — apply as context, not as scripted actions]'));
    assert.ok(!/leans|attachment/i.test(text), 'неизвестный тип в заметку не идёт');
    assert.ok(text.includes('Pattern: прячет обиду за юмором'));
    assert.ok(text.includes('Choose his actual words and actions from the scene'));
});

test('ТЗ 1 · любовь + злость: злость добавляется рядом, любовь не исчезает', async () => {
    const { psy, s, mod } = await psyStart();
    step(psy, s, mod, ['emotion: new | злость | Вера | обвинила его в равнодушии | arising | shown | если она признает, что он старался']);
    assert.deepEqual(mod.emotions.map(e => e.name), ['любовь', 'злость']);
    const text = psy.inject({ state: s, mod });
    assert.ok(text.includes('злость toward Вера — обвинила его в равнодушии (just arisen)'));
    assert.ok(text.includes('любовь toward Вера') && text.includes('These coexist.'));
});

test('ТЗ 2 и 9 · секрет без вины, знания: тайна — пункт ядра, психология хранит только «не установлено»', async () => {
    const { psy, s, mod } = await psyStart();
    step(psy, s, mod, ['unknown: его вина в истории с бывшей не установлена', 'unknown: Вера не знает всей истории с бывшей']);
    assert.equal(mod.emotions.length, 1, 'тайна не родила вину или тревогу');
    assert.ok(psy.inject({ state: s, mod }).includes('Not established / he does not know: его вина в истории с бывшей не установлена'));
    assert.ok(psy.ask({ first: false, mod }).includes('a secret is not guilt'));
    assert.ok(psy.ask({ first: false, mod }).includes('Facts the reader knows but {{char}} does not cannot drive his choices'));
    step(psy, s, mod, ['unknown: none']);
    assert.equal(mod.unknown.length, 0);
});

test('ТЗ 3 · усталость без вспышки: нагрузка — обстоятельство, а не приказ срываться', async () => {
    const { psy, s, mod } = await psyStart();
    step(psy, s, mod, ['load: вторые сутки без сна из-за ревизии | seen']);
    const text = psy.inject({ state: s, mod });
    assert.ok(text.includes('Load: вторые сутки без сна из-за ревизии. It changes what is easy for him, not one fixed reaction.'));
    assert.ok(!/less patience|irritab|snap/i.test(text));
    assert.ok(psy.ask({ first: false, mod }).includes('tiredness is not irritability'));
    step(psy, s, mod, ['load: none']);
    assert.equal(mod.load, null);
});

test('ТЗ 4 · извинение без мгновенного сброса: фаза меняется по содержанию, причина не теряется', async () => {
    const { psy, s, mod } = await psyStart();
    step(psy, s, mod, ['emotion: new | обида | Вера | упрёк в равнодушии | active | shown | признание, что упрёк был несправедлив']);
    const notes = step(psy, s, mod, ['emotion: e2 | обида | Вера | | easing | shown | ']);
    const hurt = mod.emotions.find(e => e.id === 'e2');
    assert.equal(hurt.phase, 'easing');
    assert.equal(hurt.cause, 'упрёк в равнодушии', 'пустая причина в ответе не стирает прежнюю');
    assert.equal(hurt.change, 'признание, что упрёк был несправедлив');
    assert.ok(notes.some(n => n.text === 'Обида: ослабевает (Вера)'));
    // и обратно — фазы не обязаны идти по порядку
    step(psy, s, mod, ['emotion: e2 | обида | Вера | она повторила упрёк | arising | shown | ']);
    assert.equal(mod.emotions.find(e => e.id === 'e2').phase, 'arising');
    assert.ok(psy.ask({ first: false, mod }).includes('An apology changes things by its content; it does not reset the conflict.'));
});

test('ТЗ 5 · уважительный отказ не равен отказу от человека — правило есть в задании', async () => {
    const { psy, mod } = await psyStart();
    assert.ok(psy.ask({ first: false, mod }).includes('A refusal of an act is not a refusal of the person'));
});

test('ТЗ 6 · план и противоречие: мотив — не план; решение живёт в [OPEN] и не превращается в поступок', async () => {
    const { psy, s, mod } = await psyStart();
    let core = next(s, '[OPEN]\nadd: intent | him | взять отгул в пятницу и побыть с семьёй\n[/OPEN]');
    const id = core.open.find(x => x.text.includes('отгул')).id;
    Object.assign(s, { open: core.open, turn: core.turn - 1 });
    step(psy, s, mod, [`motive: new | быть рядом с семьёй | срочная ревизия на работе | ${id}`]);
    assert.equal(mod.motives[0].open, id);
    assert.equal(core.open.find(x => x.id === id).end, '', 'намерение не стало сделанным');
    core = next(core, `[OPEN]\nchanged: ${id} | ревизию перенесли на пятницу — отгул под вопросом\n[/OPEN]`);
    const item = core.open.find(x => x.id === id);
    assert.equal(item.end, '');
    assert.ok(item.how.includes('под вопросом'));
    assert.ok(psy.inject({ state: s, mod }).includes(`Pulls: wants быть рядом с семьёй, but срочная ревизия на работе (${id})`));
    assert.ok(psy.ask({ first: false, mod }).includes('A motive is not a plan'));
});

test('ТЗ 8 · тихая сцена: «same» ничего не меняет и не порождает уведомлений', async () => {
    const { psy, s, mod } = await psyStart();
    const before = JSON.stringify(mod);
    const notes = step(psy, s, mod, ['emotion: same', 'trust: same', 'load: same', 'effect: none']);
    assert.equal(notes.length, 0);
    assert.equal(JSON.stringify(mod), before);
    assert.ok(psy.ask({ first: false, mod }).includes('do not invent drama'));
});

test('ТЗ 10 · время: ночь без событий не лечит — фазы двигает только ответ помощника', async () => {
    const { psy, s, mod } = await psyStart();
    step(psy, s, mod, ['emotion: new | обида | Вера | упрёк | active | shown | ']);
    s.turn += 5;                                            // прошли чтения без строк о ней
    psy.apply({ state: s, mod, first: false, lines: [] });
    assert.equal(mod.emotions.find(e => e.name === 'обида').phase, 'active');
    assert.ok(psy.ask({ first: false, mod }).includes('time alone does not heal'));
});

test('ТЗ 11 и 12 · ручная правка закреплена в чате: помощник не перезаписывает, свайп её не теряет', async () => {
    const chat = [];
    const meta = {};
    globalThis.SillyTavern = { getContext: () => ({ chat, chatMetadata: meta, extensionSettings: {}, saveChat() {} }) };
    const { putRecord, printOf, stateBefore, pinsOf } = await import('../core/store.js');
    const { psy, s, mod } = await psyStart();
    s.mods = { psychology: mod };
    chat.push({ is_user: true, mes: 'привет' }, { is_user: false, mes: 'Ответ один', swipe_id: 0, extra: {} });
    putRecord(chat[1], printOf(chat[1].mes), s);
    // игрок закрепил «чем защищается»
    const pins = pinsOf('psychology');
    const box = { querySelector: n => ({ value: { style: 'anxious', how: 'боится, что его оставят', defenses: 'уходит в работу', conflict: mod.portrait.conflict.text, needs: '', triggers: mod.portrait.triggers.text, soothe: '', contexts: '' }[n.match(/name="(\w+)"/)[1]] ?? '' }) };
    assert.ok(psy.action({ name: 'save', el: { closest: () => box }, mod, pins }));
    assert.equal(pins.portrait.defenses.text, 'уходит в работу');
    assert.equal(pins.portrait.attach.style, 'anxious');
    assert.equal(pins.portrait.conflict, undefined, 'не тронутые пункты не закрепляются');
    // следующее чтение пытается переписать — не выходит, но сомнение записано
    const st = stateBefore(2);
    const m2 = st.mods.psychology;
    st.turn += 1;
    const notes = psy.apply({ state: st, mod: m2, first: false, pins, lines: ['defenses: прячется за юмором | seen | confirmed', 'doubt: defenses | в этой сцене он отшутился, а не ушёл в работу'] });
    assert.equal(psy.inject({ state: st, mod: m2, pins }).includes('уходит в работу'), true);
    assert.ok(notes.some(n => n.type === 'psy-doubt'));
    // свайп: другой текст, записи нет — закрепление живёт в метаданных чата
    chat[1].swipe_id = 1; chat[1].mes = 'Другой ответ';
    assert.equal(stateBefore(2).mods.psychology, undefined);
    assert.equal(pinsOf('psychology').portrait.defenses.text, 'уходит в работу');
    // снять закрепление: текст остаётся выводом; вернуть автоанализ: ручной текст уходит
    psy.action({ name: 'unpin', el: { dataset: { key: 'defenses' } }, mod: m2, pins });
    assert.equal(pins.portrait.defenses, undefined);
    assert.equal(m2.portrait.defenses.text, 'уходит в работу');
    assert.equal(m2.portrait.defenses.sure, 'tentative');
    psy.action({ name: 'auto', el: { dataset: { key: 'attach' } }, mod: m2, pins });
    assert.equal(pins.portrait.attach, undefined);
    assert.notEqual(psy.panel({ state: st, mod: m2, pins }).html.includes('боится, что его оставят'), true);
});

test('ТЗ 14 · отключение: без модуля в заметке нет психологии, память отношений на месте', async () => {
    const { buildInject } = await import('../core/prompt.js');
    const { psy, s, mod } = await psyStart();
    const withPsy = buildInject(s, 'Глеб', 'Вера', [psy.inject({ state: s, mod })]);
    const without = buildInject(s, 'Глеб', 'Вера', []);
    assert.ok(withPsy.includes('Psychological continuity'));
    assert.ok(!without.includes('Psychological continuity') && without.includes('Where things stand: Знакомы'));
});

test('ТЗ 17 · сбой помощника: пустой или частичный ответ не портит память', async () => {
    const { missingOf } = await import('../core/reader.js');
    const { psy, s, mod } = await psyStart();
    const before = JSON.stringify(mod);
    psy.apply({ state: s, mod, first: false, lines: [] });
    assert.equal(JSON.stringify(mod), before);
    assert.deepEqual(missingOf(parseSections('[NOW]\nstatus: same\n[HIM]\n'), ['PSY']), ['PSY']);
    assert.deepEqual(missingOf(parseSections('[OPEN]\n'), []), ['NOW', 'HIM']);
    // строка без смысла не создаёт пустое чувство
    psy.apply({ state: s, mod, first: false, lines: ['emotion: new | | | | arising'] });
    assert.equal(mod.emotions.length, 1);
});

test('рамки непрерывности вместо сценария: заменяют список, в уведомление — влияние с причиной', async () => {
    const { psy, s, mod } = await psyStart();
    const notes = step(psy, s, mod, [
        'continuity: обида не снята — не играть ссору решённой',
        'continuity: про отгул он ещё ничего не решил',
        'effect: Глеб всё ещё задет упрёком, хотя хочет помириться | упрёк не обсудили',
    ]);
    assert.equal(notes[0].type, 'effect');
    assert.equal(notes[0].why, 'упрёк не обсудили');
    assert.ok(psy.inject({ state: s, mod }).includes('Continuity: обида не снята — не играть ссору решённой; про отгул он ещё ничего не решил.'));
    step(psy, s, mod, ['continuity: none']);
    assert.equal(mod.continuity.length, 0);
    assert.ok(psy.ask({ first: false, mod }).includes('Never prescribe lines, gestures or actions'));
});

test('старое состояние психологии (стадии, одно доверие, строки поведения) переносится', async () => {
    const { normalize } = await import('../modules/psychology/index.js');
    const mod = normalize({
        portrait: { attach: { style: 'fearful', how: 'тянется и ждёт её решения', basis: 'seen' }, conflict: { text: 'резко защищается', basis: 'guess' } },
        emotions: [{ id: 'e1', name: 'обида', about: 'на Веру', stage: 'fading', helps: 'признание' }],
        trust: { stage: 'rebuilding', why: 'после извинения' }, load: { level: 'heavy', what: 'бессонная ночь' },
        behave: [{ do: 'молчит', why: 'устал' }], helps: 'тишина', weighs: 'брат', seq: 1,
    });
    assert.deepEqual(mod.emotions[0], { id: 'e1', name: 'обида', at: 'на Веру', cause: '', phase: 'easing', basis: 'shown', change: 'признание', since: undefined, touched: undefined });
    assert.deepEqual(mod.trust, [{ topic: 'в целом', text: 'восстанавливается — после извинения', basis: 'inferred' }]);
    assert.deepEqual(mod.load, { text: 'бессонная ночь', basis: 'seen' });
    assert.equal(mod.portrait.conflict.basis, 'inference');
    assert.equal(mod.portrait.conflict.sure, 'tentative');
    assert.equal(mod.behave, undefined);
});

// #endregion

// #region Ядро 0.5: поля, повторное чтение, архив, отставание заметки

test('«none» очищает поле, «same» и пропуск — оставляют', () => {
    let s = first(START.replace('hides: none', 'hides: что боится показаться скучным'));
    assert.equal(s.him.hides, 'что боится показаться скучным');
    s = next(s, '[HIM]\nhides: same\nwants: —\n[/HIM]');
    assert.equal(s.him.hides, 'что боится показаться скучным');
    assert.equal(s.him.wants, 'Увидеть её снова');
    s = next(s, '[HIM]\nhides: none\n[/HIM]');
    assert.equal(s.him.hides, '');
    assert.ok(s.last.updated.includes('что скрывает'));
    s = next(s, '[NOW]\nstatus: none\n[/NOW]');
    assert.equal(s.rel.status, 'Знакомы', 'статус не стирается');
});

test('прочитан ли текст — по предложениям, а не по длине', async () => {
    globalThis.SillyTavern = { getContext: () => ({ chat: [], chatMetadata: {}, extensionSettings: {}, saveChat() {} }) };
    const { putRecord, printOf, isRead, sigOf, sameText } = await import('../core/store.js');
    const base = 'Он вошёл и снял пальто. Она молчала у окна. Он поставил чайник. Тишина затянулась. Наконец он сказал, что устал. Она кивнула и отвернулась. Он ушёл в кабинет.';
    const msg = { is_user: false, mes: base, swipe_id: 0, extra: {} };
    putRecord(msg, printOf(msg.mes), first(START));
    msg.mes = `${base} <img src="x.png">`;
    assert.ok(isRead(msg), 'картинка от другого расширения — тот же текст');
    msg.mes = base.replace('Тишина затянулась.', 'Тишина затянулась надолго.').replace('Он поставил чайник.', 'Он поставил на плиту старый чайник.');
    assert.ok(!isRead(msg), 'переписаны два предложения из семи — читать заново, хотя длина почти та же');
    msg.mes = `${base} Он вернулся с пледом. Она улыбнулась впервые за вечер.`;
    assert.ok(!isRead(msg), '«продолжить» добавил новое');
    assert.equal(sameText(sigOf(base), sigOf(base)), 1);
});

test('переполнение: старое уходит в архив, а не пропадает молча', () => {
    let s = first(START);
    const words = 'яблоко гитара самолёт картина велосипед телескоп рояль палатка маяк корабль библиотека сад камин лодка часы фонарь радио книга шахматы зонт пианино карта компас глобус свеча ковёр бинокль кресло шарф перчатки чемодан'.split(' ');
    const adds = words.map(w => `add: wish | him | купить ${w}`).join('\n');
    s = next(s, `[OPEN]\n${adds}\n[/OPEN]`);
    assert.equal(s.open.filter(x => !x.end).length, 30);
    assert.equal(s.archive.open.length, words.length + 2 - 30);
    assert.ok(s.last.skipped.some(x => x.startsWith('в архив (открытое)')));
    assert.ok(s.open.some(x => x.kind === 'promise'), 'обещание осталось в работе');
});

test('заметка честно говорит, что память отстаёт от чата', async () => {
    const { buildInject, staleLine } = await import('../core/prompt.js');
    const s = first(START);
    assert.equal(staleLine({}), '');
    assert.ok(buildInject(s, 'Сергей', 'Аня', [], { behind: 2 }).includes('Memory status: the last 2 replies are not analysed yet. Where these notes and the story differ, the story wins.'));
    assert.ok(staleLine({ busy: true }).includes('still being analysed'));
    assert.ok(!buildInject(s, 'Сергей', 'Аня', [], {}).includes('Memory status'));
});

// #endregion

test('время сюжета из Альманаха: словами, без точных часов', async () => {
    const { spanEn, timeNote } = await import('../core/clock.js');
    assert.equal(spanEn(600), 'most of a day, or a night');
    assert.equal(spanEn(3 * 1440), '3 days');
    assert.ok(timeNote(null, null).includes('not tracked'));
    assert.ok(timeNote(29000000, 29000000 - 600).includes('Since the previous reading: most of a day'));
});

// #region Думающая модель: подписи внутри значений, перепутанный порядок, OOC-комментаторы

test('психология: «toward:», «cause:», «against:» внутри значений убираются, фаза находится по слову', async () => {
    const { psy, s, mod } = await psyStart();
    step(psy, s, mod, [
        'emotion: new | влечение к ней | toward: toward: её близость, запах | cause: cause: она ест с его ложки | active | shown | would change: её холодность остудила бы',
        'emotion: new | вина | его ставят ей в пример | active | arising | inferred',
        'motive: new | близость с ней | against: страх быть навязчивым | none',
    ]);
    const [, attraction, guilt] = mod.emotions;
    assert.equal(attraction.at, 'её близость, запах');
    assert.equal(attraction.cause, 'она ест с его ложки');
    assert.equal(attraction.change, 'её холодность остудила бы');
    assert.equal(guilt.phase, 'active', 'первое слово фазы — фаза');
    assert.equal(guilt.cause, '', 'слово «arising» не стало причиной');
    assert.equal(mod.motives[0].against, 'страх быть навязчивым');
    const text = psy.inject({ state: s, mod });
    assert.ok(!/toward: |cause: |against: /.test(text));
    // память для помощника — без подписей, в порядке ответа
    assert.ok(psy.ask({ first: false, mod }).includes('emotion: e2 | влечение к ней | её близость, запах | она ест с его ложки | active | shown | её холодность остудила бы'));
});

test('психология: испорченное старое состояние чистится при чтении', async () => {
    const { normalize } = await import('../modules/psychology/index.js');
    const mod = normalize({ emotions: [{ id: 'e1', name: 'вина', at: 'toward: его ставят ей в пример', cause: 'active', phase: 'arising', basis: 'inferred' }], motives: [{ id: 'm1', want: 'близость', against: 'against: страх' }] });
    assert.equal(mod.emotions[0].at, 'его ставят ей в пример');
    assert.equal(mod.emotions[0].cause, '');
    assert.equal(mod.motives[0].against, 'страх');
});

test('история для помощника: зрители-комментаторы выброшены, обычный OOC помечен', async () => {
    const { storyText } = await import('../core/side.js');
    const t = storyText('Он поставил тарелку.\n[OOC|Nina|tease|Ой, девочки: футболочка!]\n[OOC: По лору ей 20 лет.\n1. Студентка]\nООС: окей, я учусь на геймдизайне\n[OOC|normal|СНЯТО!]');
    assert.ok(!/Nina|девочки|СНЯТО/.test(t));
    assert.ok(t.includes('(out of character: По лору ей 20 лет.'));
    assert.ok(t.includes('(out of character: окей, я учусь на геймдизайне)'));
    assert.ok(t.startsWith('Он поставил тарелку.'));
});

test('правила помощника: доверие — его к ней, тайный ник — тайна, без фирменных жестов', async () => {
    const { buildHelperMessages } = await import('../core/prompt.js');
    const psy = (await import('../modules/psychology/index.js')).default;
    const msgs = buildHelperMessages({ state: first(START), first: false, sources: { story: '' }, char: 'Марк', user: 'Лиза' });
    const task = msgs[1].content;
    assert.ok(task.includes('A hidden identity is a secret') && task.includes('anything Лиза does not connect to him'));
    assert.ok(task.includes('(out of character: …) are notes between the player and the writer, not events'));
    assert.ok(task.includes('not signature gestures'));
    assert.ok(psy.ask({ first: false, mod: psy.init() }).includes('Trust is how far HE trusts HER'));
});

test('журнал отладки не записывает список установленных расширений', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('../core/report.js', import.meta.url), 'utf8');
    assert.ok(!/extensionNames|disabledExtensions|manifest\.json/.test(src));
});

// #endregion
