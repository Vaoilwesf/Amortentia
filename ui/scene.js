// Три оформления читают один снимок отношений. Данные помощника здесь не меняются.
import { esc } from '../core/const.js';
import { SHIFTS } from '../core/engine.js';
import { outline } from './brand.js';
import { avatarHtml } from './avatar.js';

const sentence = s => esc(s ? s[0].toUpperCase() + s.slice(1) : '');
const size = (name, limit) => name.length > limit ? ' is-long' : '';

function photo(person, side) {
    return avatarHtml(person.photo || person.avatar, side, false, person.avatar);
}

export function cover(state, st, who, layout, t) {
    const { char, user } = who;
    let title = state.rel?.status || t('Пока не определились', 'Not defined yet');
    if (st.opening) title = t('Ещё не начато', 'Not started yet');
    else if (!state.ready) title = st.reading ? t('Читаю…', 'Reading…')
        : st.error ? t('Нет ответа', 'No response') : t('Пока пусто', 'Nothing yet');

    const flow = SHIFTS[state.rel?.shift] || SHIFTS.steady;
    const trend = state.ready && !st.opening
        ? `<span class="am-direction"><span aria-hidden="true">${flow.arrow}</span>${sentence(t(flow.label, flow.en))}</span>` : '';
    const status = `<div class="am-bond"><strong class="${size(title, 18).trim()}">${sentence(title)}</strong>${trend}</div>`;
    const frame = (person, side) => `<div class="am-face am-face-${side}">${photo(person, side)}${layout === 'cut' ? `<span class="am-cut-name${size(person.name, 9)}">${esc(person.name)}</span>` : ''}</div>`;
    const both = () => `<div class="am-images">${frame(char, 'char')}${frame(user, 'user')}</div>`;
    let content;
    if (layout === 'focus') {
        content = `${photo(char, 'char')}
            <div class="am-lead"><span>${t('Персонаж', 'Character')}</span><div class="am-script${size(char.name, 10)}">${esc(char.name)}</div></div>
            <div class="am-inset">${photo(user, 'user')}<span>${esc(user.name)}</span></div>${status}`;
    } else if (layout === 'cut') {
        content = `${both()}<div class="am-placard">${status}${state.rel?.dynamic ? `<div class="am-shared">${sentence(state.rel.dynamic)}</div>` : ''}</div>`;
    } else {
        content = `${both()}<div class="am-credits"><div class="am-names${size(char.name + user.name, 17)}"><span>${esc(char.name)}</span> <i>&amp;</i> <span>${esc(user.name)}</span></div>${status}</div>`;
    }
    return `<section class="am-cover" aria-label="${t('Пара и текущие отношения', 'Couple and current relationship')}">${content}</section>`;
}

export function scene(state, st, names, layout, t) {
    const { summary, dynamic, outlook } = state.rel;
    const focus = layout === 'focus';
    const cut = layout === 'cut';
    const num = n => cut ? `<span class="am-num" aria-hidden="true">0${n}</span>` : '';
    const row = (label, text) => text ? `<div class="am-row"><span>${label}</span><div>${sentence(text)}</div></div>` : '';
    const live = st.live?.feeling ? st.live : null;
    const { feeling, cause } = live || state.him;
    const his = row(t('Если глубже', 'Underlying feelings'), state.him.feels)
        + row(t('Хочет', 'Wants'), state.him.wants)
        + row(t('Скрывает', 'Keeps to himself'), state.him.hides)
        + (live ? t('Чувство из свежего ответа. Подробности из последнего чтения.', 'The feeling comes from the latest reply. Details come from the last reading.') : '');
    const hers = t('Здесь учтены только слова, поступки и мысли персоны, описанные в игре.', 'Only the persona’s words, actions and thoughts written in the story are included.');
    function reaction(side, label, text, more) {
        const name = esc(names[side]);
        const him = side === 'char';
        const title = !focus ? name : him ? t(`Что чувствует ${name}`, `How ${name} feels`) : t(`Что показала ${name}`, `What ${name} has shown`);
        const heading = `<span class="am-reaction-head">${num(him ? 2 : 3)}<b>${title}</b>${label && !focus ? `<span class="am-feel">${sentence(label)}</span>` : ''}${more ? outline('down', 17) : ''}</span>`;
        const lead = focus && him && label ? `<span class="am-feel">${sentence(label)}${/[.!?…]$/u.test(label) ? '' : '.'}</span> ` : '';
        const line = text || (!him || !feeling ? t('Пока неясно', 'Not clear yet') : '');
        const body = heading + (lead || line ? `<span class="am-prose">${lead}${sentence(line)}</span>` : '');
        return more ? `<details class="am-reaction" data-am-person="${side}"><summary>${body}</summary><div class="am-depth">${more}</div></details>`
            : `<div class="am-reaction">${body}</div>`;
    }
    const a = reaction('char', feeling, cause, his);
    const b = reaction('user', t('Слова и поступки', 'Words and actions'), state.her.shown, hers);
    const heading = focus ? t('О паре', 'About the couple') : cut ? t('Что изменилось', 'What changed') : t('Между ними', 'Between them');
    const main = `<article class="am-overview" aria-label="${t('Что между ними сейчас', 'Where they stand')}">
        ${layout === 'pan' && dynamic ? `<div class="am-shared">${sentence(dynamic)}</div>` : ''}
        <div class="am-chapter">${num(1)}<span>${heading}</span></div>
        <div class="am-prose">${focus && dynamic ? sentence(dynamic) + ' ' : ''}${sentence(summary || t('Пока ничего определённого', 'Nothing definite yet'))}</div>
        ${outlook ? `<div class="am-next">${outline('turn')}<span>${sentence(outlook)}</span></div>` : ''}
    </article>`;
    return `<div class="am-scene">${focus ? a + main + b : main + `<div class="am-reactions">${a}${b}</div>`}</div>`;
}
