export type FilterMode = 'off' | 'demote' | 'hide';
export type MenuKind = 'users' | 'filter' | 'group' | 'lexicon' | 'hidden' | 'chars';

export interface MenuItem {
  key: string;
  label: string;
  tip: string;
  def: boolean | number | string | string[];
  kind?: MenuKind;
  children?: string[];
}

export interface TasteEntry {
  like: number;
  dislike: number;
  delta: number;
}

export interface TitleWordMark {
  step: number;
  fieldDelta: number;
  lexicon: boolean;
}

/** [哪张表, 词或分类 id, 实际增量] */
export type TasteStep = ['words' | 'cats' | 'value' | 'learned', string, number];

export interface TastePrefs {
  words: Record<string, TasteEntry>;
  cats: Record<string, TasteEntry>;
  value: Record<string, TasteEntry>;
  learned: Record<string, TasteEntry>;
  actions: Record<string, 'like' | 'dislike'>;
  /** 每张卡片的反馈实际改了哪些词、各改多少，撤销时原样退回。 */
  steps: Record<string, TasteStep[]>;
  /** 标题实词自己点过的不喜欢。撤销时只退这一笔，不动「不感兴趣」写入的权重。 */
  titleMarks: Record<string, TitleWordMark>;
  clicks: number;
}

export interface LexiconCat {
  id: string;
  name: string;
  c: number;
  words: Record<string, number>;
  excludes: string[];
}

export interface LexiconData {
  cats: Record<string, LexiconCat>;
  emotion: Record<string, number>;
  controversy: string[];
  clickbait: string[];
  value: Record<string, number>;
}

export interface SettingsValues {
  [key: string]: unknown;
}

export interface SettingsSnapshot {
  v: 1;
  kind: typeof SETTINGS_KIND;
  script: string;
  t: number;
  values: SettingsValues;
}

export const SETTINGS_KIND = 'zhihu-enhancement-plus-settings';
export const LEXICON_KEY = 'noise_lexicon_v1';
export const TASTE_KEY = 'noise_taste_v1';
/** 用户手填的分词，只影响切分 */
export const SEGMENT_WORDS_KEY = 'menu_customSegmentWords';
/** 用户没勾选的话题（分类 id），这些分类不参与打分 */
export const NOISE_CATS_OFF_KEY = 'menu_noiseCatsOff';
export const USERS_OFF_KEY = 'menu_customBlockUsersOff';

/** 已移除的自定义关键词相关 key，加载时清掉本地残留 */
export const REMOVED_KEYWORD_KEYS = [
  'menu_customBlockKeywords',
  'menu_customBlockKeywordsOff',
  'menu_customBlockKeywordsLevel',
  'menu_customBlockKeywordsLevels',
  'menu_kw_pack_v1',
] as const;
