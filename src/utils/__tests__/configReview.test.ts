// @ts-expect-error Vitest runs in Node, while app types intentionally omit Node APIs.
import { readFileSync } from 'node:fs';
import * as yaml from 'js-yaml';
import * as toml from '@iarna/toml';
import { describe, expect, it } from 'vitest';
import { exportConfig } from '../configExporter';
import { importConfigWithSource } from '../configImporter';
import { reviewConfigExport } from '../configReview';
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
