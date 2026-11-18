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
    const realism = (await import('../modules/realism/index.js')).default;
    let s = first(START);
    s = next(s, '[NOW]\nstatus: Женаты\nshift: closer\n[/NOW]\n[FACTS]\nfact: Поженились\n[/FACTS]');
    s = next(s, '[OPEN]\nadd: plan | both | съездить к её родителям\n[/OPEN]');
    assert.equal(s.open.filter(x => !x.end).length, 3);
    assert.ok(realism.inject({ state: s }).includes('ordinary days'));
    s = next(s, '[NOW]\nstatus: Расстались\nshift: apart\n[/NOW]');
    const text = realism.inject({ state: s });
    assert.ok(text.includes('does not come back by itself') && !text.includes('ordinary days'));
    assert.ok(realism.inject({ state: createState() }).includes('People do not change'));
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
    const text = buildInject(s, 'Фома', 'Вера');
    assert.ok(text.startsWith('[Фома & Вера — private notes'));
    assert.ok(text.includes('Where things stand: Знакомы — Взаимный интерес.'));
    assert.ok(text.includes('intent: купить ей цветы (Вера doesn\'t know)'));
    assert.ok(text.includes('just settled, broken promise: прийти на её выставку в субботу — не пришёл'));
    assert.ok(text.includes('Sore spots: his — серьёзные разговоры переводит в шутку; hers — важна ясность.'));
    assert.ok(text.includes('He owes Вера nothing'));
    assert.ok(!/\d/.test(text.replace(/[\u0400-\u04FF][^\n]*/g, '')), 'без чисел');
    s.her.shown = '';
    assert.ok(buildInject(s, 'Фома', 'Вера').includes('Вера, as she has shown it: unclear so far'));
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
        'request to https://ru-api.rout.my/v1/chat/completions failed, reason: connect ETIMEDOUT 194.67.201.143:443',
        'Authorization: Bearer abc.DEF-123_xyz', 'api_key=sk-proj-AbCdEf1234567890XyZ', 'key AIzaSyA1234567890abcdefghijKLMNOP',
        'профиль 51ac71c0-2115-4262-9431-7661f2cb4c66', 'token: "q9w8e7r6t5y4"', 'почта nina.real@gmail.com',
        'C:\\Users\\Nastya\\SillyTavern', '/home/nastya/st', 'сервер api.rout.my и localhost:8000',
        'Новый роут флеш 3.8 ответил', 'Дамир Басаев обнял Нину; Дамир сказал', 'модель google/gemini-3.8-flash',
    ].join('\n');
    const out = scrub(dirty, { names: [['Дамир Басаев', '{{char}}'], ['Дамир', '{{char}}'], ['Басаев', '{{char}}'], ['Нина', '{{user}}']], profiles: ['Новый роут флеш 3.8', 'Новый роут'] });
    for (const bad of ['rout.my', '194.67', 'abc.DEF', 'sk-proj', 'AIza', '51ac71c0', 'q9w8e7', 'gmail', 'Nastya', 'nastya', 'localhost', 'Новый роут', 'Дамир', 'Басаев']) {
        assert.ok(!out.includes(bad), `осталось: ${bad}\n${out}`);
    }
    assert.ok(out.includes('{{char}} обнял'));
    assert.ok(out.includes('google/gemini-3.8-flash'), 'название модели не трогаем');
});

test('журнал: устройство ответа помощника без его текста', async () => {
    const { shapeOf } = await import('../core/reader.js');
    const shape = shapeOf(parseSections('[NOW]\nstatus: Встречаются\nshift: closer\n[HIM]\nfeeling: нежность | поцелуй\n[OPEN]\nadd: promise | him | позвонить вечером\ndone: t3 | позвонил\n[TRAITS]\nchanged: w2 | стал прямее'));
    assert.ok(shape.includes('shift=closer') && shape.includes('+promise') && shape.includes('done=t3') && shape.includes('changed=w2'), shape);
    for (const text of ['Встречаются', 'нежность', 'позвонить', 'позвонил', 'прямее']) assert.ok(!shape.includes(text), text);
});
