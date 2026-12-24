import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { LexiconData } from '@/lib/types';
import { TopicPicker } from './TopicPicker';

/** 首次安装只问一件事。直接关掉页面也没关系，会按默认勾选生效。 */
export function Welcome({ lexicon, initialOff, onSave, onDone }: {
  lexicon: LexiconData;
  initialOff: string[];
  onSave: (off: string[]) => Promise<void>;
  onDone: () => void;
}) {
  const [off, setOff] = useState(initialOff);
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-8 py-16">
      <div>
        <p className="text-sm text-zinc-500">知乎增强优化已装好</p>
        <h1 className="mt-1 text-3xl font-semibold">你不想在知乎看到什么？</h1>
        <p className="mt-3 text-sm text-zinc-500">
          选中的话题会在信息流里变淡，不会消失。已按常见情况选好，点一下可以取消，以后也能随时改。
        </p>
      </div>
      <TopicPicker lexicon={lexicon} off={off} onChange={setOff} />
      <div className="flex gap-3">
        <Button onClick={async () => {
          await onSave(off);
          location.href = 'https://www.zhihu.com/';
        }}>完成，打开知乎</Button>
        <Button variant="outline" onClick={async () => {
          await onSave(off);
          onDone();
        }}>查看全部设置</Button>
      </div>
    </main>
  );
}
