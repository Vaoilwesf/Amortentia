/*
 * Модуль «Вкус»: в его ли ты вкусе. Что {{char}} нравится в {{user}}, что раздражает и чего он не простит —
 * сначала по карточке и персоне, потом уточняется по сюжету. Основная модель получает это в инджекте,
 * чтобы чар не любил «до гроба» всё подряд.
 * Образец модуля: init / ask / apply / inject / panel / action — см. core/modules.js.
 */
import { esc } from '../../core/const.js';
import { kv } from '../../core/engine.js';

const MAX = 6;

/** Слить новые пункты со старыми: без повторов, свежие сверху, не больше MAX */
function merge(old, add) {
    const norm = s => s.toLowerCase().replace(/[^\p{L}\d ]/gu, '').trim();
    const out = [...add, ...old];
    const seen = new Set();
    return out.filter(x => { const k = norm(x); if (!k || seen.has(k)) return false; seen.add(k); return true; }).slice(0, MAX);
}
const unquote = s => (/^["«].*["»]$/.test(s) ? s.slice(1, -1) : s).replace(/\.$/, '').trim();
const items = v => String(v || '').split(/;|\s\/\s/).map(s => unquote(s.trim())).filter(s => s && !/^(none|нет|—|-)$/i.test(s));

export default {
    id: 'taste',
    title: 'Вкус',
    icon: 'fa-heart-circle-check',
    about: 'В его ли ты вкусе: что ему нравится в тебе, что раздражает, чего не простит',
    defaultOn: true,
    section: 'TASTE',

    init: () => ({ verdict: '', likes: [], dislikes: [], never: [], turn: 0 }),

    ask({ state, mod, first }) {
        const fresh = first || !mod.verdict;
        // вкус меняется редко: после первого раза уточняем раз в 3 чтения — меньше токенов
        if (!fresh && (state?.turn || 0) % 3 !== 0) return '';
        return fresh
            ? `From the card and persona: is {{user}} his type? Keep it honest, he may not be into her.
verdict: <one short line in Russian>
Items are about HER as a person (traits, habits, manners, looks, values), not about circumstances.
likes: <what he likes in her; items separated by ";">
dislikes: <what irritates or puts him off in her; items by ";">
never: <what he would not forgive; items by ";">`
            : `Only if [NEW] revealed something new about his taste in her; otherwise leave the section empty.
likes: <new items by ";">
dislikes: <new items by ";">
never: <new items by ";">
verdict: <only if it changed>`;
    },

    apply({ state, mod, lines }) {
        const changes = [];
        for (const line of lines) {
            const [key, val] = kv(line);
            if (key === 'verdict' && val && !/^(none|нет|—)$/i.test(val)) {
                if (mod.verdict && mod.verdict !== val) changes.push({ sign: 0, text: `Вкус: ${val}` });
                mod.verdict = val.slice(0, 160);
            } else if (['likes', 'dislikes', 'never'].includes(key)) {
                const add = items(val).map(s => s.slice(0, 90));
                const before = mod[key].length;
                mod[key] = merge(mod[key], add);
                if (before && add.length) changes.push({ sign: key === 'likes' ? 1 : -1, text: `${key === 'likes' ? 'Ему нравится' : key === 'dislikes' ? 'Его раздражает' : 'Не простит'}: ${add.join('; ')}` });
            }
        }
        mod.turn = state.turn;
        return changes;
    },

    inject({ mod }) {
        if (!mod.verdict && !mod.likes.length && !mod.dislikes.length) return '';
        const out = [];
        const end = t => `${String(t).replace(/[\s.!…;,]+$/, '')}.`;
        if (mod.verdict) out.push(`Is she his type: ${end(mod.verdict)}`);
        if (mod.likes.length) out.push(`He likes in her: ${end(mod.likes.slice(0, 3).join('; '))}`);
        if (mod.dislikes.length) out.push(`Puts him off: ${end(mod.dislikes.slice(0, 3).join('; '))}`);
        if (mod.never.length) out.push(`Would not forgive: ${end(mod.never.slice(0, 2).join('; '))}`);
        return out.join(' ');
    },

    panel({ mod }) {
        if (!mod.verdict && !mod.likes.length && !mod.dislikes.length && !mod.never.length) {
            return { title: 'Вкус', icon: 'fa-heart-circle-check', html: '<div class="am-mod-p am-mod-empty">Появится после первого чтения</div>' };
        }
        const line = (label, arr) => (arr.length ? `<div class="am-mod-p"><strong>${label}:</strong> ${esc(arr.join(', '))}</div>` : '');
        const tags = mod.likes.length ? `<div class="am-tags">${mod.likes.map((x, i) => `<span class="am-tag">${i ? '' : 'Нравится: '}${esc(x)}</span>`).join('')}</div>` : '';
        return {
            title: 'Вкус',
            icon: 'fa-heart-circle-check',
            html: `${mod.verdict ? `<div class="am-mod-p"><strong>Вердикт:</strong> ${esc(mod.verdict)}</div>` : ''}
                ${tags}
                ${line('Раздражает', mod.dislikes)}
                ${line('Не простит', mod.never)}`,
        };
    },
};
