/*
 * Amortentia (Амортенция) — отношения {{char}} и {{user}}.
 * Здесь только события таверны и сборка: логика — в core/, вид — в ui/, модули — в modules/.
 *
 * Как работает:
 *  1. Основная модель получает скрытый блок «что сейчас между ними» и правило скрытой строки
 *     <!-- RL чувство | причина --> в конце ответа (строка остаётся в сообщении, в чате её не видно).
 *  2. Пришёл ответ → помощник (свой профиль) читает историю → движок применяет [CORE] и секции модулей.
 *  3. Запись ложится на ответ по отпечатку текста → инфоблок, окно и следующий скрытый блок берут её оттуда.
 */
import { ID, PROMPT_RULE, PROMPT_STATE, TITLE, ctx, shortName } from './core/const.js';
import { catchErrors, log } from './core/log.js';
import { isHumanNote } from './core/engine.js';
import { isActive, onSettings, settings } from './core/settings.js';
import { activeModules, allModules, call, modState, register } from './core/modules.js';
import { buildInject, names, rememberPrompts } from './core/prompt.js';
import { readTag, tagRule, thinTags, thinTagsText } from './core/tag.js';
import { failureOf, onReading, readReply, readingNow, repliesLeft, stopReading } from './core/reader.js';
import { directActive } from './core/side.js';
import { isOpening, isRead, lastBotIndex, recordOf, saveChat, stateAfter, stateBefore, stateNow } from './core/store.js';
import { dropBlock, drawBlock, holdBlock, setBlockSource, watchChat } from './ui/block.js';
import { mountDrawer } from './ui/settings.js';
import { openWindow, refreshWindow, setWindowSource } from './ui/window.js';

import realism from './modules/realism/index.js';
import taste from './modules/taste/index.js';

// Модули: новый модуль — импорт и строка здесь (порядок — как в меню и в скрытом блоке)
register(realism);
register(taste);

const IN_CHAT = 1;
const AS_SYSTEM = 0;
const STATE_DEPTH = 3;      // блок «что между ними» — чуть выше последних сообщений
const RULE_DEPTH = 0;       // правило скрытой строки — в самом конце: так его выполняют надёжнее

let genState = null;        // свайп и перегенерация пишут ответ заново — модель получает отношения ДО него
let generating = false;

// #region Промпт основной модели

/** Скрытая строка годится, только если в ней человеческое чувство (без «собственничества» и «инстинктов») */
const humanTag = t => (t && isHumanNote(t.feeling) && isHumanNote(t.cause || 'ок') ? t : null);

const rule = () => tagRule(shortName(ctx().name2), shortName(ctx().name1));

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
    const modLines = activeModules().map(m => names(call(m, 'inject', { state, mod: modState(state, m) }, '') || '', cn, un));
    // scan = false: лорбук не срабатывает на наши слова
    const text = buildInject(state, cn, un, modLines), tagText = rule();
    c.setExtensionPrompt(PROMPT_STATE, text, IN_CHAT, STATE_DEPTH, false, AS_SYSTEM);
    c.setExtensionPrompt(PROMPT_RULE, tagText, IN_CHAT, RULE_DEPTH, false, AS_SYSTEM);
    rememberPrompts(text, tagText);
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
            live: rec ? null : humanTag(readTag(msg.mes)),   // свежее чувство из скрытой строки — бесплатно, без помощника
            char: ctx().name2,
        },
    };
}

function viewForWindow() {
    if (!isActive()) return null;
    const i = lastBotIndex();
    return i >= 0 && !isOpening(i) ? viewAt(i) : { state: stateNow(), st: { char: ctx().name2, opening: true } };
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
        const msg = ctx().chat?.[lastBotIndex()];
        const rec = recordOf(msg);
        if (!m || !rec) return;
        if (call(m, 'action', { name, el: btn, state: rec.state, mod: modState(rec.state, m) }, false)) { saveChat(); inject(); renderAll(); }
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
    inject();
}

function onGenerationEnded() {
    if (!generating) return;
    generating = false;
    genState = null;
    holdBlock(false);
    inject();
    scheduleRender();
}

function onMessageReceived(index) {
    if (!isActive()) return;
    readReply(index);
    scheduleRender();
}

function onMessageEdited(index) {
    if (!isActive()) return;
    const msg = ctx().chat?.[index];
    if (index === lastBotIndex() && msg && !isRead(msg)) readReply(index);
    inject();
    scheduleRender();
}

/** Чат открыли или перезагрузили (другие расширения перезагружают его, вставляя конспекты): прерванное чтение — догнать */
function onChatChanged() {
    onChanged();
    setTimeout(() => {
        if (!isActive() || generating) return;
        const i = lastBotIndex();
        const msg = ctx().chat?.[i];
        if (i >= 0 && msg && !isRead(msg)) readReply(i);        // сам проверит, пора ли
    }, 1500);
}

function onChanged() {
    stopReading();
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
    on(E.MESSAGE_SWIPED, onChanged);
    on(E.MESSAGE_DELETED, onChanged);
    on(E.CHAT_CHANGED, onChatChanged);
    on(E.CHAT_COMPLETION_PROMPT_READY, onChatPrompt);
    on(E.GENERATE_AFTER_COMBINE_PROMPTS, onTextPrompt);
    for (const evt of [E.CHARACTER_MESSAGE_RENDERED, E.USER_MESSAGE_RENDERED, E.MESSAGE_UPDATED, E.MORE_MESSAGES_LOADED]) on(evt, scheduleRender);

    onSettings(key => {
        if (key === 'enabled' && !settings().enabled) stopReading();
        inject();
        renderAll();
    });
    onReading(() => { inject(); renderAll(); });

    watchChat();
    inject();
    for (const ms of [300, 1200]) setTimeout(renderAll, ms);
    log.info('загружено');
}

jQuery(() => init());
