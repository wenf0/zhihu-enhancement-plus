import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyImportedSettings,
  defaultSettings,
  getTastePrefs,
  loadSettings,
  parseSettingsJson,
  saveTastePrefs,
  setSetting,
  snapshotSettings,
  emptyTastePrefs,
} from './storage';
import { MENU_ITEMS } from './defaults';
import { NOISE_CATS_OFF_KEY, SEGMENT_WORDS_KEY } from './types';
import type { FilterMode, SettingsValues, TastePrefs, LexiconData } from './types';
import { getActiveLexicon, saveLexicon, defaultLexicon } from './noise/lexicon';

export function useSettings() {
  const [ready, setReady] = useState(false);
  const [values, setValues] = useState<SettingsValues>({});
  const [lexicon, setLexicon] = useState<LexiconData | null>(null);
  const [taste, setTaste] = useState<TastePrefs>(emptyTastePrefs());

  const refresh = useCallback(async () => {
    const next = await loadSettings();
    setValues({ ...next });
    setLexicon(getActiveLexicon());
    setTaste(getTastePrefs());
    setReady(true);
  }, []);

  useEffect(() => {
    if (typeof browser === 'undefined' || !browser.storage) {
      const defaults = defaultSettings();
      setValues(defaults);
      setLexicon(getActiveLexicon());
      setTaste(emptyTastePrefs());
      setReady(true);
      return;
    }
    void refresh();
    const listener = () => { void refresh(); };
    browser.storage.onChanged.addListener(listener);
    return () => browser.storage.onChanged.removeListener(listener);
  }, [refresh]);

  const setBool = useCallback(async (key: string, value: boolean) => {
    await setSetting(key, value);
    setValues(prev => ({ ...prev, [key]: value }));
  }, []);

  const setNumber = useCallback(async (key: string, value: number) => {
    await setSetting(key, value);
    setValues(prev => ({ ...prev, [key]: value }));
  }, []);

  const setFilter = useCallback(async (mode: FilterMode) => {
    await setSetting('menu_blockKeywords', mode);
    setValues(prev => ({ ...prev, menu_blockKeywords: mode }));
  }, []);

  const setUsers = useCallback(async (users: string[]) => {
    await setSetting('menu_customBlockUsers', users);
    setValues(prev => ({ ...prev, menu_customBlockUsers: users }));
  }, []);

  const setSegmentWords = useCallback(async (words: string[]) => {
    await setSetting(SEGMENT_WORDS_KEY, words);
    setValues(prev => ({ ...prev, [SEGMENT_WORDS_KEY]: words }));
  }, []);

  const setCatsOff = useCallback(async (ids: string[]) => {
    await setSetting(NOISE_CATS_OFF_KEY, ids);
    setValues(prev => ({ ...prev, [NOISE_CATS_OFF_KEY]: ids }));
  }, []);

  const updateTaste = useCallback(async (next: TastePrefs) => {
    await saveTastePrefs(next);
    setTaste(next);
  }, []);

  const resetTaste = useCallback(async () => {
    const empty = emptyTastePrefs();
    await saveTastePrefs(empty);
    setTaste(empty);
  }, []);

  const updateLexicon = useCallback(async (data: LexiconData) => {
    await saveLexicon(data);
    setLexicon(getActiveLexicon());
  }, []);

  const resetLexicon = useCallback(async () => {
    await saveLexicon(defaultLexicon());
    setLexicon(getActiveLexicon());
  }, []);

  const users = useMemo(
    () => (Array.isArray(values.menu_customBlockUsers) ? values.menu_customBlockUsers as string[] : []),
    [values],
  );

  const segmentWords = useMemo(
    () => (Array.isArray(values[SEGMENT_WORDS_KEY]) ? values[SEGMENT_WORDS_KEY] as string[] : []),
    [values],
  );

  const catsOff = useMemo(
    () => (Array.isArray(values[NOISE_CATS_OFF_KEY]) ? values[NOISE_CATS_OFF_KEY] as string[] : []),
    [values],
  );

  const exportText = useCallback(() => JSON.stringify(snapshotSettings(), null, 2), [values, lexicon, taste]);

  const importText = useCallback(async (text: string) => {
    const parsed = parseSettingsJson(text);
    const n = await applyImportedSettings(parsed);
    await refresh();
    return n;
  }, [refresh]);

  const resetAll = useCallback(async () => {
    await browser.storage.local.clear();
    const defaults = defaultSettings();
    await browser.storage.local.set(defaults);
    await refresh();
  }, [refresh]);

  return {
    ready,
    values,
    lexicon,
    taste,
    users,
    segmentWords,
    catsOff,
    items: MENU_ITEMS,
    setBool,
    setNumber,
    setFilter,
    setUsers,
    setSegmentWords,
    setCatsOff,
    updateTaste,
    resetTaste,
    updateLexicon,
    resetLexicon,
    exportText,
    importText,
    resetAll,
    refresh,
  };
}
