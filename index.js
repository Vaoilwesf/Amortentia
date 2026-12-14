/*
 * Amortentia (Амортенция) — отношения {{char}} и {{user}}.
 * Здесь только события таверны и сборка: логика — в core/, вид — в ui/, модули — в modules/.
 *
 * Как работает:
 *  1. Основная модель получает скрытую заметку из памяти пары и правило скрытой строки
 *     <!-- RL чувство | причина --> в конце ответа (строка остаётся в сообщении, в чате её не видно).
 *  2. Пришёл ответ → помощник (свой профиль) читает историю и память → движок сливает изменения и секции модулей.
 *  3. Запись ложится на ответ по отпечатку текста → инфоблок, окно и следующий скрытый блок берут её оттуда.
 */
import { ID, PROMPT_RULE, PROMPT_STATE, TITLE, VERSION, ctx, shortName } from './core/const.js';
import { catchErrors, log, journalScope, forgetChatLog, renameChatLog } from './core/log.js';
import { isActive, onSettings, settings } from './core/settings.js';
import { activeModules, allModules, call, modState, register } from './core/modules.js';
import { buildInject, lastPrompts, names, rememberPrompts } from './core/prompt.js';
import { tagOk } from './core/language.js';
import { readTag, tagRule, thinTags, thinTagsText } from './core/tag.js';
import { failureOf, onReading, readReply, readingNow, repliesLeft, stopReading } from './core/reader.js';
import { directActive } from './core/side.js';
import { printOf, isOpening, isRead, lastBotIndex, lastReadBefore, pinsOf, recordOf, repliesSince, saveChat, stateAfter, stateBefore, stateNow } from './core/store.js';
import { dropBlock, drawBlock, holdBlock, setBlockSource, watchChat } from './ui/block.js';
import { mountDrawer } from './ui/settings.js';
import { openWindow, refreshWindow, setWindowSource } from './ui/window.js';
import { restyleToasts } from './ui/notify.js';
import { watchInfluence } from './ui/influence.js';

import personality from './modules/personality/index.js';
import psychology from './modules/psychology/index.js';

// Модули: новый модуль — импорт и строка здесь (порядок — как в меню и в скрытом блоке)
register(psychology);
register(personality);
let pendingCue = null;

const IN_CHAT = 1;
const AS_SYSTEM = 0;
const STATE_DEPTH = 3;      // блок «что между ними» — чуть выше последних сообщений
const RULE_DEPTH = 0;       // правило скрытой строки — в самом конце: так его выполняют надёжнее

let genState = null;        // свайп и перегенерация пишут ответ заново — модель получает отношения ДО него
let generating = false;
let catchUp = false;         // чат перезагрузили во время ответа — дочитать, когда основная модель допишет

/** Таверна сейчас пишет ответ (кнопка «стоп» видна) — флаг generating сбрасывается при смене чата, а это нет */
function tavernBusy() {
    const st = document.getElementById('mes_stop');
    return !!st && getComputedStyle(st).display !== 'none';
}

/** Обрывок: начало уже есть в предыдущем сообщении, а сам он короче — копия, оставшаяся от перезагрузки чата посреди ответа */
function brokenCopy(i) {
    const chat = ctx().chat || [];
    const msg = chat[i]; const prev = chat[i - 1];
    if (!msg || !prev) return false;
    const a = (msg.mes || '').trim(); const b = (prev.mes || '').trim();
    return a.length >= 40 && a.length < b.length && b.startsWith(a.slice(0, 120));
}

function catchUpRead() {
    catchUp = false;
    if (!isActive() || generating || tavernBusy()) { if (isActive()) catchUp = true; return; }
    const i = lastBotIndex();
    const msg = ctx().chat?.[i];
    if (i < 0 || !msg || isRead(msg)) return;
    if (brokenCopy(i)) {
        log.warn(`ответ #${i} — обрывок предыдущего сообщения, не читаю`, 'чтение',
            'Чат перезагрузили, пока основная модель писала ответ (так делают расширения, которые вставляют конспекты). Удалите обрывок и проверьте сообщение перед ним, затем перегенерируйте ответ.');
        return;
    }
    readReply(i);        // сам проверит, пора ли
}

// #region Промпт основной модели


function rule() {
    const c = ctx();
    const lang = settings().lang;
    const previous = readTag(c.chat?.[lastBotIndex()]?.mes);
    return tagRule(shortName(c.name2), shortName(c.name1), lang, !tagOk(previous, lang));
}

function inject() {
    const c = ctx();
    if (!isActive()) {
        c.setExtensionPrompt(PROMPT_STATE, '', IN_CHAT, STATE_DEPTH, false, AS_SYSTEM);
        c.setExtensionPrompt(PROMPT_RULE, '', IN_CHAT, RULE_DEPTH, false, AS_SYSTEM);
        rememberPrompts('', '');
        return;
    }
    const state = genState ?? stateNow();
    const [cn, un] = [shortName(c.name2), shortName(c.name1)];
    const stale = staleness();
    let cue = '';
    const modLines = activeModules().map(m => {
        const line = call(m, 'inject', { state, stale, mod: modState(state, m), pins: pinsOf(m.id) }, '');
        if (line && m.id === 'personality') cue = state.mods.personality.cue.code;
        return names(line || '', cn, un);
    });
    // scan = false: лорбук не срабатывает на наши слова
    const text = buildInject(state, cn, un, modLines, stale), tagText = rule();
    c.setExtensionPrompt(PROMPT_STATE, text, IN_CHAT, STATE_DEPTH, false, AS_SYSTEM);
    c.setExtensionPrompt(PROMPT_RULE, tagText, IN_CHAT, RULE_DEPTH, false, AS_SYSTEM);
    rememberPrompts(text, tagText);
    return cue;
}

/**
 * Насколько память отстаёт от чата: сколько ответов с прошлого чтения ещё не разобрано и идёт ли чтение сейчас.
 * Ответ, который сейчас переписывают (свайп, перегенерация), не считается.
 */
function staleness() {
    const chat = ctx().chat || [];
    let upto = chat.length - 1;
    if (genState) upto = lastBotIndex() - 1;
    while (upto >= 0 && (chat[upto]?.is_user || chat[upto]?.is_system)) upto--;
    const behind = upto >= 0 && !isOpening(upto) && !isRead(chat[upto]) ? repliesSince(upto) : 0;
    const busy = readingNow() !== null && !genState;
    return { behind, busy };
}

/** Старые скрытые строки из истории промпта убираем, две последние оставляем как образец */
function onChatPrompt(data) {
    if (directActive() || !isActive() || !Array.isArray(data?.chat)) return;
    thinTags(data.chat);
}
function onTextPrompt(data) {
    if (directActive() || !isActive() || typeof data?.prompt !== 'string') return;
    data.prompt = thinTagsText(data.prompt, rule());
}

// #endregion

// #region Что показывать

function viewAt(index) {
    if (!isActive()) return null;
    const msg = ctx().chat?.[index];
    if (!msg || isOpening(index)) return null;          // у приветствия строки нет
    const rec = recordOf(msg);
    const state = rec ? stateAfter(index) : stateBefore(index);
    return {
        state,
        st: {
            reading: readingNow() === index,
            error: failureOf(index),
            unread: !rec && state.ready,
            next: rec ? 0 : repliesLeft(index),          // между чтениями: сколько ответов до следующего
            lang: settings().lang,
            live: rec ? null : readTag(msg.mes, settings().lang),   // свежее чувство из скрытой строки — бесплатно, без помощника
            char: ctx().name2,
        },
    };
}

function viewForWindow() {
    if (!isActive()) return null;
    const i = lastBotIndex();
    return i >= 0 && !isOpening(i) ? viewAt(i) : { state: stateNow(), st: { char: ctx().name2, opening: true, lang: settings().lang } };
}

let renderTimer = null;
function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderAll, 60);
}
function renderAll() {
    if (!isActive() || !settings().showBlock) dropBlock();
    else drawBlock(lastBotIndex());
    refreshWindow();
}

// #endregion

// #region Кнопки инфоблока и окна

function onClick(e) {
    const btn = e.target.closest('[data-rl-act]');
    if (!btn || !btn.closest('.rl-root')) return;
    e.preventDefault();
    e.stopPropagation();
    const act = btn.dataset.rlAct;
    if (act === 'open') openWindow();
    else if (act === 'reread') { const i = lastBotIndex(); if (i >= 0) readReply(i, { again: true }); }
    else if (act.includes(':')) {
        // кнопки модулей: "<id модуля>:<действие>"
        const [id, name] = act.split(':');
        const m = allModules().find(x => x.id === id);
        // правка относится к последней прочитанной записи (последний ответ может быть ещё не прочитан)
        const i = lastBotIndex();
        const rec = recordOf(ctx().chat?.[i]) || recordOf(ctx().chat?.[lastReadBefore(i)]);
        if (!m || !rec) return;
        const pins = pinsOf(m.id);
        if (call(m, 'action', { name, el: btn, state: rec.state, mod: modState(rec.state, m), pins }, false)) {
            const WHAT = { save: 'портрет поправлен и закреплён', unpin: 'закрепление снято', auto: 'возвращён автоанализ', reset: 'все ручные правки сняты' };
            log.event(`${m.title}: ${WHAT[name] || name}${btn.dataset.key ? ` (${btn.dataset.key})` : ''}`, m.title.toLowerCase(), JSON.stringify(pins, null, 1));
            saveChat(); inject(); renderAll();
        }
    }
}
function onKey(e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.rl-root [role="button"][data-rl-act]')) onClick(e);
}

// #endregion

// #region События таверны

function onGenerationAfterCommands(type, params, dryRun) {
    if (dryRun || type === 'quiet' || directActive() || !isActive()) return;
    generating = true;
    holdBlock(true);
    const chat = ctx().chat || [];
    const last = chat.length - 1;
    genState = ['swipe', 'regenerate', 'continue'].includes(type) && chat[last] && !chat[last].is_user ? stateBefore(last) : null;
    const code = inject();
    pendingCue = code ? { code, chat: ctx().getCurrentChatId?.() ?? chat } : null;
    noteSent(type);
}

/** В журнал: что ушло основной модели перед этим ответом — так видно, что расширение участвует в каждом ответе */
function noteSent(type) {
    const { state: text } = lastPrompts();
    const state = genState ?? stateNow();
    const why = { swipe: 'свайп', regenerate: 'перегенерация', continue: 'продолжение' }[type] || 'новый ответ';
    if (!text) { log.info(`${why}: заметки нет — память ещё не прочитана, ушло только правило скрытой строки`, 'заметка'); return; }
    const open = state.open?.filter(x => !x.end).length || 0;
    const mods = activeModules().map(m => m.title);
    const parts = [state.rel?.status ? 'отношения' : '', state.him?.feels || state.him?.feeling ? 'его чувства' : '', state.her?.shown ? 'что показала она' : '',
        open ? `открытых пунктов ${Math.min(open, 4)}` : '', mods.length ? `модули: ${mods.join(', ')}` : ''].filter(Boolean);
    log.info(`${why}: заметка ушла основной модели · ${text.length} знаков${parts.length ? ` · ${parts.join(' · ')}` : ''}`, 'заметка', text);
}

function onGenerationEnded() {
    if (catchUp) setTimeout(catchUpRead, 1500);
    if (!generating) return;
    generating = false;
    pendingCue = null;
    genState = null;
    holdBlock(false);
    inject();
    scheduleRender();
}

function onMessageReceived(index) {
    if (!isActive()) return;
    log.event(`пришёл ответ #${index}`, 'событие');
    const msg = ctx().chat?.[index];
    if (msg?.is_user) {
        // Таверна дописала ответ не в то сообщение: чат перезагрузили, пока шёл ответ
        log.warn(`ответ пришёл в #${index}, а там сообщение собеседницы — чат перезагрузили посреди ответа`, 'событие',
            'Проверьте последние сообщения: текст ответа мог заменить её сообщение, а в конце остаться обрывок. Восстановите её сообщение и перегенерируйте ответ.');
        catchUpRead();
    } else {
        if (msg && !msg.is_system && pendingCue?.chat === (ctx().getCurrentChatId?.() ?? ctx().chat)) {
            msg.extra ??= {};
            msg.extra.amortentiaCue ??= {};
            msg.extra.amortentiaCue[(msg.swipe_id ?? 0) + ':' + printOf(msg.mes)] = pendingCue.code;
            pendingCue = null;
        }
        readReply(index);
    }
    scheduleRender();
}

function onMessageEdited(index) {
    if (!isActive()) return;
    log.event(`сообщение #${index} отредактировано`, 'событие');
    const msg = ctx().chat?.[index];
    if (index === lastBotIndex() && msg && !isRead(msg)) readReply(index);
    inject();
    scheduleRender();
}

/** Чат открыли или перезагрузили (другие расширения перезагружают его, вставляя конспекты): прерванное чтение — догнать */
let chatSeen = null;
function onChatChanged() {
    const id = journalScope();
    // тот же чат перезагрузили (Mnema вставила конспект и т. п.): идущее чтение не обрываем — оно сверит текст само
    const reload = id != null && id === chatSeen;
    chatSeen = id;
    if (isActive()) log.event(reload ? 'чат перезагружен (другим расширением или вручную)' : `открыт чат: ${shortName(ctx().name2)}`, 'событие');
    onChanged({ keepReading: reload });
    setTimeout(catchUpRead, 1500);
}

function onChanged({ keepReading = false } = {}) {
    if (!keepReading) { stopReading(); pendingCue = null; }
    genState = null;
    if (generating) { generating = false; holdBlock(false); }
    inject();
    scheduleRender();
}

// #endregion

// #region Палочка и команда

function mountWand() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu) { setTimeout(mountWand, 500); return; }
    if (document.getElementById(`${ID}-wand`)) return;
    const box = document.createElement('div');
    box.className = 'extension_container interactable';
    box.innerHTML = `<div id="${ID}-wand" class="list-group-item flex-container flexGap5 interactable" tabindex="0" role="listitem" title="Отношения персонажа и тебя">
        <div class="fa-solid fa-heart-pulse extensionsMenuExtensionButton"></div><span>${TITLE}</span></div>`;
    menu.append(box);
    box.firstElementChild.addEventListener('click', () => openWindow());
}

function registerCommand() {
    try {
        const { SlashCommandParser, SlashCommand } = ctx();
        SlashCommandParser.addCommandObject(SlashCommand.fromProps({
            name: 'rl',
            aliases: ['amortentia'],
            callback: async () => { await openWindow(); return ''; },
            helpString: 'Открыть окно Амортенции: отношения персонажа и тебя.',
        }));
    } catch (e) { log.warn(`команда /rl не зарегистрирована: ${e.message}`); }
}

// #endregion

function init() {
    catchErrors();
    settings();
    setBlockSource(viewAt);
    setWindowSource(viewForWindow);
    mountDrawer(() => openWindow());
    mountWand();
    registerCommand();
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);

    const { eventSource, eventTypes: E } = ctx();
    const on = (evt, fn) => { if (evt) eventSource.on(evt, fn); };
    on(E.GENERATION_AFTER_COMMANDS, onGenerationAfterCommands);
    on(E.GENERATION_ENDED, onGenerationEnded);
    on(E.GENERATION_STOPPED, onGenerationEnded);
    on(E.MESSAGE_RECEIVED, onMessageReceived);
    on(E.MESSAGE_EDITED, onMessageEdited);
    on(E.MESSAGE_SWIPED, index => { if (isActive()) log.event(`свайп ответа #${index}: память берётся с того варианта, что на экране`, 'событие'); onChanged(); });
    on(E.MESSAGE_DELETED, () => { if (isActive()) log.event('сообщение удалено: память откатилась к последнему оставшемуся прочитанному ответу', 'событие'); onChanged(); });
    on(E.CHAT_CHANGED, onChatChanged);
    on(E.CHAT_DELETED, forgetChatLog);
    on(E.CHAT_RENAMED, renameChatLog);
    on(E.CHAT_COMPLETION_PROMPT_READY, onChatPrompt);
    on(E.GENERATE_AFTER_COMBINE_PROMPTS, onTextPrompt);
    for (const evt of [E.CHARACTER_MESSAGE_RENDERED, E.USER_MESSAGE_RENDERED, E.MESSAGE_UPDATED, E.MORE_MESSAGES_LOADED]) on(evt, scheduleRender);

    watchInfluence(tab => openWindow(tab));
    const SETTING = { personalityInfluence: 'влияние типов', personalityPercent: 'проценты на кольце', lang: 'язык', enabled: 'расширение', showBlock: 'инфоблок в чате', position: 'место инфоблока', profile: 'профиль помощника', every: 'как часто читает', depth: 'сколько сообщений помнит', modules: 'модули', reportDetail: 'подробный журнал', look: 'вид окна', notify: 'уведомления' };
    onSettings(key => {
        const v = settings()[key];
        log.info(`${SETTING[key] || key}: ${key === 'modules' ? allModules().map(m => `${m.title} ${(v?.[m.id] ?? m.defaultOn ?? true) ? 'вкл' : 'выкл'}`).join(', ') : key === 'profile' ? (v === 'auto' ? 'текущий профиль таверны' : 'свой профиль') : typeof v === 'boolean' ? (v ? 'вкл' : 'выкл') : v}`, 'настройки');
        if (key === 'enabled' && !settings().enabled) stopReading();
        if (key === 'look') restyleToasts();
        inject();
        renderAll();
    });
    onReading(() => { inject(); renderAll(); });

    watchChat();
    inject();
    for (const ms of [300, 1200]) setTimeout(renderAll, ms);
    log.info(`загружено · версия ${VERSION} · читает ${Number(settings().every) === 1 ? 'каждый ответ' : `раз в ${settings().every} ответа`} · уведомления: ${({ all: 'все', key: 'важные', off: 'выкл' })[settings().notify]}`, 'амортенция');
}

jQuery(() => init());
