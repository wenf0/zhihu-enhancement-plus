import type { FilterMode } from '../types';
import { NOISE_DEMOTE, NOISE_HIDE } from './const';

interface Hit {
  word: string;
  w: number;
  cat?: string;
}

interface TextScore {
  final: number;
  exclude: string;
  hits: {
    words: Hit[];
    learned: Hit[];
    emotion: Hit[];
    value: Hit[];
    controversy: string[];
    clickbait: string[];
  };
}

export interface FeedScore {
  final: number;
  titleScore: TextScore;
  bodyScore: TextScore;
}

const quote = (words: string[]) => [...new Set(words)].slice(0, 3).map(word => `「${word}」`).join('');

/** 贡献最大的话题，和让它命中的词 */
function topTopic(words: Hit[]) {
  const groups = new Map<string, { sum: number; hits: Hit[] }>();
  for (const hit of words) {
    if (!hit.cat || hit.w <= 0) continue;
    const group = groups.get(hit.cat) || { sum: 0, hits: [] };
    group.sum += hit.w;
    group.hits.push(hit);
    groups.set(hit.cat, group);
  }
  const best = [...groups].sort((a, b) => b[1].sum - a[1].sum)[0];
  if (!best) return null;
  return { name: best[0], words: best[1].hits.sort((a, b) => b.w - a.w).map(hit => hit.word) };
}

/** 用整句话说明为什么是这个分，最重要的在前。没有命中时返回空数组。 */
export function noiseReasons({ titleScore, bodyScore }: FeedScore): string[] {
  const inTitle = titleScore.final > 0 || !bodyScore.final;
  const { hits, exclude } = inTitle ? titleScore : bodyScore;
  const where = inTitle ? '含' : '摘要里有';
  const out: string[] = [];
  const topic = topTopic(hits.words);
  if (topic) out.push(`${where}${quote(topic.words)}，属于${topic.name}`);
  const disliked = hits.learned.filter(hit => hit.w > 0).map(hit => hit.word);
  if (disliked.length) out.push(`你表示过不喜欢${quote(disliked)}`);
  const tone = [...hits.emotion.map(hit => hit.word), ...hits.controversy, ...hits.clickbait];
  if (tone.length) out.push(`用词偏煽动：${quote(tone)}`);
  const good = [...hits.value.map(hit => hit.word), ...hits.learned.filter(hit => hit.w < 0).map(hit => hit.word)];
  if (good.length) out.push(`提到${quote(good)}，减了分`);
  if (exclude) out.push(`提到「${exclude}」，更像正经讨论，减了分`);
  return out;
}

/** 这个分数在当前过滤强度下的实际结果 */
export function noiseOutcome(score: number, mode: FilterMode) {
  if (score < NOISE_DEMOTE) return { id: 'keep', text: '正常显示' };
  if (mode === 'off') return { id: 'keep', text: '正常显示（当前只打分）' };
  if (mode === 'hide' && score >= NOISE_HIDE) return { id: 'hide', text: '已隐藏' };
  return { id: 'demote', text: '已变淡' };
}
