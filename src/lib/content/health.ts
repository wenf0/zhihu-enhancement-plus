import noiseCss from '../../assets/noise.css?inline';
import { jiebaReady } from '../noise/jieba';
import { menuValue } from '../storage';
import { EXT_VERSION } from '../version';
import { injectStyle, page } from '../utils';
import { cardNoiseText } from './noise-ui';

export const HEALTH_KEY = 'zhihu_plus_health_v1';

const FEED_CARD = '.Card.TopstoryItem.TopstoryItem-isRecommend';
const HOT_ITEM = '.HotItem';
const LIST_ITEM = '.List-item';
const ANSWER_CARD = '.Card.AnswerCard';
const TITLE_CSS = 'h2.ContentItem-title meta[itemprop="name"], meta[itemprop="headline"]';
const FIRST_WAIT_MS = 8000;
const RETRY_WAIT_MS = 3000;
const FEEDBACK_URL = 'https://github.com/wenf0/zhihu-enhancement-plus/issues/new';

export type HealthCheckId = 'feed-cards' | 'feed-title' | 'feed-scored' | 'hot-items' | 'question-answers';
export type HealthPage = 'home' | 'hot' | 'question';

export interface HealthCounts {
  page: HealthPage | 'other';
  blocked: boolean;
  questionLinks: number;
  articleLinks: number;
  answerLinks: number;
  feedCards: number;
  titledCards: number;
  scoredCards: number;
  untitledCards: number;
  hotItems: number;
  listItems: number;
  answerCards: number;
  noiseScoreOn: boolean;
  jiebaReady: boolean;
}

interface HealthState {
  version: string;
  fails: Partial<Record<HealthCheckId, number>>;
  muted: HealthCheckId[];
}

const CHECK_SELECTORS: Record<HealthCheckId, string[]> = {
  'feed-cards': [FEED_CARD],
  'feed-title': [FEED_CARD, 'h2.ContentItem-title'],
  'feed-scored': [FEED_CARD, '[data-zhihu-plus-noise]'],
  'hot-items': [HOT_ITEM],
  'question-answers': [LIST_ITEM, ANSWER_CARD],
};

let scheduleGen = 0;
let firstTimer = 0;
let retryTimer = 0;

function emptyState(): HealthState {
  return { version: EXT_VERSION, fails: {}, muted: [] };
}

function isHealthCheckId(value: string): value is HealthCheckId {
  return value === 'feed-cards' || value === 'feed-title' || value === 'feed-scored'
    || value === 'hot-items' || value === 'question-answers';
}

function readState(raw: unknown): HealthState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyState();
  const row = raw as Partial<HealthState>;
  if (row.version !== EXT_VERSION) return emptyState();
  const fails: HealthState['fails'] = {};
  if (row.fails && typeof row.fails === 'object') {
    for (const [key, value] of Object.entries(row.fails)) {
      if (isHealthCheckId(key) && typeof value === 'number' && value > 0) fails[key] = value;
    }
  }
  const muted = Array.isArray(row.muted) ? row.muted.filter(isHealthCheckId) : [];
  return { version: EXT_VERSION, fails, muted };
}

async function loadState(): Promise<HealthState> {
  const stored = await browser.storage.local.get(HEALTH_KEY);
  return readState(stored[HEALTH_KEY]);
}

async function saveState(state: HealthState) {
  await browser.storage.local.set({ [HEALTH_KEY]: state });
}

function currentPage(): HealthPage | 'other' {
  const p = page();
  if (p.isHome) return 'home';
  if (p.isHot) return 'hot';
  if (p.isQuestion && !p.isQuestionWaiting) return 'question';
  return 'other';
}

function routeKey() {
  return location.pathname + location.search;
}

function isExtensionNode(el: Element) {
  return !!el.closest('[id^="zhihu-plus"], [class*="zhihu-plus"], [class*="zhihuE_"], [class*="zhihu_e_"]');
}

function mainRoot(kind: HealthPage): ParentNode | null {
  if (kind === 'home') {
    return document.querySelector('.Topstory-mainColumn') || document.querySelector('[role="main"]');
  }
  if (kind === 'hot') {
    return document.querySelector('.HotList-list') || document.querySelector('[role="main"]')
      || document.querySelector('.Topstory-mainColumn');
  }
  return document.querySelector('.Question-main') || document.querySelector('.QuestionAnswers-answers')
    || document.querySelector('[role="main"]');
}

function pathOf(href: string) {
  try {
    return new URL(href, location.href).pathname;
  } catch {
    return '';
  }
}

function countLinks(root: ParentNode, test: (pathname: string) => boolean) {
  const seen = new Set<string>();
  for (const node of root.querySelectorAll('a[href]')) {
    if (!(node instanceof HTMLAnchorElement) || isExtensionNode(node)) continue;
    const pathname = pathOf(node.href);
    if (pathname && test(pathname)) seen.add(pathname);
  }
  return seen.size;
}

function isQuestionPath(pathname: string) {
  return /^\/question\/\d+\/?$/.test(pathname);
}

function isArticlePath(pathname: string) {
  return /^\/p\/\d+\/?$/.test(pathname);
}

function isAnswerPath(pathname: string) {
  return /^\/question\/\d+\/answer\/\d+\/?$/.test(pathname) || /^\/answer\/\d+\/?$/.test(pathname);
}

function pageLooksBlocked() {
  const path = location.pathname;
  if (path.startsWith('/signin') || path.includes('/account/unhuman') || path.includes('captcha')) return true;
  if (document.querySelector('.SignFlow, .signFlowModal, .Unhuman, #captcha, .Captcha')) return true;
  const title = document.title || '';
  return title.includes('安全验证') || title.includes('登录');
}

function countSelector(root: ParentNode, selector: string) {
  return root.querySelectorAll(selector).length;
}

export function collectHealthCounts(): HealthCounts {
  const kind = currentPage();
  const noiseScoreOn = !!menuValue('menu_noiseScore');
  const base: HealthCounts = {
    page: kind,
    blocked: pageLooksBlocked(),
    questionLinks: 0,
    articleLinks: 0,
    answerLinks: 0,
    feedCards: 0,
    titledCards: 0,
    scoredCards: 0,
    untitledCards: 0,
    hotItems: 0,
    listItems: 0,
    answerCards: 0,
    noiseScoreOn,
    jiebaReady,
  };
  if (kind === 'other') return base;
  const root = mainRoot(kind);
  if (!root) return base;

  base.questionLinks = countLinks(root, isQuestionPath);
  base.articleLinks = countLinks(root, isArticlePath);
  base.answerLinks = countLinks(root, isAnswerPath);

  if (kind === 'home') {
    const cards = [...root.querySelectorAll(FEED_CARD)];
    base.feedCards = cards.length;
    for (const card of cards) {
      const { title } = cardNoiseText(card, TITLE_CSS);
      if (title) {
        base.titledCards += 1;
        if (card.hasAttribute('data-zhihu-plus-noise')) base.scoredCards += 1;
      } else {
        base.untitledCards += 1;
      }
    }
  } else if (kind === 'hot') {
    base.hotItems = countSelector(root, HOT_ITEM);
  } else {
    base.listItems = countSelector(root, LIST_ITEM);
    base.answerCards = countSelector(root, ANSWER_CARD);
  }
  return base;
}

/** 根据计数判断失效项。证据不足时返回空数组，宁可漏报。 */
export function evaluateHealth(counts: HealthCounts): HealthCheckId[] {
  if (counts.blocked || counts.page === 'other') return [];
  const failed: HealthCheckId[] = [];
  if (counts.page === 'home') {
    const links = counts.questionLinks + counts.articleLinks;
    if (links >= 5 && counts.feedCards === 0) failed.push('feed-cards');
    if (counts.feedCards > 0 && counts.titledCards === 0) failed.push('feed-title');
    if (counts.noiseScoreOn && counts.jiebaReady && counts.titledCards > 0
      && counts.scoredCards * 2 < counts.titledCards) {
      failed.push('feed-scored');
    }
  } else if (counts.page === 'hot') {
    if (counts.questionLinks >= 5 && counts.hotItems === 0) failed.push('hot-items');
  } else if (counts.answerLinks >= 2 && counts.listItems === 0 && counts.answerCards === 0) {
    failed.push('question-answers');
  }
  return failed;
}

function selectorCounts(counts: HealthCounts) {
  return {
    [FEED_CARD]: counts.feedCards,
    'h2.ContentItem-title': counts.titledCards + counts.untitledCards,
    '[data-zhihu-plus-noise]': counts.scoredCards,
    [HOT_ITEM]: counts.hotItems,
    [LIST_ITEM]: counts.listItems,
    [ANSWER_CARD]: counts.answerCards,
  };
}

export function formatDiagnostics(failed: HealthCheckId[], counts: HealthCounts) {
  const pageName = counts.page === 'home' ? '首页' : counts.page === 'hot' ? '热榜' : counts.page === 'question' ? '问题页' : '其他';
  const browser = navigator.userAgent.match(/(?:Chrome|Chromium|Edg)\/[\d.]+/)?.[0] || 'unknown';
  const seen = new Set<string>();
  const lines = [
    `扩展版本: ${EXT_VERSION}`,
    `浏览器: ${browser}`,
    `页面类型: ${pageName}`,
    `失效检查: ${failed.join(', ') || '无'}`,
    '选择器匹配:',
  ];
  const tallies = selectorCounts(counts);
  for (const id of failed) {
    for (const selector of CHECK_SELECTORS[id]) {
      if (seen.has(selector)) continue;
      seen.add(selector);
      lines.push(`  ${selector} = ${tallies[selector as keyof typeof tallies] ?? 0}`);
    }
  }
  return lines.join('\n');
}

function applicableChecks(kind: HealthPage | 'other', noiseScoreOn: boolean): HealthCheckId[] {
  if (kind === 'home') {
    return noiseScoreOn ? ['feed-cards', 'feed-title', 'feed-scored'] : ['feed-cards', 'feed-title'];
  }
  if (kind === 'hot') return ['hot-items'];
  if (kind === 'question') return ['question-answers'];
  return [];
}

function closeHealthToast() {
  document.getElementById('zhihu-plus-health-toast')?.remove();
}

function showHealthToast(failed: HealthCheckId[], counts: HealthCounts) {
  injectStyle('zhihu-plus-noise', noiseCss);
  closeHealthToast();
  const toast = document.createElement('div');
  toast.id = 'zhihu-plus-health-toast';
  toast.setAttribute('role', 'status');
  const text = document.createElement('p');
  text.textContent = '知乎页面可能改版了，部分功能暂时失效。';
  const actions = document.createElement('div');
  actions.className = 'zhihu-plus-health-actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = '复制诊断信息';
  const feedbackBtn = document.createElement('button');
  feedbackBtn.type = 'button';
  feedbackBtn.textContent = '去反馈';
  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.textContent = '不再提示';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn.textContent = '关闭';

  const detail = document.createElement('pre');
  detail.hidden = true;
  const diagnostics = formatDiagnostics(failed, counts);
  detail.textContent = diagnostics;

  copyBtn.addEventListener('click', async () => {
    if (detail.hidden) {
      detail.hidden = false;
      copyBtn.textContent = '复制';
      return;
    }
    try {
      await navigator.clipboard.writeText(diagnostics);
      copyBtn.textContent = '已复制';
    } catch {
      copyBtn.textContent = '请手动复制上方文字';
    }
  });
  feedbackBtn.addEventListener('click', () => {
    window.open(FEEDBACK_URL, '_blank', 'noopener,noreferrer');
  });
  muteBtn.addEventListener('click', () => {
    void loadState().then(state => {
      const muted = new Set(state.muted);
      for (const id of failed) muted.add(id);
      return saveState({ ...state, muted: [...muted] });
    }).finally(closeHealthToast);
  });
  closeBtn.addEventListener('click', closeHealthToast);

  actions.append(copyBtn, feedbackBtn, muteBtn, closeBtn);
  toast.append(text, actions, detail);
  document.body.appendChild(toast);
}

async function finishCheck(route: string, gen: number) {
  if (gen !== scheduleGen || routeKey() !== route) return;
  const counts = collectHealthCounts();
  const failed = evaluateHealth(counts);
  const state = await loadState();
  if (gen !== scheduleGen || routeKey() !== route) return;

  const kind = counts.page;
  const watching = applicableChecks(kind, counts.noiseScoreOn);
  if (!counts.blocked && kind !== 'other') {
    for (const id of watching) {
      if (failed.includes(id)) state.fails[id] = (state.fails[id] || 0) + 1;
      else state.fails[id] = 0;
    }
    await saveState(state);
  }

  if (counts.blocked || kind === 'other') {
    closeHealthToast();
    return;
  }
  const alert = watching.filter(id => (state.fails[id] || 0) >= 2 && !state.muted.includes(id));
  if (alert.length) showHealthToast(alert, counts);
  else closeHealthToast();
}

async function runCheck(route: string, gen: number, retried: boolean) {
  if (gen !== scheduleGen || routeKey() !== route) return;
  const failed = evaluateHealth(collectHealthCounts());
  if (failed.length && !retried) {
    retryTimer = window.setTimeout(() => { void runCheck(route, gen, true); }, RETRY_WAIT_MS);
    return;
  }
  await finishCheck(route, gen);
}

export function scheduleHealthCheck() {
  const gen = ++scheduleGen;
  window.clearTimeout(firstTimer);
  window.clearTimeout(retryTimer);
  closeHealthToast();
  const route = routeKey();
  const arm = () => {
    firstTimer = window.setTimeout(() => { void runCheck(route, gen, false); }, FIRST_WAIT_MS);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', arm, { once: true });
  } else {
    arm();
  }
}
