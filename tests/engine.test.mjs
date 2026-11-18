// node --test tests/engine.test.mjs — движок и скрытая строка без таверны
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTurn, conditions, createState, nextProgress, nextStage, parseCore, parseSections, weatherOf, zoneOf } from '../core/engine.js';
import { readTag, thinTags, thinTagsText, withoutTags } from '../core/tag.js';

const core = text => parseCore(parseSections(text).CORE);
const first = text => applyTurn(createState(), core(text), { first: true });

test('секции: с закрывающими и без, мусор вокруг, звёздочки и маркеры', () => {
    const s = parseSections('Вот:\n```\n[CORE]\nstage: friends\n- close: +2 | шутка\n[/CORE]\n[TASTE]\n**likes**: смех\n```');
    assert.deepEqual(s.CORE, ['stage: friends', 'close: +2 | шутка']);
    assert.deepEqual(s.TASTE, ['likes: смех']);
    assert.deepEqual(parseSections('[CORE]\na: 1\n[TASTE]\nb: 2').TASTE, ['b: 2']);
});

test('первое чтение: значения как есть, стадия любая, вехи нижних стадий пройдены', () => {
    const s = first('[CORE]\nstage: wed\nclose: 70 | давно вместе\nattr: 60\ntension: 10\nfeeling: нежность | утро');
    assert.equal(s.stage, 'wed');
    assert.equal(s.close, 70);
    for (const ms of ['meeting', 'first_date', 'confession', 'proposal', 'wedding']) assert.ok(s.milestones[ms] != null, ms);
    assert.equal(s.feeling, 'нежность');
    assert.deepEqual(s.path, [[70, 60]]);
});

test('сдвиг за ход режется потолком', () => {
    let s = first('[CORE]\nstage: met\nclose: 10\nattr: 5');
    s = applyTurn(s, core('[CORE]\nclose: +40 | чудесный вечер\nattr: +60'));
    assert.equal(s.close, 16);
    assert.equal(s.attr, 11);
    assert.equal(s.last.trend, 1);
    assert.equal(s.path.length, 2);
});

test('погода стихает сама', () => {
    let s = first('[CORE]\nstage: friends\nclose: 40\ntension: 30');
    s = applyTurn(s, core('[CORE]\nclose: 0'));
    assert.equal(s.tension, 27);
    assert.equal(weatherOf(s.tension).id, 'cloudy');
    assert.equal(weatherOf(70).id, 'tempest');
});

test('«Вместе» без признания нельзя; с признанием можно', () => {
    let s = first('[CORE]\nstage: courting\nclose: 60\nattr: 70');
    s = applyTurn(s, core('[CORE]\nstage: together\nclose: +1'));
    assert.equal(s.stage, 'courting');
    assert.deepEqual(s.last.blocked.missing, ['Признались в чувствах']);
    s = applyTurn(s, core('[CORE]\nstage: together\nmilestone: confession, first_kiss'));
    assert.equal(s.stage, 'together');
});

test('расставание → «Разошлись»; назад только после примирения', () => {
    let s = first('[CORE]\nstage: together\nclose: 50\nattr: 60');
    s = applyTurn(s, core('[CORE]\nclose: -12\ntension: +20\nmilestone: breakup'));
    assert.equal(s.stage, 'apart');
    assert.equal(nextStage(s).id, 'courting');
    assert.ok(conditions(s, 'courting').some(c => c.ms === 'reconcile' && !c.ok));
    assert.equal(applyTurn(s, core('[CORE]\nstage: courting')).stage, 'apart');
    s = applyTurn(s, core('[CORE]\nstage: courting\nmilestone: reconcile'));
    assert.equal(s.stage, 'courting');
});

test('вниз — по ступени за ход', () => {
    let s = first('[CORE]\nstage: friends\nclose: 40');
    s = applyTurn(s, core('[CORE]\nstage: unknown\nclose: -12'));
    assert.equal(s.stage, 'pals');
});

test('насколько близка следующая стадия', () => {
    const s = first('[CORE]\nstage: friends\nclose: 40\nattr: 15');
    assert.equal(nextStage(s).id, 'spark');
    const p = nextProgress(s);
    assert.ok(p > 0.5 && p < 1, String(p));
    assert.equal(zoneOf(40, 15), 'дружба');
    assert.equal(zoneOf(60, 70), 'любовь');
});

test('события и знаки', () => {
    const c = core('[CORE]\nevent: + | подарила книгу | он любит читать\nevent: - | перебила его\nevent: просто разговор');
    assert.deepEqual(c.events.map(e => e.sign), [1, -1, 0]);
    assert.equal(c.events[0].why, 'он любит читать');
});

test('цифровые и неразрывные пробелы → обычные', () => {
    assert.deepEqual(readTag('Текст ответа\n<!-- RL безумная любовь | попросила прощения -->'), { feeling: 'безумная любовь', cause: 'попросила прощения' });
    assert.equal(core('[CORE]\nfeeling: тепло и тревога').feeling, 'тепло и тревога');
});

test('скрытая строка: чтение, текст без неё', () => {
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

test('чтение раз в несколько ответов: потолок и затихание — на все ответы', () => {
    let s = first('[CORE]\nstage: met\nclose: 10\nattr: 5\ntension: 30');
    const three = applyTurn(s, core('[CORE]\nclose: +40\nattr: +5'), { span: 3 });
    assert.equal(three.close, 28);     // 10 + 6×3
    assert.equal(three.attr, 10);
    assert.equal(three.tension, 21);   // стихает 3×3
    assert.equal(three.last.span, 3);
    assert.equal(applyTurn(s, core('[CORE]\nclose: +100'), { span: 99 }).close, 70);   // не больше 10 ответов за раз
});

test('реализм: правила всегда, непройденные вехи — по паре', async () => {
    const realism = (await import('../modules/realism/index.js')).default;
    assert.ok(realism.inject({ state: createState() }).includes('Realistic relationship'));
    const s = first('[CORE]\nstage: courting\nclose: 30\nattr: 50\ntension: 40');
    const text = realism.inject({ state: s });
    assert.ok(text.includes('Not yet between them: a first kiss, confessing feelings, meeting each other\'s family'));
    assert.ok(text.includes('unresolved tension'));
    assert.ok(!text.includes('no romantic pull'));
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
    const shape = shapeOf(parseSections('[CORE]\nstage: courting\nclose: +4 | она призналась в любви\nfeeling: нежность | поцелуй\nevent: + | поцеловал её | давно хотел\nevent: - | ссора\nmilestone: first_kiss\n[TASTE]\nlikes: смех'));
    assert.ok(shape.includes('event×2') && shape.includes('close=+4') && shape.includes('milestone=first_kiss') && shape.includes('[TASTE] likes'));
    for (const text of ['призналась', 'нежность', 'поцеловал', 'ссора', 'смех']) assert.ok(!shape.includes(text), text);
});

test('вкус в скрытом блоке: без двойных точек, по три пункта', async () => {
    const taste = (await import('../modules/taste/index.js')).default;
    const text = taste.inject({ mod: { verdict: 'Идеально подходит.', likes: ['a', 'b', 'c', 'd'], dislikes: ['x.'], never: ['n1', 'n2', 'n3'] } });
    assert.ok(!text.includes('..'), text);
    assert.ok(text.includes('He likes in her: a; b; c.') && !text.includes('; d'));
    assert.ok(text.includes('Would not forgive: n1; n2.'));
    assert.equal(taste.ask({ state: { turn: 4 }, mod: { verdict: 'да' }, first: false }), '');
    assert.ok(taste.ask({ state: { turn: 6 }, mod: { verdict: 'да' }, first: false }).length > 0);
});

test('промпты на английском: в скрытом блоке и записи для помощника нет русских служебных слов', async () => {
    const { buildInject, buildHelperMessages } = await import('../core/prompt.js');
    const s = first('[CORE]\nstage: courting\nclose: 30\nattr: 50\ntension: 40');
    const inject = buildInject(s, 'Char', 'User');
    assert.ok(/Closeness: warm/.test(inject) && /pull toward User: falling in love/.test(inject), inject);
    const [sys, user] = buildHelperMessages({ state: s, first: false, sources: {}, char: 'Char', user: 'User' });
    const service = (sys.content + user.content).replace(/<card[\s\S]*?<\/story>/, '');
    assert.ok(!/[а-яё]/i.test(service), service.match(/.{0,40}[а-яё].{0,40}/i)?.[0]);
});

test('«помирились» — только после расставания, «разошлись» — только для пары', () => {
    let s = first('[CORE]\nstage: friends\nclose: 45\nattr: 35');
    s = applyTurn(s, core('[CORE]\nclose: +2\nmilestone: reconcile'));
    assert.equal(s.milestones.reconcile, undefined);
    s = applyTurn(s, core('[CORE]\nclose: -5\nmilestone: breakup'));
    assert.equal(s.milestones.breakup, undefined);
    assert.equal(s.stage, 'friends');
    let p = first('[CORE]\nstage: together\nclose: 60\nattr: 70');
    p = applyTurn(p, core('[CORE]\nclose: -12\nmilestone: breakup'));
    assert.equal(p.stage, 'apart');
    p = applyTurn(p, core('[CORE]\nclose: +3\nmilestone: reconcile'));
    assert.ok(p.milestones.reconcile > 0);
});

test('«между ними» читается; «собственничество» и «инстинкты» не попадают в чувство', async () => {
    const { isHumanNote } = await import('../core/engine.js');
    let s = first('[CORE]\nstage: friends\nclose: 45\nattr: 35\nfeeling: доверие и нежность | разговор\nbetween: договорились встретиться вечером');
    assert.equal(s.between, 'договорились встретиться вечером');
    s = applyTurn(s, core('[CORE]\nclose: +1\nfeeling: игривое собственничество | шутка'));
    assert.equal(s.feeling, 'доверие и нежность');                         // плохое не взяли — осталось прежнее
    s = applyTurn(s, core('[CORE]\nclose: +1\nfeeling: ревность | шутка про плавки'), );
    assert.equal(s.feeling, 'ревность');
    s = applyTurn(s, core('[CORE]\nclose: +1\nfeeling: тревога | ссора'), { tag: { feeling: 'хищный интерес', cause: 'взгляд' } });
    assert.equal(s.feeling, 'тревога');                                     // скрытая строка плохая — берём помощника
    assert.ok(isHumanNote('Тепло и благодарность') && !isHumanNote('Она моя') && !isHumanNote('Он считает её своей'));
});
