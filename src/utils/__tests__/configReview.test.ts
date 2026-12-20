// @ts-expect-error Vitest runs in Node, while app types intentionally omit Node APIs.
import { readFileSync } from 'node:fs';
import * as yaml from 'js-yaml';
import * as toml from '@iarna/toml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportConfig } from '../configExporter';
import { importConfigWithSource } from '../configImporter';
import { loadConfigWithSource } from '../configLoader';
import { reviewConfigExport } from '../configReview';
import { clearOfficialThemeCache, fetchOfficialTheme } from '../officialThemeLoader';
import type { ExportFormat } from '../../types/ohmyposh';

const formats: ExportFormat[] = ['json', 'yaml', 'toml'];

function parse(content: string, format: ExportFormat): Record<string, unknown> {
  if (format === 'yaml') return yaml.load(content) as Record<string, unknown>;
  if (format === 'toml') return toml.parse(content) as Record<string, unknown>;
  return JSON.parse(content) as Record<string, unknown>;
}

function sourceText(value: unknown, format: ExportFormat): string {
  if (format === 'yaml') return yaml.dump(value);
  if (format === 'toml') return toml.stringify(value as toml.JsonMap);
  return JSON.stringify(value);
}

const theme = {
  version: 4,
  future_theme_setting: { name: 'future', enabled: true },
  blocks: [{
    type: 'prompt',
    segments: [{
      type: 'text',
      style: 'plain',
      background: '#111111',
      properties: { legacy_option: 'kept' },
      extension_settings: { custom: true },
    }],
  }],
};

describe('reviewConfigExport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearOfficialThemeCache();
  });

  it.each(['samples', 'community'] as const)('only reports the edited library color in %s', async (category) => {
    const filename = category === 'samples' ? 'minimal.json' : 'gotham.json';
    const text = readFileSync(`public/configs/${category}/${filename}`, 'utf8');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(text)));
    const loaded = await loadConfigWithSource(category, filename);
    expect(loaded).not.toBeNull();
    const { config, sourceConfig } = loaded!;
    const segment = config.blocks[0].segments[0];
    for (const format of formats) {
      expect(reviewConfigExport(sourceConfig, config, format).changes).toEqual([]);
    }
    segment.foreground = '#8264dc';
    const restored = JSON.parse(JSON.stringify(config));
    for (const format of formats) {
      expect(reviewConfigExport(sourceConfig, restored, format).changes).toEqual([
        { path: '$.blocks[0].segments[0].foreground', kind: 'edited' },
      ]);
    }
  });

  it('normalizes official YAML like pasted themes without editing the source', async () => {
    const original = {
      blocks: [{ segments: [{ type: 'path', properties: { style: 'folder' } }] }],
      tooltips: [{ tips: ['git'], properties: { fetch_status: true } }],
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(yaml.dump(original))));
    const loaded = await fetchOfficialTheme('legacy.omp.yaml');
    expect(loaded?.sourceConfig).toEqual(original);
    expect(loaded?.config.blocks[0].segments[0].options).toEqual({ style: 'folder' });
    expect(loaded?.config.tooltips?.[0].options).toEqual({ fetch_status: true });
    const review = reviewConfigExport(loaded!.sourceConfig, loaded!.config, 'json');
    expect(review.changes).toEqual([]);
    expect(review.migrations).toHaveLength(2);
    expect(review.defaults).toContain('$.blocks[0].segments[0].style');
  });

  it('ignores absent optional fields, reordered keys and editor IDs but not nested data IDs', () => {
    const { config, sourceConfig } = importConfigWithSource(JSON.stringify({
      blocks: [{ segments: [{ type: 'text', options: { id: 'keep', value: 1 } }] }],
    }), 'theme.json');
    const segment = config.blocks[0].segments[0];
    segment.id = 'new-id';
    segment.options = { value: 1, id: 'keep' };
    segment.background = undefined;
    expect(reviewConfigExport(sourceConfig, config, 'yaml').changes).toEqual([]);
    segment.options.id = 'different';
    expect(reviewConfigExport(sourceConfig, config, 'json').changes).toEqual([
      { path: '$.blocks[0].segments[0].options.id', kind: 'edited' },
    ]);
  });

  it.each(formats)('round-trips unknown and legacy fields through %s', (format) => {
    const imported = importConfigWithSource(sourceText(theme, format), `theme.${format}`);
    const output = parse(exportConfig(imported.config, format), format);
    const block = (output.blocks as Array<Record<string, unknown>>)[0];
    const segment = (block.segments as Array<Record<string, unknown>>)[0];
    const review = reviewConfigExport(imported.sourceConfig, imported.config, format);

    expect(output.future_theme_setting).toEqual(theme.future_theme_setting);
    expect(segment.extension_settings).toEqual({ custom: true });
    expect(segment.options).toEqual({ legacy_option: 'kept' });
    expect(segment.properties).toBeUndefined();
    expect(review.changes).toEqual([]);
    expect(review.migrations).toEqual([
      '$.blocks[0].segments[0].properties → $.blocks[0].segments[0].options',
    ]);
    expect(review.losses).toEqual([]);
  });

  it.each(formats)('reports a color edit without treating it as export loss in %s', (format) => {
    const imported = importConfigWithSource(JSON.stringify(theme), 'theme.json');
    const config = {
      ...imported.config,
      blocks: imported.config.blocks.map((block) => ({
        ...block,
        segments: block.segments.map((segment) => ({ ...segment, background: '#222222' })),
      })),
    };
    const review = reviewConfigExport(imported.sourceConfig, config, format);
    const output = parse(exportConfig(config, format), format);
    const block = (output.blocks as Array<Record<string, unknown>>)[0];
    const segment = (block.segments as Array<Record<string, unknown>>)[0];

    expect(review.changes).toContainEqual({
      path: '$.blocks[0].segments[0].background',
      kind: 'edited',
    });
    expect(review.losses).toEqual([]);
    expect(segment.background).toBe('#222222');
  });

  it('reports the exact path of TOML values that cannot be represented', () => {
    const imported = importConfigWithSource(JSON.stringify({
      blocks: [{
        type: 'prompt',
        segments: [{ type: 'text', options: { future_null: null } }],
      }],
    }), 'theme.json');

    expect(reviewConfigExport(imported.sourceConfig, imported.config, 'toml').losses)
      .toContain('$.blocks[0].segments[0].options.future_null');
  });

  it.each(formats)('merges legacy options and reports only conflicting source values in %s', (format) => {
    const original = {
      blocks: [{ segments: [{
        type: 'git',
        properties: { nested: { keep: 1, 'old.key': true }, equal: 'same' },
        options: { nested: { added: 2, 'old.key': false }, equal: 'same' },
      }] }],
      tooltips: [{ tips: ['git'], properties: { names: ['old'] }, options: { names: ['new'] } }],
    };
    const { config, sourceConfig } = importConfigWithSource(sourceText(original, format), format);
    const review = reviewConfigExport(sourceConfig, config, format);
    expect(review.changes).toEqual([]);
    expect(review.losses).toEqual([
      '$.blocks[0].segments[0].properties.nested["old.key"]',
      '$.tooltips[0].properties.names[0]',
    ]);
    expect(parse(review.content!, format)).toMatchObject({
      blocks: [{ segments: [{ options: { nested: { keep: 1, added: 2, 'old.key': false } } }] }],
      tooltips: [{ options: { names: ['new'] } }],
    });
    expect(sourceConfig).toEqual(original);
  });

  it('distinguishes missing fields from values replaced during normalization', () => {
    const { config, sourceConfig } = importConfigWithSource(JSON.stringify({
      blocks: [{ segments: null }, { segments: [{ type: 'text', style: '' }] }],
      tooltips: null,
      var: null,
    }), 'theme.json');
    const review = reviewConfigExport(sourceConfig, config, 'json');
    expect(review.losses).toEqual(expect.arrayContaining([
      '$.blocks[0].segments', '$.blocks[1].segments[0].style', '$.tooltips',
    ]));
    expect(review.defaults).not.toContain('$.blocks[0].segments');
    expect(JSON.parse(review.content!)).toHaveProperty('var', null);
  });

  it('uses original array indexes for dropped TOML nulls, including arrays of tables', () => {
    const { config, sourceConfig } = importConfigWithSource(JSON.stringify({
      blocks: [],
      values: [null, 1, null, 2.5],
      items: [{ id: 1 }, null, { id: 2, nested: [true, null, false] }],
    }), 'theme.json');
    const review = reviewConfigExport(sourceConfig, config, 'toml');
    expect(review.losses).toEqual([
      '$.values[0]', '$.values[2]', '$.items[1]', '$.items[2].nested[1]',
    ]);
    expect(parse(review.content!, 'toml')).toMatchObject({
      values: [1, 2.5], items: [{ id: 1 }, { id: 2, nested: [true, false] }],
    });
  });

  it('blocks invalid TOML at the mixed arrays without preventing JSON or YAML export', () => {
    const { config, sourceConfig } = importConfigWithSource(JSON.stringify({
      blocks: [{ segments: [{ type: 'text', options: { 'mixed.items': ['a', 2] } }] }],
      extra: [[1, 2.5], [true, {}]],
    }), 'theme.json');
    const review = reviewConfigExport(sourceConfig, config, 'toml');
    expect(review.content).toBeNull();
    expect(review.error).toMatch(/mixed/i);
    expect(review.losses).toEqual(expect.arrayContaining([
      '$.blocks[0].segments[0].options["mixed.items"]', '$.extra[1]',
    ]));
    expect(review.losses).toHaveLength(2);
    for (const format of ['json', 'yaml'] as const) {
      const valid = reviewConfigExport(sourceConfig, config, format);
      expect(valid.content).toBe(exportConfig(config, format));
      expect(valid.losses).toEqual([]);
    }
  });

  it.each(['2026-01-01T00:00:00Z', '2026-01-01', '12:30:45', '2026-01-01T12:30:45'])(
    'preserves the TOML date or time type of %s and flags conversion to a JSON string', (value) => {
      const { config, sourceConfig } = importConfigWithSource(`blocks = []\ndate = ${value}`, 'toml');
      const review = reviewConfigExport(sourceConfig, config, 'toml');
      expect(review.losses).toEqual([]);
      expect(review.changes).toEqual([]);
      const date = toml.parse(review.content!).date as Date;
      expect(date.toISOString()).toBe((sourceConfig.date as Date).toISOString());
      expect(reviewConfigExport(sourceConfig, config, 'json').losses).toEqual(['$.date']);
    }
  );

  it('preserves YAML binary extensions instead of silently treating them as objects', () => {
    const { config, sourceConfig } = importConfigWithSource('blocks: []\nextra: !!binary SGVsbG8=', 'yaml');
    const review = reviewConfigExport(sourceConfig, config, 'yaml');
    expect(review.losses).toEqual([]);
    expect(review.changes).toEqual([]);
    expect(review.content).toContain('!!binary SGVsbG8=');
    expect(reviewConfigExport(sourceConfig, config, 'json').losses).toEqual(['$.extra']);
  });

  it('does not restore unknown fields removed by the user', () => {
    const imported = importConfigWithSource(JSON.stringify({
      future_theme_setting: true,
      blocks: [{
        type: 'prompt',
        segments: [{ type: 'text', extension_settings: { custom: true } }],
      }],
    }), 'theme.json');
    const configWithoutRootField = Object.fromEntries(
      Object.entries(imported.config).filter(([key]) => key !== 'future_theme_setting')
    ) as typeof imported.config & Record<string, unknown>;
    const config = {
      ...configWithoutRootField,
      blocks: configWithoutRootField.blocks.map((block) => ({
        ...block,
        segments: block.segments.map((value) => {
          return Object.fromEntries(
            Object.entries(value).filter(([key]) => key !== 'extension_settings')
          ) as typeof value;
        }),
      })),
    };
    const review = reviewConfigExport(imported.sourceConfig, config, 'json');
    const output = parse(exportConfig(config, 'json'), 'json');

    expect(review.changes).toContainEqual({ path: '$.future_theme_setting', kind: 'removed' });
    expect(review.changes).toContainEqual({
      path: '$.blocks[0].segments[0].extension_settings',
      kind: 'removed',
    });
    expect(output.future_theme_setting).toBeUndefined();
    expect((output.blocks as Array<Record<string, unknown>>)[0].segments)
      .toMatchObject([{ type: 'text' }]);
  });

  it('reports reordered arrays as edits and preserves their semantic order', () => {
    const imported = importConfigWithSource(JSON.stringify({
      blocks: [{
        type: 'prompt',
        segments: [
          { type: 'text', style: 'plain', template: 'first' },
          { type: 'text', style: 'plain', template: 'second' },
        ],
      }],
    }), 'theme.json');
    const config = {
      ...imported.config,
      blocks: imported.config.blocks.map((block) => ({
        ...block,
        segments: [...block.segments].reverse(),
      })),
    };
    const review = reviewConfigExport(imported.sourceConfig, config, 'json');
    const output = parse(exportConfig(config, 'json'), 'json');

    expect(review.changes).toContainEqual({
      path: '$.blocks[0].segments[0].template',
      kind: 'edited',
    });
    expect((output.blocks as Array<Record<string, unknown>>)[0].segments)
      .toMatchObject([{ template: 'second' }, { template: 'first' }]);
  });

  it('reports editor defaults without mutating the parsed source', () => {
    const imported = importConfigWithSource(JSON.stringify({
      blocks: [{ type: 'prompt' }],
    }), 'theme.json');
    const review = reviewConfigExport(imported.sourceConfig, imported.config, 'json');

    expect(review.defaults).toContain('$.blocks[0].segments');
    expect(imported.sourceConfig.blocks).toEqual([{ type: 'prompt' }]);
  });

  it('preserves an existing sample theme without introducing semantic changes', () => {
    const original = readFileSync(
      'public/configs/samples/minimal.json',
      'utf8'
    );
    const imported = importConfigWithSource(original, 'minimal.json');

    for (const format of formats) {
      const review = reviewConfigExport(imported.sourceConfig, imported.config, format);
      expect(review.changes, `${format} changes`).toEqual([]);
      expect(review.losses, `${format} losses`).toEqual([]);
    }
  });
});
