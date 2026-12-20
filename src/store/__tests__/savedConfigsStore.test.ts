import { afterEach, describe, expect, it, vi } from 'vitest';
import { importConfigWithSource, importParsedConfig } from '../../utils/configImporter';
import { reviewConfigExport } from '../../utils/configReview';
import { useConfigStore } from '../configStore';
import { setupDraftAutoSave, useSavedConfigsStore } from '../savedConfigsStore';

const storage = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (key: string) => structuredClone(storage.get(key)),
  set: async (key: string, value: unknown) => storage.set(key, structuredClone(value)),
  del: async (key: string) => storage.delete(key),
}));

function review() {
  const { config, sourceConfig } = useConfigStore.getState();
  return reviewConfigExport(sourceConfig, config, 'json');
}

function editImportedTheme() {
  const { config, sourceConfig } = importParsedConfig({
    blocks: [{ segments: [{
      type: 'path', background: '#111111',
      properties: { style: 'folder' }, options: { style: 'full' },
    }] }],
    future_setting: { enabled: true },
  });
  const editor = useConfigStore.getState();
  editor.setImportedConfig(config, sourceConfig);
  editor.updateSegment(config.blocks[0].id, config.blocks[0].segments[0].id, { background: '#222222' });
}

describe('local export review snapshots', () => {
  afterEach(() => {
    vi.useRealTimers();
    storage.clear();
    useConfigStore.setState(useConfigStore.getInitialState());
    useSavedConfigsStore.setState(useSavedConfigsStore.getInitialState());
  });

  it('retains edits and migration warnings on save, reload, update and duplicate', async () => {
    editImportedTheme();
    const saved = useSavedConfigsStore.getState();
    const expected = review();
    expect(expected.changes).toEqual([{ path: '$.blocks[0].segments[0].background', kind: 'edited' }]);
    expect(expected.losses).toEqual(['$.blocks[0].segments[0].properties.style']);
    const original = await saved.saveConfig('Imported');
    useConfigStore.getState().resetConfig();
    useSavedConfigsStore.setState(useSavedConfigsStore.getInitialState());
    await saved.loadFromStorage();
    expect(await saved.autoRestoreLastConfig()).toBe('Imported');
    expect(review()).toEqual(expected);

    useConfigStore.getState().updateGlobalConfig({ final_space: true });
    const updated = review();
    await saved.updateConfig(original!.id, { config: useConfigStore.getState().config });
    await saved.renameConfig(original!.id, 'Updated');
    const copy = await saved.duplicateConfig(original!.id);
    useConfigStore.getState().resetConfig();
    saved.loadConfig(copy!.id);
    expect(review()).toEqual(updated);
    expect(JSON.parse(updated.content!)).toMatchObject({ future_setting: { enabled: true }, final_space: true });
  });

  it('keeps deleted data local and never takes a review source from a backup', async () => {
    editImportedTheme();
    const saved = useSavedConfigsStore.getState();
    const { config, removeSegment } = useConfigStore.getState();
    removeSegment(config.blocks[0].id, config.blocks[0].segments[0].id);
    const original = await saved.saveConfig('Edited');
    saved.loadConfig(original!.id);
    expect(review().changes).toEqual([{ path: '$.blocks[0].segments[0]', kind: 'removed' }]);
    const bundle = saved.exportAllConfigs();
    expect(bundle.configs[0]).not.toHaveProperty('sourceConfig');
    expect(JSON.stringify(bundle)).not.toContain('folder');
    const external = { ...bundle.configs[0], name: 'External', sourceConfig: { blocks: [] } };
    await saved.importConfigsBundle({ ...bundle, configs: [external] }, 'skip');
    saved.loadConfig(useSavedConfigsStore.getState().configs[1].id);
    expect(useConfigStore.getState().sourceConfig).toBeNull();
  });

  it('recovers the matching draft when only the comparison source changed', async () => {
    vi.useFakeTimers();
    const saved = useSavedConfigsStore.getState();
    const other = await saved.saveConfig('Other');
    saved.clearLastLoadedId();
    const unsubscribe = setupDraftAutoSave();
    try {
      editImportedTheme();
      const { config, sourceConfig } = useConfigStore.getState();
      useConfigStore.getState().setImportedConfig(config, { ...sourceConfig, version: 4 });
      const expected = review();
      await saved.renameConfig(other!.id, 'Other theme');
      await vi.advanceTimersByTimeAsync(5000);
      useSavedConfigsStore.setState(useSavedConfigsStore.getInitialState());
      useConfigStore.getState().resetConfig();
      await saved.loadDraft();
      saved.restoreDraft();
      expect(review()).toEqual(expected);
      await saved.saveConfig('Recovered');
      await vi.advanceTimersByTimeAsync(5000);
      expect(await saved.loadDraft()).toBeNull();
    } finally {
      unsubscribe();
    }
  });

  it('loads older saved themes as plain data without inheriting another import source', async () => {
    const saved = useSavedConfigsStore.getState();
    storage.set('ohmyposh-saved-configs', [{
      id: 'legacy', name: 'Older theme', config: { blocks: [], var: { literal: '~date:2026-12-20' } },
    }]);
    editImportedTheme();
    await saved.loadFromStorage();
    saved.loadConfig('legacy');
    expect(useConfigStore.getState().sourceConfig).toBeNull();
    expect(useConfigStore.getState().config.var?.literal).toBe('~date:2026-12-20');
    expect(review().losses).toEqual([]);
  });

  it.each([
    ['toml', 'blocks = []\nvalue = 2026-12-20\ntime = 12:34:56.000\nlocal = 2026-12-20T12:34:56.000\nutc = 2026-12-20T12:34:56Z'],
    ['yaml', 'blocks: []\nvalue: !!binary SGVsbG8=\nnumbers: [.nan, .inf, -.inf, -0.0]'],
  ] as const)('retains native %s values and literal strings across browser storage', async (format, text) => {
    const { config, sourceConfig } = importConfigWithSource(text, format);
    const literal = ['~date:2026-12-20', '~bytes:10', '~~', '~number:NaN'];
    useConfigStore.setState({
      config: { ...config, var: { literal } },
      sourceConfig: { ...sourceConfig, var: { literal } },
    });
    const expected = review();
    expect(expected.losses).toContain('$.value');
    const saved = useSavedConfigsStore.getState();
    await saved.saveConfig('Native');
    await saved.saveDraft(useConfigStore.getState().config);
    const persisted = localStorage.getItem('ohmyposh-config')!;
    useConfigStore.getState().resetConfig();
    localStorage.setItem('ohmyposh-config', persisted);
    await useConfigStore.persist.rehydrate();
    expect(review()).toEqual(expected);
    expect(useConfigStore.getState().config.var?.literal).toEqual(literal);

    useConfigStore.getState().resetConfig();
    await saved.loadFromStorage();
    await saved.autoRestoreLastConfig();
    expect(review()).toEqual(expected);
    useConfigStore.getState().resetConfig();
    await saved.loadDraft();
    saved.restoreDraft();
    expect(review()).toEqual(expected);
    const restored = useConfigStore.getState();
    expect(reviewConfigExport(restored.sourceConfig, restored.config, format).losses).toEqual([]);
  });
});
