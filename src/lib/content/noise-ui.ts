// @ts-nocheck
import { runtime } from './state';
import { NOISE_HIDE, NOISE_DEMOTE, NOISE_WEIGHTS } from '../noise/const';
import { menuValue, readFilterMode } from '../storage';
import { escapeHtml, injectStyle, observeTree, forAddedElements, notify, bindOnce } from '../utils';
import { ensureJieba, jiebaReady, jiebaUnavailable, titleContentWords } from '../noise/jieba';
import { compileNoiseIndex, scoreFeedNoise, scoreText, collectTasteSignals, noiseTint } from '../noise/score';
import { getTastePrefs, saveTastePrefs, applyCardAction, revertCardAction, tasteEnabled, titleWordTagsEnabled, toggleTitleWord, titleWordDisliked } from '../noise/taste';
import { noiseOutcome, noiseReasons } from '../noise/reason';
import noiseCss from '../../assets/noise.css?inline';
import explainCss from '../../assets/explain.css?inline';

export function injectNoiseStyles() {
    injectStyle('zhihu-plus-noise', noiseCss);
    bindNoiseExplain();
}

export function ensureCardPosition(card) {
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
}

export function noiseBadgeAnchor(card) {
    const titleA = card.querySelector('h2.ContentItem-title a:not(.zhihu_e_toQuestion)');
    if (titleA) return titleA;
    const hotTitle = card.querySelector('h2.HotItem-title');
    if (hotTitle) return hotTitle;
    const searchA = card.querySelector('a[data-za-detail-view-id]');
    if (searchA) return searchA;
    return card.querySelector('h2, .ContentItem-title');
}

export function paintNoiseBadge(card, score, titleCss, why) {
    if (score <= 0) {
        const old = card.querySelector('.zhihu-plus-noise-tag');
        if (old) old.remove();
        return;
    }
    const anchor = noiseBadgeAnchor(card);
    let tag = card.querySelector('.zhihu-plus-noise-tag');
    if (!tag) {
        tag = document.createElement('button');
        tag.type = 'button';
        tag.className = 'zhihu-plus-noise-tag';
        tag.setAttribute('aria-label', '查看为什么是这个分');
    }
    if (anchor) {
        if (anchor.tagName === 'A' || anchor.tagName === 'H2') anchor.appendChild(tag);
        else anchor.insertAdjacentElement('afterend', tag);
    } else {
        ensureCardPosition(card);
        card.insertAdjacentElement('afterbegin', tag);
    }
    tag.style.setProperty('--t', noiseTint(score).toFixed(3));
    tag.textContent = String(score);
    tag.title = why;
    if (titleCss) tag.dataset.titleCss = titleCss;
}

/** 标题得分明细，只列有贡献的部分 */
function noisePartRows(parts) {
    const w = NOISE_WEIGHTS;
    return [
        ['关键词', parts.K * w.k],
        ['话题', parts.C * w.c],
        ['情绪用词', parts.E * w.e],
        ['争议用词', parts.S * w.s],
        ['标题党用词', parts.B * w.b],
        ['有价值的内容', -parts.V * w.v]
    ].map(([name, points]) => ({ name, points: Math.round(points) })).filter(row => row.points);
}

function explainOutcome(final, tasteAction, kept) {
    if (tasteAction === 'dislike') return { id: 'hide', text: '已隐藏，因为你点了不感兴趣' };
    if (tasteAction === 'like') return { id: 'keep', text: '正常显示，因为你点了喜欢' };
    if (kept) return { id: 'keep', text: '正常显示，因为你恢复了它' };
    return noiseOutcome(final, readFilterMode());
}

function noiseExplainHtml(title, result, href, outcome) {
    const { final, titleScore } = result;
    const reasons = noiseReasons(result);
    const rows = noisePartRows(titleScore);
    const score = Math.round(final);
    const titlePoints = Math.round(titleScore.final);
    return `<div class="zhihuE_NxHead">
        <h3>为什么是这个分</h3>
        <button type="button" class="zhihuE_NxClose" aria-label="关闭">×</button>
    </div>
    ${title ? `<p class="zhihuE_NxQuote">${escapeHtml(title.slice(0, 180))}</p>` : ''}
    <div class="zhihuE_NxHero is-${outcome.id}">
        <div class="zhihuE_NxScore">${score}</div>
        <div>
            <div class="zhihuE_NxVerdict">${escapeHtml(outcome.text)}</div>
            <p class="zhihuE_NxMix">0 分最安静，${NOISE_DEMOTE} 分起变淡，${NOISE_HIDE} 分起可隐藏</p>
        </div>
    </div>
    <ul class="zhihuE_NxReasons">${(reasons.length ? reasons : ['没有命中你不想看的话题或词']).map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>
    ${rows.length ? `<details class="zhihuE_NxMore">
        <summary>标题得分明细</summary>
        ${rows.map(row => `<div class="zhihuE_NxRow"><span>${row.name}</span><b>${row.points > 0 ? '+' : '−'}${Math.abs(row.points)}</b></div>`).join('')}
        ${score === titlePoints ? '' : `<p class="zhihuE_NxMix">标题 ${titlePoints} 分，结合摘要后 ${score} 分</p>`}
    </details>` : ''}
    ${href ? `<p class="zhihuE_NxLink">${escapeHtml(href)}</p>` : ''}`;
}

export function showNoiseExplain(card, titleCss) {
    const existing = document.querySelector('.zhihuE_NxHost');
    if (existing) existing.remove();
    const { title, body } = cardNoiseText(card, titleCss);
    if (!title && !body) return;
    const result = scoreFeedNoise(title, body);
    const host = document.createElement('div');
    host.className = 'zhihuE_NxHost';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>${explainCss}</style>
<div class="zhihuE_NxMask"><div class="zhihuE_NxCard"></div></div>`;
    const mask = shadow.querySelector('.zhihuE_NxMask');
    const pane = shadow.querySelector('.zhihuE_NxCard');
    const theme = document.documentElement.getAttribute('data-theme') || '';
    if (theme === 'dark') mask.setAttribute('data-theme', 'dark');
    const key = tasteCardKey(card, titleCss);
    const tasteAction = tasteEnabled() ? getTastePrefs().actions[key] : '';
    const outcome = explainOutcome(result.final, tasteAction, keptNoiseKeys.has(key));
    pane.innerHTML = noiseExplainHtml(title, result, cardNoiseLink(card), outcome);
    const close = () => {
        document.removeEventListener('keydown', onKey, true);
        host.remove();
    };
    const onKey = event => {
        if (event.key === 'Escape') close();
    };
    mask.addEventListener('click', event => {
        if (event.target === mask) close();
    });
    pane.querySelector('.zhihuE_NxClose').onclick = close;
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(host);
}

export let noiseExplainBound = false;
export function bindNoiseExplain() {
    if (noiseExplainBound) return;
    noiseExplainBound = true;
    document.addEventListener('click', event => {
        const tag = event.target.closest('.zhihu-plus-noise-tag');
        if (!tag) return;
        event.preventDefault();
        event.stopPropagation();
        const card = tag.closest('[data-zhihu-plus-noise]') || tag.parentElement;
        showNoiseExplain(card, tag.dataset.titleCss || '');
    }, true);
}

export function sanitizeZhihuUrl(raw) {
    try {
        const u = new URL(String(raw || ''), location.href);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
        if (!/(^|\.)zhihu\.com$/.test(u.hostname)) return '';
        u.hash = '';
        return u.href;
    } catch {
        return '';
    }
}

export function cardNoiseLink(card) {
    if (!card) return '';
    const candidates = [];
    const titleA = card.querySelector('h2.ContentItem-title a:not(.zhihu_e_toQuestion)');
    if (titleA) candidates.push(titleA);
    const hotTitle = card.querySelector('h2.HotItem-title');
    if (hotTitle) {
        const hotA = hotTitle.closest('a') || hotTitle.querySelector('a');
        if (hotA) candidates.push(hotA);
    }
    card.querySelectorAll('a[data-za-detail-view-id][href], .HotItem-content a[href]').forEach(a => candidates.push(a));
    const meta = card.querySelector('meta[itemprop="url"]');
    if (meta) candidates.push(meta);
    for (const el of candidates) {
        const url = sanitizeZhihuUrl(el.href || el.getAttribute('href') || el.content);
        if (url) return url;
    }
    return '';
}

export function cardNoiseText(card, titleCss) {
    let title = '';
    if (titleCss) {
        const el = card.querySelector(titleCss);
        if (el) title = el.content || el.textContent || '';
    }
    if (!title) {
        const fallback = card.querySelector('h2.ContentItem-title, h2.HotItem-title, .ContentItem-title, a[data-za-detail-view-id]');
        if (fallback) title = fallback.content || fallback.textContent || '';
    }
    const bodyEl = card.querySelector('.RichContent-inner, .ContentItem-excerpt, .HotItem-excerpt, .RichText.ztext');
    const body = bodyEl ? String(bodyEl.textContent || '').slice(0, 280) : '';
    return { title: title.trim(), body };
}

export function tasteCardKey(card, titleCss) {
    const href = cardNoiseLink(card);
    if (href) return href;
    const { title } = cardNoiseText(card, titleCss);
    return title ? 't:' + title.slice(0, 96) : '';
}

export function paintTasteBar(card, titleCss) {
    if (!tasteEnabled()) {
        const old = card.querySelector('.zhihu-plus-taste');
        if (old) old.remove();
        return;
    }
    const key = tasteCardKey(card, titleCss);
    if (!key) return;
    const anchor = noiseBadgeAnchor(card);
    let bar = card.querySelector('.zhihu-plus-taste');
    if (!bar) {
        bar = document.createElement('span');
        bar.className = 'zhihu-plus-taste';
        bar.innerHTML = '<button type="button" data-taste="like">喜欢</button><button type="button" data-taste="dislike">不感兴趣</button>';
        const host = anchor && (anchor.closest('h2') || anchor.parentElement);
        const qWrap = host && host.querySelector
            ? host.querySelector('div[itemprop="zhihu:question"], div[itemtype*="Question"]')
            : null;
        if (qWrap) qWrap.appendChild(bar);
        else if (host) host.appendChild(bar);
        else {
            ensureCardPosition(card);
            card.insertAdjacentElement('afterbegin', bar);
        }
    }
    const action = getTastePrefs().actions[key] || '';
    bar.dataset.key = key;
    bar.dataset.titleCss = titleCss || '';
    bar.querySelector('[data-taste="like"]').classList.toggle('is-on', action === 'like');
    bar.querySelector('[data-taste="dislike"]').classList.toggle('is-on', action === 'dislike');
}

function mountTitleChrome(card, el, afterTaste) {
    const taste = card.querySelector('.zhihu-plus-taste');
    if (afterTaste && taste && taste.parentElement) {
        if (el.previousElementSibling !== taste) taste.insertAdjacentElement('afterend', el);
        return;
    }
    const anchor = noiseBadgeAnchor(card);
    const host = anchor && (anchor.closest('h2') || anchor.parentElement);
    const qWrap = host && host.querySelector
        ? host.querySelector('div[itemprop="zhihu:question"], div[itemtype*="Question"]')
        : null;
    if (qWrap) qWrap.appendChild(el);
    else if (host) host.appendChild(el);
    else {
        ensureCardPosition(card);
        card.insertAdjacentElement('afterbegin', el);
    }
}

export function paintTitleWordTags(card, titleCss) {
    const old = card.querySelector('.zhihu-plus-title-words');
    if (!titleWordTagsEnabled()) {
        if (old) old.remove();
        return;
    }
    const { title } = cardNoiseText(card, titleCss);
    const words = title ? titleContentWords(title) : [];
    if (!words.length) {
        if (old) old.remove();
        return;
    }
    let box = old;
    if (!box) {
        box = document.createElement('span');
        box.className = 'zhihu-plus-title-words';
    }
    const sig = words.join('\n');
    if (box.dataset.sig !== sig) {
        box.dataset.sig = sig;
        box.replaceChildren();
        for (const word of words) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.titleWord = word;
            btn.textContent = word;
            box.appendChild(btn);
        }
    }
    box.querySelectorAll('[data-title-word]').forEach(btn => {
        const on = titleWordDisliked(btn.dataset.titleWord);
        const word = btn.dataset.titleWord || '';
        btn.classList.toggle('is-on', on);
        btn.title = on ? '已不喜欢，再点撤销' : '不喜欢这个词';
        btn.setAttribute('aria-label', on ? '撤销不喜欢 ' + word : '不喜欢 ' + word);
    });
    mountTitleChrome(card, box, true);
}

export let tasteClickBound = false;
export function bindTasteClicks() {
    if (tasteClickBound) return;
    tasteClickBound = true;
    document.addEventListener('click', event => {
        const btn = event.target.closest('.zhihu-plus-taste [data-taste]');
        if (!btn) return;
        event.preventDefault();
        event.stopPropagation();
        const bar = btn.closest('.zhihu-plus-taste');
        const card = bar.closest('[data-zhihu-plus-noise]') || bar.closest('.Card, .HotItem, .List-item, .TopstoryItem');
        if (!card) return;
        applyCardTaste(card, bar.dataset.titleCss || '', btn.dataset.taste);
    }, true);
    document.addEventListener('click', event => {
        const btn = event.target.closest('.zhihu-plus-title-words [data-title-word]');
        if (!btn || !titleWordTagsEnabled()) return;
        event.preventDefault();
        event.stopPropagation();
        compileNoiseIndex();
        const marked = toggleTitleWord(btn.dataset.titleWord);
        if (!marked) return;
        markLocalTasteWrite();
        saveTastePrefs(getTastePrefs()).catch(() => consumeLocalTasteWrite());
        notify(marked.on ? `已记下不喜欢「${marked.key}」。再点一次撤销。` : `已撤销「${marked.key}」。`);
        refreshNoiseFeed();
    }, true);
}

export const tastePending = new Set();

export function applyCardTaste(card, titleCss, nextAction) {
    if (!tasteEnabled() || (nextAction !== 'like' && nextAction !== 'dislike')) return;
    const key = tasteCardKey(card, titleCss);
    if (!key || tastePending.has(key)) return;
    const run = () => {
        tastePending.delete(key);
        applyCardTasteNow(card, titleCss, nextAction);
    };
    if (jiebaReady || jiebaUnavailable) {
        applyCardTasteNow(card, titleCss, nextAction);
        return;
    }
    tastePending.add(key);
    ensureJieba().then(run);
}

export function applyCardTasteNow(card, titleCss, nextAction) {
    const { title, body } = cardNoiseText(card, titleCss);
    const key = tasteCardKey(card, titleCss);
    if (!key) return;
    const prefs = getTastePrefs();
    if (prefs.actions[key] === nextAction) {
        undoCardTaste(key);
        return;
    }
    applyCardAction(prefs, key, collectTasteSignals(title, body), nextAction);
    keptNoiseKeys.delete(key);
    persistTaste(prefs);
    if (nextAction === 'dislike') {
        const hint = readFilterMode() === 'off' ? '当前是「只打分」，同类内容不会变淡' : '同类内容会逐渐变淡或隐藏';
        showNoiseToast(`已隐藏。${hint}`, () => undoCardTaste(key));
    }
    refreshNoiseFeed();
}

function persistTaste(prefs) {
    markLocalTasteWrite();
    saveTastePrefs(prefs).catch(() => consumeLocalTasteWrite());
}

function undoCardTaste(key) {
    const prefs = getTastePrefs();
    if (!revertCardAction(prefs, key)) return;
    persistTaste(prefs);
    closeNoiseToast();
    refreshNoiseFeed();
}

/** 从「已过滤」里放回的卡片。只在本页有效，不改口味。 */
const keptNoiseKeys = new Set();

let noiseToastTimer = 0;

function closeNoiseToast() {
    clearTimeout(noiseToastTimer);
    document.getElementById('zhihu-plus-noise-toast')?.remove();
}

function showNoiseToast(text, onUndo) {
    closeNoiseToast();
    const toast = document.createElement('div');
    toast.id = 'zhihu-plus-noise-toast';
    toast.setAttribute('role', 'status');
    const label = document.createElement('span');
    label.textContent = text;
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.textContent = '撤销';
    undo.addEventListener('click', onUndo);
    toast.append(label, undo);
    document.body.appendChild(toast);
    noiseToastTimer = setTimeout(closeNoiseToast, 6000);
}

export function resetNoiseCardVisual(card) {
    card.classList.remove('zhihu-plus-noise-hide', 'zhihu-plus-noise-demote');
    card.hidden = false;
    card.style.display = '';
    delete card.dataset.zhihuPlusNoise;
    delete card.dataset.zhihuPlusTasteGen;
}

let localTasteWrites = 0;

/** 内容脚本自己写了口味。存储回调里不要再整页重打一遍。 */
export function markLocalTasteWrite() {
    localTasteWrites += 1;
}

export function consumeLocalTasteWrite() {
    if (localTasteWrites <= 0) return false;
    localTasteWrites -= 1;
    return true;
}

export function refreshNoiseFeed() {
    runtime.noiseTasteGen += 1;
    hiddenNoiseItems.length = 0;
    resetNoiseTray();
    document.querySelectorAll('[data-zhihu-plus-noise]').forEach(resetNoiseCardVisual);
    if (typeof runtime.noiseRescan === 'function') runtime.noiseRescan();
}

export const hiddenNoiseItems = [];

function hiddenCard(item) {
    const card = item && item.cardRef ? item.cardRef.deref() : null;
    return card && card.isConnected ? card : null;
}

export function resetNoiseTray() {
    hiddenNoiseItems.length = 0;
    const tray = document.getElementById('zhihu-plus-noise-tray');
    const panel = document.getElementById('zhihu-plus-noise-tray-panel');
    if (tray) tray.remove();
    if (panel) panel.remove();
}

let noiseTrayFrame = 0;

function scheduleNoiseTray() {
    if (noiseTrayFrame) return;
    noiseTrayFrame = requestAnimationFrame(() => {
        noiseTrayFrame = 0;
        renderNoiseTray();
    });
}

export function renderNoiseTray() {
    let tray = document.getElementById('zhihu-plus-noise-tray');
    const panel = document.getElementById('zhihu-plus-noise-tray-panel');
    if (!hiddenNoiseItems.length) {
        if (tray) tray.remove();
        if (panel) panel.remove();
        return;
    }
    if (!tray) {
        tray = document.createElement('button');
        tray.id = 'zhihu-plus-noise-tray';
        tray.type = 'button';
        tray.addEventListener('click', toggleNoiseTrayPanel);
        document.body.appendChild(tray);
    }
    tray.textContent = `已过滤 ${hiddenNoiseItems.length} 条`;
    if (panel) fillNoiseTrayPanel(panel);
}

export function fillNoiseTrayPanel(panel) {
    panel.innerHTML = `<h4>已过滤 ${hiddenNoiseItems.length} 条</h4>` + hiddenNoiseItems.map((item, index) => {
        const title = item.title || '（无标题）';
        return `<div class="zhihu-plus-noise-tray-row">
            <button type="button" data-hidden="${index}"><b>${item.score}</b>${escapeHtml(title.slice(0, 42))}<small>${escapeHtml(item.disliked ? '你点了不感兴趣' : item.why)}</small></button>
            <button type="button" data-restore="${index}">恢复</button>
        </div>`;
    }).join('');
    panel.querySelectorAll('[data-hidden]').forEach(btn => {
        btn.onclick = () => {
            const item = hiddenNoiseItems[Number(btn.dataset.hidden)];
            const card = item && hiddenCard(item);
            if (card) showNoiseExplain(card, item.titleCss || '');
        };
    });
    panel.querySelectorAll('[data-restore]').forEach(btn => {
        btn.onclick = () => {
            const item = hiddenNoiseItems[Number(btn.dataset.restore)];
            if (!item) return;
            const reopen = hiddenNoiseItems.length > 1;
            keptNoiseKeys.add(item.key);
            if (item.disliked) undoCardTaste(item.key);
            else refreshNoiseFeed();
            if (reopen && hiddenNoiseItems.length) toggleNoiseTrayPanel();
        };
    });
}

export function toggleNoiseTrayPanel() {
    const existing = document.getElementById('zhihu-plus-noise-tray-panel');
    if (existing) {
        existing.remove();
        return;
    }
    const panel = document.createElement('div');
    panel.id = 'zhihu-plus-noise-tray-panel';
    fillNoiseTrayPanel(panel);
    document.body.appendChild(panel);
}

export function applyNoiseToCard(card, titleCss) {
    if (!card) return;
    const gen = String(runtime.noiseTasteGen);
    if (card.dataset.zhihuPlusNoise && card.dataset.zhihuPlusTasteGen === gen) return;
    if (card.dataset.zhihuPlusNoise) resetNoiseCardVisual(card);
    const { title, body } = cardNoiseText(card, titleCss);
    if (!title && !body) return;
    const result = scoreFeedNoise(title, body);
    const { final } = result;
    const why = noiseReasons(result)[0] || '';
    const rounded = Math.round(final);
    const key = tasteCardKey(card, titleCss);
    const tasteAction = tasteEnabled() ? (getTastePrefs().actions[key] || '') : '';
    card.dataset.zhihuPlusNoise = String(rounded);
    card.dataset.zhihuPlusTasteGen = gen;
    const mode = readFilterMode();
    const hideByTaste = tasteAction === 'dislike';
    const keep = tasteAction === 'like' || keptNoiseKeys.has(key);
    const hide = !keep && (hideByTaste || (mode === 'hide' && final >= NOISE_HIDE));
    const demote = !keep && !hide && (mode === 'hide' || mode === 'demote') && final >= NOISE_DEMOTE;
    if (hide) {
        card.classList.add('zhihu-plus-noise-hide');
        card.hidden = true;
        card.style.display = 'none';
        hiddenNoiseItems.push({
            cardRef: new WeakRef(card), titleCss, title, score: rounded, key, why, disliked: hideByTaste
        });
        scheduleNoiseTray();
        return;
    }
    if (demote) {
        card.classList.add('zhihu-plus-noise-demote');
        ensureCardPosition(card);
    }
    if (menuValue('menu_noiseBadge')) paintNoiseBadge(card, rounded, titleCss, why);
    paintTasteBar(card, titleCss);
    paintTitleWordTags(card, titleCss);
}

export function blockKeywords(type) {
    if (!menuValue('menu_noiseScore')) return;
    if (!jiebaReady && !jiebaUnavailable) {
        ensureJieba().then(() => blockKeywords(type));
        return;
    }
    runtime.noiseIndex = null;
    injectNoiseStyles();
    bindTasteClicks();

    switch (type) {
        case 'index':
            blockKeywordsFeed('.Card.TopstoryItem.TopstoryItem-isRecommend', 'Card TopstoryItem TopstoryItem-isRecommend');
            break;
        case 'topic':
            blockKeywordsFeed('.List-item.TopicFeedItem', 'List-item TopicFeedItem');
            break;
        case 'people':
            blockKeywordsFeed('.List-item', 'List-item');
            break;
        case 'collection':
            blockKeywordsFeed('.Card.CollectionDetailPageItem', 'Card CollectionDetailPageItem');
            break;
        case 'search':
            blockKeywordsSearch();
            break;
        case 'comment':
            blockKeywordsComment();
            break;
    }
}

export function blockKeywordsFeed(selector, className) {
    const scan = () => {
        if (location.pathname === '/hot') {
            document.querySelectorAll('.HotItem').forEach(item => applyNoiseToCard(item, 'h2.HotItem-title'));
        } else {
            document.querySelectorAll(selector).forEach(item => {
                applyNoiseToCard(item, 'h2.ContentItem-title meta[itemprop="name"], meta[itemprop="headline"]');
            });
        }
    };
    runtime.noiseRescan = scan;
    scan();
    bindOnce('noise-feed:' + selector, () => {
        window.addEventListener('urlchange', () => {
            resetNoiseTray();
            setTimeout(scan, 1000);
        });
        observeTree(mutations => {
            forAddedElements(mutations, target => {
                if (target.className === className) {
                    applyNoiseToCard(target, 'h2.ContentItem-title meta[itemprop="name"], meta[itemprop="headline"]');
                }
            });
        });
    });
}

export function blockKeywordsSearch() {
    const scan = () => {
        if (!location.search.includes('type=content')) return;
        document.querySelectorAll('.HotLanding-contentItem, .Card.SearchResult-Card[data-za-detail-view-path-module="AnswerItem"], .Card.SearchResult-Card[data-za-detail-view-path-module="PostItem"]').forEach(item => {
            applyNoiseToCard(item, 'a[data-za-detail-view-id]');
        });
    };
    runtime.noiseRescan = scan;
    setTimeout(scan, 2000);
    bindOnce('noise-search', () => {
        window.addEventListener('urlchange', () => {
            resetNoiseTray();
            setTimeout(scan, 1000);
        });
        observeTree(mutations => {
            if (!location.search.includes('type=content')) return;
            forAddedElements(mutations, target => {
                if (target.tagName === 'DIV' && target.className === '') {
                    const tt = target.querySelector('div[class="Card SearchResult-Card"][data-za-detail-view-path-module="AnswerItem"], div[class="Card SearchResult-Card"][data-za-detail-view-path-module="PostItem"]');
                    if (tt) applyNoiseToCard(target.childNodes[0], 'a[data-za-detail-view-id]');
                }
            });
        });
    });
}

function foldComment(content) {
    const show = document.createElement('button');
    show.type = 'button';
    show.className = 'zhihu-plus-noise-comment';
    show.textContent = '评论已折叠，点击查看';
    show.addEventListener('click', () => {
        content.style.display = '';
        show.remove();
    });
    content.style.display = 'none';
    content.insertAdjacentElement('beforebegin', show);
}

export function blockKeywordsComment() {
    if (readFilterMode() === 'off') return;
    const filterComment = comment => {
        const content = comment.querySelector('.RichText');
        if (!content || content.dataset.zhihuPlusNoise) return;
        const score = scoreText(content.textContent || '');
        const mode = readFilterMode();
        content.dataset.zhihuPlusNoise = String(Math.round(score.final));
        const hide = mode === 'hide' && score.final >= NOISE_HIDE;
        const demote = !hide && (mode === 'hide' || mode === 'demote') && score.final >= NOISE_DEMOTE;
        if (hide) {
            foldComment(content);
        } else if (demote) {
            content.style.opacity = '0.45';
        }
    };
    bindOnce('noise-comment', () => {
        observeTree(mutations => {
            forAddedElements(mutations, target => {
                target.querySelectorAll('.CommentItemV2-metaSibling').forEach(filterComment);
            });
        });
    });
}
