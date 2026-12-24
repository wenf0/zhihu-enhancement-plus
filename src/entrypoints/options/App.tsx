import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  APPEARANCE_KEYS,
  BLOCK_TYPE_KEYS,
  FEEDBACK_KEYS,
  MENU_ITEMS,
  READING_KEYS,
} from '@/lib/defaults';
import { type FilterMode, type TasteEntry, type TastePrefs } from '@/lib/types';
import { downloadJsonFile, parseWords, uniqueWords } from '@/lib/utils';
import { settingsExportFilename } from '@/lib/storage';
import { useSettings } from '@/lib/use-settings';
import { EXT_VERSION } from '@/lib/version';
import {
  parseTasteImport,
  serializeTasteBackup,
  tasteExportFilename,
} from '@/lib/taste-io';
import { buildCategoryDislikeStats, hasCategoryDislikeSignal, type CategoryDislikeStat } from '@/lib/taste-stats';
import { LexiconPane } from './LexiconPane';
import { TopicPicker } from './TopicPicker';
import { Welcome } from './Welcome';

/** 与 src/lib/noise/taste.ts 的 TASTE_LEARNED_RANGE 保持一致 */
const LEARNED_DELTA_RANGE = [-8, 12] as const;

function clampLearnedDelta(n: number) {
  return Math.max(LEARNED_DELTA_RANGE[0], Math.min(LEARNED_DELTA_RANGE[1], n));
}

function emptyTasteEntry(): TasteEntry {
  return { like: 0, dislike: 0, delta: 0 };
}

function mergeTasteEntries(a: TasteEntry, b: TasteEntry): TasteEntry {
  return {
    like: (a.like || 0) + (b.like || 0),
    dislike: (a.dislike || 0) + (b.dislike || 0),
    delta: clampLearnedDelta((a.delta || 0) + (b.delta || 0)),
  };
}

function formatDelta(n: number) {
  return n > 0 ? `+${n}` : String(n);
}

function sortLearnedEntries(learned: Record<string, TasteEntry>) {
  return Object.entries(learned).sort((a, b) => {
    const da = Math.abs(a[1]?.delta || 0);
    const db = Math.abs(b[1]?.delta || 0);
    if (db !== da) return db - da;
    return a[0].localeCompare(b[0], 'zh');
  });
}

function LearnedWordTags({
  items,
  onRename,
  onDelta,
  onDelete,
}: {
  items: Array<[string, TasteEntry]>;
  onRename: (from: string, to: string) => void;
  onDelta: (word: string, delta: number) => void;
  onDelete: (word: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (editing) setDraft(editing);
  }, [editing]);

  useEffect(() => {
    if (editing && !items.some(([word]) => word === editing)) setEditing(null);
  }, [items, editing]);

  const commitRename = () => {
    if (!editing) return;
    const next = draft.replace(/\s+/g, '').trim();
    if (!next || next === editing) {
      setDraft(editing);
      setEditing(null);
      return;
    }
    onRename(editing, next);
    setEditing(next);
  };

  if (!items.length) {
    return <p className="text-sm text-zinc-500">还没有口味新词。在信息流点「喜欢 / 不感兴趣」或标题上的实词，或上方手动添加。</p>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {items.map(([word, entry]) => {
        if (editing === word) {
          return (
            <div
              key={word}
              className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-zinc-300 bg-white py-0.5 pr-1 pl-2 shadow-sm"
            >
              <input
                autoFocus
                className="h-6 w-24 min-w-0 border-0 bg-transparent text-xs outline-none"
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRename();
                  }
                  if (e.key === 'Escape') setEditing(null);
                }}
                aria-label="编辑口味词"
              />
              <button
                type="button"
                className="h-5 w-5 rounded-full text-xs text-zinc-500 hover:bg-zinc-100 disabled:opacity-40"
                disabled={(entry.delta || 0) <= LEARNED_DELTA_RANGE[0]}
                onClick={() => onDelta(word, (entry.delta || 0) - 1)}
              >
                −
              </button>
              <span className="min-w-6 text-center text-xs tabular-nums text-zinc-600">{formatDelta(entry.delta || 0)}</span>
              <button
                type="button"
                className="h-5 w-5 rounded-full text-xs text-zinc-500 hover:bg-zinc-100 disabled:opacity-40"
                disabled={(entry.delta || 0) >= LEARNED_DELTA_RANGE[1]}
                onClick={() => onDelta(word, (entry.delta || 0) + 1)}
              >
                +
              </button>
              <button
                type="button"
                className="rounded-full px-1.5 text-xs text-red-600 hover:bg-red-50"
                onClick={() => {
                  onDelete(word);
                  setEditing(null);
                }}
              >
                删除
              </button>
              <button
                type="button"
                className="rounded-full bg-zinc-900 px-2 py-0.5 text-xs text-white hover:bg-zinc-800"
                onClick={commitRename}
              >
                完成
              </button>
            </div>
          );
        }

        return (
          <button
            key={word}
            type="button"
            title="点击编辑或删除"
            onClick={() => setEditing(word)}
            className="rounded-full"
          >
            <Badge className="cursor-pointer transition hover:bg-zinc-200">
              {word} {formatDelta(entry.delta || 0)}
            </Badge>
          </button>
        );
      })}
    </div>
  );
}

function NameTags({
  names,
  empty,
  editLabel,
  onRename,
  onDelete,
}: {
  names: string[];
  empty: string;
  editLabel: string;
  onRename: (from: string, to: string) => void;
  onDelete: (name: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (editing) setDraft(editing);
  }, [editing]);

  useEffect(() => {
    if (editing && !names.includes(editing)) setEditing(null);
  }, [names, editing]);

  const commitRename = () => {
    if (!editing) return;
    const next = draft.replace(/\s+/g, '').trim();
    if (!next || next === editing) {
      setDraft(editing);
      setEditing(null);
      return;
    }
    onRename(editing, next);
    setEditing(next);
  };

  if (!names.length) {
    return <p className="text-sm text-zinc-500">{empty}</p>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {names.map(name => {
        if (editing === name) {
          return (
            <div
              key={name}
              className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-zinc-300 bg-white py-0.5 pr-1 pl-2 shadow-sm"
            >
              <input
                autoFocus
                className="h-6 w-28 min-w-0 border-0 bg-transparent text-xs outline-none"
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRename();
                  }
                  if (e.key === 'Escape') setEditing(null);
                }}
                aria-label={editLabel}
              />
              <button
                type="button"
                className="rounded-full px-1.5 text-xs text-red-600 hover:bg-red-50"
                onClick={() => {
                  onDelete(name);
                  setEditing(null);
                }}
              >
                删除
              </button>
              <button
                type="button"
                className="rounded-full bg-zinc-900 px-2 py-0.5 text-xs text-white hover:bg-zinc-800"
                onClick={commitRename}
              >
                完成
              </button>
            </div>
          );
        }

        return (
          <button
            key={name}
            type="button"
            title="点击编辑或删除"
            onClick={() => setEditing(name)}
            className="rounded-full"
          >
            <Badge className="cursor-pointer transition hover:bg-zinc-200">{name}</Badge>
          </button>
        );
      })}
    </div>
  );
}

function CategoryDislikeBars({ rows }: { rows: CategoryDislikeStat[] }) {
  if (!hasCategoryDislikeSignal(rows)) {
    return (
      <p className="text-sm text-zinc-500">
        在信息流点「不感兴趣」后，这里会按噪音分类汇总你更不想看的类别。
      </p>
    );
  }

  const data = rows.filter(row => row.score > 0);
  const height = Math.max(220, data.length * 36 + 48);

  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          layout="vertical"
          data={data}
          margin={{ top: 8, right: 16, bottom: 8, left: 8 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e4e4e7" />
          <XAxis type="number" allowDecimals={false} tick={{ fill: '#71717a', fontSize: 12 }} />
          <YAxis
            type="category"
            dataKey="name"
            width={88}
            tick={{ fill: '#3f3f46', fontSize: 12 }}
          />
          <Tooltip
            cursor={{ fill: '#f4f4f5' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0]?.payload as CategoryDislikeStat;
              if (!row) return null;
              return (
                <div className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs shadow-sm">
                  <p className="font-medium text-zinc-900">{row.name}</p>
                  <p className="mt-1 text-zinc-600">不想看的程度 {row.score}</p>
                  <p className="text-zinc-500">
                    话题 {formatDelta(row.catDelta)} · 词 +{row.wordDelta}
                  </p>
                  <p className="text-zinc-500">不感兴趣 {row.dislike} 次 · 喜欢 {row.like} 次</p>
                </div>
              );
            }}
          />
          <Bar dataKey="catPart" stackId="dislike" fill="#18181b" name="分类增量" radius={[0, 0, 0, 0]} barSize={18} />
          <Bar dataKey="wordDelta" stackId="dislike" fill="#a1a1aa" name="词增量" radius={[0, 4, 4, 0]} barSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const SHORT_EXPAND_CHAR_OPTIONS = [200, 300, 450, 700, 1000];

type Pane = 'filter' | 'reading' | 'appearance' | 'data';
type Advanced = 'taste' | 'lexicon' | 'segment';

const NAV: Array<{ id: Pane; title: string; desc: string }> = [
  { id: 'filter', title: '过滤', desc: '不想看的话题、类型和用户' },
  { id: 'reading', title: '阅读', desc: '收起、时间、标签' },
  { id: 'appearance', title: '外观', desc: '配色、侧栏、标签页' },
  { id: 'data', title: '数据', desc: '备份、导入、恢复默认' },
];

const ADVANCED: Array<{ id: Advanced; title: string }> = [
  { id: 'taste', title: '口味' },
  { id: 'lexicon', title: '词库' },
  { id: 'segment', title: '分词' },
];

const FILTER_MODES: Array<{ id: FilterMode; title: string; desc: string }> = [
  { id: 'off', title: '只打分', desc: '只标出分数，信息流不变' },
  { id: 'demote', title: '仅降权', desc: '变淡，但仍看得到' },
  { id: 'hide', title: '隐藏', desc: '分数高的移出信息流，可随时恢复' },
];

function ToggleList({ keys, values, setBool }: {
  keys: string[];
  values: Record<string, unknown>;
  setBool: (key: string, value: boolean) => Promise<void>;
}) {
  return (
    <div className="space-y-3">
      {keys.map(key => {
        const item = MENU_ITEMS.find(x => x.key === key);
        if (!item) return null;
        return (
          <Card key={key}>
            <CardContent className="flex items-center justify-between gap-6 py-4">
              <div>
                <div className="font-semibold">{item.label}</div>
                <p className="mt-1 text-sm text-zinc-500">{item.tip}</p>
              </div>
              <Switch checked={!!values[key]} onCheckedChange={on => void setBool(key, on)} />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

export function App() {
  const settings = useSettings();
  const [pane, setPane] = useState<Pane>('filter');
  const [advanced, setAdvanced] = useState<Advanced>('taste');
  const [welcome, setWelcome] = useState(location.hash === '#welcome');
  const [userDraft, setUserDraft] = useState('');
  const [segmentDraft, setSegmentDraft] = useState('');
  const [importDraft, setImportDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [tasteDraft, setTasteDraft] = useState('');
  const [tasteImportDraft, setTasteImportDraft] = useState('');

  const learnedList = useMemo(
    () => sortLearnedEntries(settings.taste.learned || {}),
    [settings.taste.learned],
  );
  const categoryDislikeStats = useMemo(
    () => buildCategoryDislikeStats(settings.taste, settings.lexicon),
    [settings.taste, settings.lexicon],
  );

  const patchLearned = (mutate: (learned: Record<string, TasteEntry>) => void) => {
    const next: TastePrefs = {
      ...settings.taste,
      learned: { ...(settings.taste.learned || {}) },
    };
    mutate(next.learned);
    void settings.updateTaste(next);
  };

  const addSegmentWords = () => {
    const parsed = uniqueWords(parseWords(segmentDraft));
    const added = parsed.filter(word => word.length >= 2);
    if (added.length < parsed.length) setNotice('单个字不用添加，已跳过');
    if (added.length) void settings.setSegmentWords(uniqueWords([...settings.segmentWords, ...added]));
    setSegmentDraft('');
  };

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!settings.ready) {
    return <div className="p-10 text-sm text-zinc-500">正在读取 chrome.storage…</div>;
  }

  if (welcome && settings.lexicon) {
    return (
      <Welcome
        lexicon={settings.lexicon}
        initialOff={settings.catsOff}
        onSave={settings.setCatsOff}
        onDone={() => {
          history.replaceState(null, '', location.pathname);
          setWelcome(false);
        }}
      />
    );
  }

  const filter = (settings.values.menu_blockKeywords || 'off') as FilterMode;
  const shortExpandChars = Number(settings.values.menu_autoExpandShortChars) || 450;

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl">
      <aside className="sticky top-0 flex h-screen w-64 flex-col border-r border-zinc-200 bg-white p-5">
        <p className="text-[11px] tracking-[0.16em] text-zinc-400 uppercase">Extension</p>
        <h1 className="mt-1 text-xl font-semibold">知乎增强优化</h1>
        <p className="mt-1 text-xs text-zinc-500">v{EXT_VERSION} · Manifest V3</p>
        <nav className="mt-6 flex flex-1 flex-col gap-1 overflow-auto">
          {NAV.map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPane(item.id)}
              className={`rounded-xl px-3 py-2.5 text-left ${pane === item.id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}
            >
              <strong className="block text-sm font-semibold">{item.title}</strong>
              <span className={`text-xs ${pane === item.id ? 'text-white/70' : 'text-zinc-400'}`}>{item.desc}</span>
            </button>
          ))}
        </nav>
        <a
          href="https://github.com/wenf0/zhihu-enhancement-plus/issues"
          target="_blank"
          rel="noreferrer"
          className="mt-4 text-xs text-zinc-400 transition hover:text-zinc-700"
        >
          反馈 / Issue
        </a>
      </aside>
      <main className="flex-1 p-8">
        {notice && (
          <button
            type="button"
            className="sticky top-4 z-10 mb-4 block w-full rounded-xl bg-zinc-900 px-4 py-2 text-left text-sm text-white"
            onClick={() => setNotice('')}
            title="点击关闭"
          >
            {notice}
          </button>
        )}

        {pane === 'appearance' && (
          <section>
            <h2 className="mb-4 text-2xl font-semibold">外观</h2>
            <ToggleList keys={APPEARANCE_KEYS} values={settings.values} setBool={settings.setBool} />
          </section>
        )}

        {pane === 'reading' && (
          <section className="space-y-4">
            <h2 className="text-2xl font-semibold">阅读</h2>
            <ToggleList keys={READING_KEYS} values={settings.values} setBool={settings.setBool} />
            <Card>
              <CardHeader>
                <CardTitle>短内容字数上限</CardTitle>
                <CardDescription>自动展开后全文超过这个字数就收回，只留摘要。</CardDescription>
              </CardHeader>
              <CardContent className="flex gap-2">
                {SHORT_EXPAND_CHAR_OPTIONS.map(n => (
                  <Button
                    key={n}
                    variant={shortExpandChars === n ? 'default' : 'outline'}
                    onClick={() => void settings.setNumber('menu_autoExpandShortChars', n)}
                  >
                    {n} 字
                  </Button>
                ))}
              </CardContent>
            </Card>
          </section>
        )}

        {pane === 'filter' && (
          <section className="space-y-10">
            <div className="space-y-4">
              <h2 className="text-2xl font-semibold">过滤</h2>
              <ToggleList keys={['menu_noiseScore']} values={settings.values} setBool={settings.setBool} />
              <div className="grid gap-2 sm:grid-cols-3">
                {FILTER_MODES.map(mode => (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={filter === mode.id}
                    onClick={() => void settings.setFilter(mode.id)}
                    className={`rounded-xl border px-4 py-3 text-left ${filter === mode.id ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white hover:border-zinc-400'}`}
                  >
                    <span className="block text-sm font-semibold">{mode.title}</span>
                    <span className={`mt-1 block text-xs ${filter === mode.id ? 'text-white/70' : 'text-zinc-500'}`}>{mode.desc}</span>
                  </button>
                ))}
              </div>
            </div>
            {settings.lexicon && (
              <div className="space-y-4">
                <h3 className="text-lg font-semibold">不想看的话题</h3>
                <TopicPicker
                  lexicon={settings.lexicon}
                  off={settings.catsOff}
                  onChange={ids => void settings.setCatsOff(ids)}
                />
              </div>
            )}
            <div className="space-y-4">
              <h3 className="text-lg font-semibold">信息流里的按钮</h3>
              <ToggleList keys={FEEDBACK_KEYS} values={settings.values} setBool={settings.setBool} />
            </div>
            <div className="space-y-4">
              <h3 className="text-lg font-semibold">直接隐藏的内容类型</h3>
              <p className="text-sm text-zinc-500">不看分数，打开就整类隐藏。</p>
              <ToggleList keys={BLOCK_TYPE_KEYS} values={settings.values} setBool={settings.setBool} />
            </div>
            <div className="space-y-4">
              <h3 className="text-lg font-semibold">屏蔽用户</h3>
              <ToggleList keys={['menu_blockUsers']} values={settings.values} setBool={settings.setBool} />
              <Card>
                <CardContent className="space-y-3">
                  <p className="text-sm text-zinc-500">共 {settings.users.length} 人 · 点击标签可改名或删除</p>
                  <div className="flex gap-2">
                    <Input
                      value={userDraft}
                      onChange={e => setUserDraft(e.target.value)}
                      placeholder="用户名，逗号分隔"
                      onKeyDown={e => {
                        if (e.key !== 'Enter') return;
                        e.preventDefault();
                        const added = uniqueWords(parseWords(userDraft));
                        if (!added.length) return;
                        void settings.setUsers(uniqueWords([...settings.users, ...added]));
                        setUserDraft('');
                      }}
                    />
                    <Button onClick={() => {
                      const added = uniqueWords(parseWords(userDraft));
                      if (!added.length) return;
                      void settings.setUsers(uniqueWords([...settings.users, ...added]));
                      setUserDraft('');
                    }}>添加</Button>
                  </div>
                </CardContent>
              </Card>
              <NameTags
                names={settings.users}
                empty="还没有屏蔽用户。上方可添加用户名。"
                editLabel="编辑用户名"
                onRename={(from, to) => {
                  const next = settings.users
                    .map(name => (name === from ? to : name))
                    .filter((name, index, list) => list.findIndex(x => x.toLowerCase() === name.toLowerCase()) === index);
                  void settings.setUsers(next);
                }}
                onDelete={name => {
                  void settings.setUsers(settings.users.filter(x => x !== name));
                }}
              />
            </div>
            <details className="rounded-2xl border border-zinc-200 p-5">
              <summary className="cursor-pointer text-lg font-semibold">
                高级
                <span className="ml-2 text-sm font-normal text-zinc-500">口味记录、词库权重和分词，平时不用动</span>
              </summary>
              <div className="mt-5 space-y-5">
                <div className="flex gap-2">
                  {ADVANCED.map(item => (
                    <Button
                      key={item.id}
                      variant={advanced === item.id ? 'default' : 'outline'}
                      onClick={() => setAdvanced(item.id)}
                    >
                      {item.title}
                    </Button>
                  ))}
                </div>
                {advanced === 'taste' && (
                  <section className="space-y-4">
                    <h2 className="text-lg font-semibold">口味学习</h2>
                    <Card>
                      <CardContent className="space-y-3">
                        <p>已记录 {settings.taste.clicks} 次喜欢 / 不感兴趣。</p>
                        <p className="text-sm text-zinc-500">
                          噪音词 {Object.keys(settings.taste.words).length} · 分类 {Object.keys(settings.taste.cats).length} · 新词 {learnedList.length}
                          {' · '}点击标签可改词、调权或删除；不喜欢略强于喜欢，重复点击增量会减弱
                        </p>
                        <div className="flex gap-2">
                          <Input
                            value={tasteDraft}
                            onChange={e => setTasteDraft(e.target.value)}
                            placeholder="手动添加词，逗号或换行分隔"
                            onKeyDown={e => {
                              if (e.key !== 'Enter') return;
                              e.preventDefault();
                              const added = uniqueWords(parseWords(tasteDraft));
                              if (!added.length) return;
                              patchLearned(learned => {
                                for (const word of added) {
                                  if (learned[word]) continue;
                                  learned[word] = { ...emptyTasteEntry(), delta: -1, like: 1 };
                                }
                              });
                              setTasteDraft('');
                            }}
                          />
                          <Button onClick={() => {
                            const added = uniqueWords(parseWords(tasteDraft));
                            if (!added.length) return;
                            patchLearned(learned => {
                              for (const word of added) {
                                if (learned[word]) continue;
                                learned[word] = { ...emptyTasteEntry(), delta: -1, like: 1 };
                              }
                            });
                            setTasteDraft('');
                          }}>添加</Button>
                          <Button variant="outline" onClick={() => void settings.resetTaste()}>清空</Button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="outline"
                            onClick={() => downloadJsonFile(
                              tasteExportFilename(),
                              JSON.stringify(serializeTasteBackup(settings.taste), null, 2),
                            )}
                          >
                            导出口味
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                    <Card>
                      <CardHeader>
                        <CardTitle>不想看的类别</CardTitle>
                        <CardDescription>
                          横向条越长越不想看。深色为分类口味增量，灰色为落入该分类词表的词增量（含口味新词）。
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <CategoryDislikeBars rows={categoryDislikeStats} />
                      </CardContent>
                    </Card>
                    <Card>
                      <CardHeader>
                        <CardTitle>导入口味</CardTitle>
                        <CardDescription>
                          支持口味备份、完整设置 JSON、旧关键词备份，或纯词数组。合并会累加已有词；替换会整份覆盖口味。
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <Textarea
                          value={tasteImportDraft}
                          onChange={e => setTasteImportDraft(e.target.value)}
                          placeholder="粘贴 JSON"
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button onClick={async () => {
                            try {
                              const result = parseTasteImport(tasteImportDraft, settings.taste, 'merge');
                              await settings.updateTaste(result.taste);
                              setNotice(`已合并口味（${result.source}）· ${result.added} 项`);
                              setTasteImportDraft('');
                            } catch {
                              setNotice('导入口味失败：JSON 格式不对');
                            }
                          }}>合并导入</Button>
                          <Button variant="outline" onClick={async () => {
                            try {
                              const result = parseTasteImport(tasteImportDraft, settings.taste, 'replace');
                              await settings.updateTaste(result.taste);
                              setNotice(`已替换口味（${result.source}）· ${result.added} 项`);
                              setTasteImportDraft('');
                            } catch {
                              setNotice('导入口味失败：JSON 格式不对');
                            }
                          }}>替换导入</Button>
                        </div>
                      </CardContent>
                    </Card>
                    <LearnedWordTags
                      items={learnedList}
                      onRename={(from, to) => {
                        patchLearned(learned => {
                          if (!learned[from] || from === to) return;
                          const cur = learned[from];
                          delete learned[from];
                          learned[to] = learned[to] ? mergeTasteEntries(learned[to], cur) : cur;
                        });
                      }}
                      onDelta={(target, delta) => {
                        patchLearned(learned => {
                          const cur = learned[target];
                          if (!cur) return;
                          learned[target] = {
                            ...cur,
                            delta: clampLearnedDelta(delta),
                          };
                        });
                      }}
                      onDelete={target => {
                        patchLearned(learned => {
                          delete learned[target];
                        });
                      }}
                    />
                  </section>
                )}
                {advanced === 'lexicon' && settings.lexicon && (
                  <LexiconPane
                    lexicon={settings.lexicon}
                    onSave={data => settings.updateLexicon(data)}
                    onReset={() => settings.resetLexicon()}
                  />
                )}
                {advanced === 'segment' && (
                  <section className="space-y-4">
                    <h2 className="text-lg font-semibold">自定义分词</h2>
                    <Card>
                      <CardContent className="space-y-3">
                        <p className="text-sm text-zinc-500">
                          标题里的词被切散时，把完整的词填进来，例如「打工人」。只影响切分，不改噪音分和口味。
                        </p>
                        <p className="text-sm text-zinc-500">共 {settings.segmentWords.length} 个 · 点击标签可改词或删除</p>
                        <div className="flex gap-2">
                          <Input
                            value={segmentDraft}
                            onChange={e => setSegmentDraft(e.target.value)}
                            placeholder="完整的词，逗号分隔"
                            onKeyDown={e => {
                              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                              e.preventDefault();
                              addSegmentWords();
                            }}
                          />
                          <Button onClick={addSegmentWords}>添加</Button>
                        </div>
                      </CardContent>
                    </Card>
                    <NameTags
                      names={settings.segmentWords}
                      empty="还没有自定义分词。"
                      editLabel="编辑分词"
                      onRename={(from, to) => {
                        if (to.length < 2) {
                          setNotice('分词至少两个字');
                          return;
                        }
                        void settings.setSegmentWords(uniqueWords(settings.segmentWords.map(word => (word === from ? to : word))));
                      }}
                      onDelete={word => {
                        void settings.setSegmentWords(settings.segmentWords.filter(x => x !== word));
                      }}
                    />
                  </section>
                )}
              </div>
            </details>
          </section>
        )}

        {pane === 'data' && (
          <section className="space-y-4">
            <h2 className="text-2xl font-semibold">数据</h2>
            <Card>
              <CardContent className="flex flex-wrap gap-2">
                <Button onClick={() => downloadJsonFile(settingsExportFilename(), settings.exportText())}>导出 JSON</Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(settings.exportText());
                      setNotice('已复制当前配置 JSON');
                    } catch {
                      setNotice('复制失败，请手动全选复制下方 JSON');
                    }
                  }}
                >
                  复制 JSON
                </Button>
                <Button variant="outline" onClick={() => void settings.resetAll()}>恢复默认</Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>当前配置</CardTitle>
                <CardDescription>实时反映本地 chrome.storage 导出快照，改设置后这里会跟着变。</CardDescription>
              </CardHeader>
              <CardContent>
                <Textarea
                  readOnly
                  value={settings.exportText()}
                  className="min-h-80 font-mono text-xs"
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>导入</CardTitle>
                <CardDescription>粘贴本扩展导出的 settings JSON。</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Textarea value={importDraft} onChange={e => setImportDraft(e.target.value)} placeholder="粘贴 JSON" />
                <Button onClick={async () => {
                  try {
                    const n = await settings.importText(importDraft);
                    setNotice(`已导入 ${n} 项`);
                    setImportDraft('');
                  } catch {
                    setNotice('导入失败：JSON 格式不对');
                  }
                }}>导入</Button>
              </CardContent>
            </Card>
          </section>
        )}
      </main>
    </div>
  );
}
