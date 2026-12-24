import JiebaWasm from './jieba-glue.js';
import { runtime } from '../content/state';
import { customSegmentWords } from '../storage';
import { SEGMENT_WORDS } from './segment-words';

export const JIEBA_LEARN_POS = new Set(['n', 'nr', 'nrfg', 'nrt', 'ns', 'nt', 'nz', 'nw', 'vn', 'an', 'a', 'eng']);
export const JIEBA_STOPWORDS = new Set([
  '的', '了', '是', '在', '我', '有', '和', '就', '不', '人', '都', '一', '一个', '上', '也', '很', '到', '说', '要', '去', '你',
  '会', '着', '没有', '看', '好', '自己', '这', '他', '她', '它', '我们', '他们', '什么', '怎么', '如何', '为什么', '这个', '那个',
  '可以', '还是', '因为', '所以', '如果', '但是', '然后', '而且', '或者', '只是', '已经', '现在', '时候', '一样', '这样', '那么',
  '这么', '一些', '还有', '不是', '就是', '还', '能', '对', '把', '被', '让', '给', '从', '为', '与', '及', '等', '中', '后',
  '前', '里', '外', '下', '多', '少', '更', '最', '太', '非常', '真的', '觉得', '应该', '可能', '知乎', '问题', '回答', '谢邀',
  '楼主', '题主', '评论', '点赞', '收藏', '关注', '分享', 'http', 'https', 'www', 'com', 'the', 'and', 'for', 'you',
]);

export let jiebaReady = false;
export let jiebaUnavailable = false;
export let jiebaPromise: Promise<boolean> | null = null;
export const jiebaTokenCache = new Map<string, string[]>();
export const jiebaSetCache = new Map<string, Set<string>>();
export const jiebaTagCache = new Map<string, Array<{ word: string; tag: string }>>();

/** 已写进当前结巴实例的词 → 词频。undefined 表示用结巴建议的最小词频。 */
const jiebaDictApplied = new Map<string, number | undefined>();
let jiebaModule: WebAssembly.Module | null = null;
let customWordSet = new Set<string>();

/** 词库词和用户手填的词必须整词切出 */
const FORCED_FREQ = 20000;

async function loadJiebaWasmBytes() {
  const url = browser.runtime.getURL('/jieba_rs_wasm_bg.wasm');
  const res = await fetch(url);
  if (!res.ok) throw new Error('jieba wasm HTTP ' + res.status);
  return res.arrayBuffer();
}

export function ensureJieba() {
  if (jiebaReady) return Promise.resolve(true);
  if (jiebaUnavailable) return Promise.resolve(false);
  if (jiebaPromise) return jiebaPromise;
  jiebaPromise = (async () => {
    const bytes = await loadJiebaWasmBytes();
    jiebaModule = await WebAssembly.compile(bytes);
    JiebaWasm.initSync({ module: jiebaModule });
    jiebaReady = true;
    clearJiebaCaches();
    syncJiebaUserDict();
    return true;
  })().catch(err => {
    console.warn('[知乎增强] 结巴分词加载失败，改用边界匹配', err);
    jiebaUnavailable = true;
    jiebaPromise = null;
    return false;
  });
  return jiebaPromise;
}

export function clearJiebaCaches() {
  jiebaTokenCache.clear();
  jiebaSetCache.clear();
  jiebaTagCache.clear();
}

/** 按优先级从低到高合并：补充词典、学到的词、词库、自定义分词。 */
function wantedDict() {
  const dict = new Map<string, number | undefined>();
  const put = (word: string, freq?: number) => {
    const t = String(word || '').trim();
    if (t.length >= 2) dict.set(t, freq);
  };
  for (const word of SEGMENT_WORDS) put(word);
  for (const word of runtime.learnedWords) put(word);
  const idx = runtime.noiseIndex as {
    cats: Array<{ words: Array<{ k: string }>; excludes: string[] }>;
    emotion: Array<{ k: string }>;
    controversy: string[];
    clickbait: string[];
    value: Array<{ k: string }>;
  } | null;
  if (idx) {
    for (const cat of idx.cats) {
      for (const item of cat.words) put(item.k, FORCED_FREQ);
      for (const ex of cat.excludes) put(ex, FORCED_FREQ);
    }
    for (const item of idx.emotion) put(item.k, FORCED_FREQ);
    for (const word of idx.controversy) put(word, FORCED_FREQ);
    for (const word of idx.clickbait) put(word, FORCED_FREQ);
    for (const item of idx.value) put(item.k, FORCED_FREQ);
  }
  customWordSet = new Set();
  for (const word of customSegmentWords()) {
    customWordSet.add(word.toLowerCase());
    // 结巴区分大小写，标题里两种写法都可能出现
    for (const form of [word, word.toLowerCase(), word.toUpperCase()]) put(form, FORCED_FREQ);
  }
  return dict;
}

/** 让结巴词典与当前设置一致。有词被删掉或改了词频时换新实例，删除才会立刻生效。 */
export function syncJiebaUserDict() {
  if (!jiebaReady || !jiebaModule) return;
  const dict = wantedDict();
  let changed = false;
  for (const [word, freq] of jiebaDictApplied) {
    if (dict.has(word) && dict.get(word) === freq) continue;
    JiebaWasm.reset();
    JiebaWasm.initSync({ module: jiebaModule });
    jiebaDictApplied.clear();
    changed = true;
    break;
  }
  for (const [word, freq] of dict) {
    if (jiebaDictApplied.has(word)) continue;
    JiebaWasm.add_word(word, freq, 'n');
    jiebaDictApplied.set(word, freq);
    changed = true;
  }
  if (changed) clearJiebaCaches();
}

export function cutNoiseTokens(text: string) {
  if (!jiebaReady) return null;
  let cached = jiebaTokenCache.get(text);
  if (!cached) {
    cached = JiebaWasm.cut(text, true)
      .map(tok => String(tok).toLowerCase())
      .filter(tok => tok && !/^\s+$/.test(tok));
    if (jiebaTokenCache.size > 400) jiebaTokenCache.clear();
    jiebaTokenCache.set(text, cached);
  }
  return cached;
}

export function noiseTokenSet(text: string) {
  const raw = String(text || '');
  if (!raw) return null;
  if (!jiebaReady) return null;
  let cached = jiebaSetCache.get(raw);
  if (cached) return cached;
  const tokens = cutNoiseTokens(raw);
  if (!tokens) return null;
  const set = new Set(tokens);
  const maxLen = ((runtime.noiseIndex as { maxTermLen?: number } | null)?.maxTermLen) || 16;
  for (let i = 0; i < tokens.length; i++) {
    const start = tokens[i];
    if (!start) continue;
    let acc = start;
    for (let j = i + 1; j < tokens.length; j++) {
      const next = tokens[j];
      if (!next) continue;
      acc += next;
      if (acc.length > maxLen) break;
      set.add(acc);
    }
  }
  try {
    if (typeof JiebaWasm.cut_for_search === 'function') {
      for (const tok of JiebaWasm.cut_for_search(raw, true)) {
        const t = String(tok).toLowerCase();
        if (t) set.add(t);
      }
    }
  } catch { /* search cut optional */ }
  if (jiebaSetCache.size > 400) jiebaSetCache.clear();
  jiebaSetCache.set(raw, set);
  return set;
}

export function jiebaTagTokens(text: string) {
  if (!jiebaReady || typeof JiebaWasm.tag !== 'function') return [];
  const raw = String(text || '');
  const cached = jiebaTagCache.get(raw);
  if (cached) return cached;
  let tagged: Array<{ word: string; tag: string }> = [];
  try {
    tagged = JiebaWasm.tag(raw, true).map(item => {
      if (item && typeof item === 'object') {
        return { word: String(item.word || '').toLowerCase(), tag: String(item.tag || item.flag || '') };
      }
      const s = String(item || '');
      const i = s.lastIndexOf('/');
      return i > 0 ? { word: s.slice(0, i).toLowerCase(), tag: s.slice(i + 1) } : { word: s.toLowerCase(), tag: '' };
    }).filter(item => item.word);
  } catch {
    tagged = [];
  }
  if (jiebaTagCache.size > 400) jiebaTagCache.clear();
  jiebaTagCache.set(raw, tagged);
  return tagged;
}

export function isJiebaStopword(word: string) {
  const t = String(word || '').toLowerCase();
  if (!t || t.length < 2) return true;
  if (JIEBA_STOPWORDS.has(t)) return true;
  if (/^[\d.]+$/.test(t) || /^[^\u4e00-\u9fffa-z0-9]+$/i.test(t)) return true;
  return false;
}

export function canLearnJiebaToken(word: string, tag: string) {
  if (customWordSet.has(word)) return true;
  if (isJiebaStopword(word)) return false;
  if (tag && !JIEBA_LEARN_POS.has(tag)) return false;
  return true;
}

const TITLE_WORD_TAG_LIMIT = 12;

/** 标题里可点的实词，按出现顺序去重。停用词和单字不出现。 */
export function titleContentWords(text: string) {
  const tagged = jiebaTagTokens(text);
  const raw = tagged.length
    ? tagged.filter(item => canLearnJiebaToken(item.word, item.tag)).map(item => item.word)
    : (cutNoiseTokens(text) || []).filter(word => canLearnJiebaToken(word, ''));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of raw) {
    if (seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= TITLE_WORD_TAG_LIMIT) break;
  }
  return out;
}

export function noiseHasFallback(text: string, term: string) {
  if (term.length >= 2) return text.includes(term);
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(?:^|[^\\u4e00-\\u9fff])' + escaped + '(?:[^\\u4e00-\\u9fff]|$)');
  return re.test(text);
}

export function noiseHas(text: string, term: string, tokenSet?: Set<string> | null) {
  const t = String(term || '').toLowerCase();
  if (!t || !text) return false;
  if (tokenSet) return tokenSet.has(t);
  const tokens = cutNoiseTokens(text);
  if (!tokens) return noiseHasFallback(text, t);
  return (noiseTokenSet(text) || new Set(tokens)).has(t);
}

export function noiseWords(weight: number, list: string[]) {
  const out: Record<string, number> = Object.create(null);
  for (const word of list) out[word] = weight;
  return out;
}
