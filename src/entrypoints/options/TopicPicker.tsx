import type { LexiconCat, LexiconData } from '@/lib/types';

function sampleWords(cat: LexiconCat) {
  return Object.entries(cat.words).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([word]) => word).join('、');
}

/** 勾选 = 不想看。只存没勾选的分类，用户新建的分类因此默认生效。 */
export function TopicPicker({ lexicon, off, onChange }: {
  lexicon: LexiconData;
  off: string[];
  onChange: (off: string[]) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {Object.values(lexicon.cats).map(cat => {
        const on = !off.includes(cat.id);
        return (
          <button
            key={cat.id}
            type="button"
            aria-pressed={on}
            data-topic={cat.id}
            onClick={() => onChange(on ? [...off, cat.id] : off.filter(id => id !== cat.id))}
            className={`rounded-xl border px-4 py-3 text-left transition ${on ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'}`}
          >
            <span className="flex items-center justify-between text-sm font-semibold">
              {cat.name}
              <span className="text-xs font-normal">{on ? '不想看' : '照常显示'}</span>
            </span>
            <span className={`mt-1 block truncate text-xs ${on ? 'text-white/70' : 'text-zinc-400'}`}>{sampleWords(cat)}</span>
          </button>
        );
      })}
    </div>
  );
}
