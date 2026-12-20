import type { ExportFormat, OhMyPoshConfig } from '../types/ohmyposh';
import { cleanConfig, exportConfig } from './configExporter';
import { isConfigRecord as isRecord, normalizeImportedConfig, parseConfigContent } from './configImporter';

export type ConfigChangeKind = 'edited' | 'added' | 'removed';

export interface ConfigChange {
  path: string;
  kind: ConfigChangeKind;
}

export interface ConfigReview {
  changes: ConfigChange[];
  defaults: string[];
  migrations: string[];
  losses: string[];
}

function childPath(path: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

function collectDifferences(
  expected: unknown,
  actual: unknown,
  path: string,
  differences: ConfigChange[],
  mode: 'review' | 'loss'
): void {
  if (expected instanceof Date || actual instanceof Date) {
    if (expected instanceof Date && actual instanceof Date && expected.getTime() === actual.getTime()) return;
    differences.push({ path, kind: 'edited' });
    return;
  }

  if (isRecord(expected) && isRecord(actual)) {
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    for (const key of keys) {
      const expectedHasKey = Object.hasOwn(expected, key);
      const actualHasKey = Object.hasOwn(actual, key);
      const nextPath = childPath(path, key);
      if (!expectedHasKey) {
        if (mode === 'review') differences.push({ path: nextPath, kind: 'added' });
      } else if (!actualHasKey) {
        differences.push({ path: nextPath, kind: 'removed' });
      } else {
        collectDifferences(expected[key], actual[key], nextPath, differences, mode);
      }
    }
    return;
  }

  if (Array.isArray(expected) && Array.isArray(actual)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      const nextPath = `${path}[${index}]`;
      if (index >= expected.length) {
        if (mode === 'review') differences.push({ path: nextPath, kind: 'added' });
      } else if (index >= actual.length) {
        differences.push({ path: nextPath, kind: 'removed' });
      } else {
        collectDifferences(expected[index], actual[index], nextPath, differences, mode);
      }
    }
    return;
  }

  if (!Object.is(expected, actual)) {
    differences.push({ path, kind: 'edited' });
  }
}

function removeUndefined(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => item === undefined ? null : removeUndefined(item));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, nestedValue]) => nestedValue !== undefined)
        .map(([key, nestedValue]) => [key, removeUndefined(nestedValue)])
    );
  }
  return value;
}

function getDefaults(source: Record<string, unknown>): string[] {
  const defaults: string[] = [];
  if (!Object.hasOwn(source, '$schema')) defaults.push('$.$schema');
  if (!Object.hasOwn(source, 'version')) defaults.push('$.version');

  if (Array.isArray(source.blocks)) {
    source.blocks.forEach((value, blockIndex) => {
      if (!isRecord(value)) return;
      const blockPath = `$.blocks[${blockIndex}]`;
      if (!Object.hasOwn(value, 'type')) defaults.push(`${blockPath}.type`);
      if (!Array.isArray(value.segments)) {
        defaults.push(`${blockPath}.segments`);
      } else {
        value.segments.forEach((segment, segmentIndex) => {
          if (isRecord(segment) && !Object.hasOwn(segment, 'style')) {
            defaults.push(`${blockPath}.segments[${segmentIndex}].style`);
          }
        });
      }
    });
  }

  if (Array.isArray(source.tooltips)) {
    source.tooltips.forEach((value, index) => {
      if (!isRecord(value)) return;
      if (!Object.hasOwn(value, 'type')) defaults.push(`$.tooltips[${index}].type`);
      if (!Object.hasOwn(value, 'style')) defaults.push(`$.tooltips[${index}].style`);
      if (!Object.hasOwn(value, 'tips')) defaults.push(`$.tooltips[${index}].tips`);
    });
  }

  return defaults;
}

function getMigrations(source: Record<string, unknown>): string[] {
  const migrations: string[] = [];
  const inspect = (items: unknown, path: string) => {
    if (!Array.isArray(items)) return;
    items.forEach((value, index) => {
      if (isRecord(value) && Object.hasOwn(value, 'properties')) {
        migrations.push(`${path}[${index}].properties → ${path}[${index}].options`);
      }
    });
  };

  if (Array.isArray(source.blocks)) {
    source.blocks.forEach((block, index) => {
      if (isRecord(block)) inspect(block.segments, `$.blocks[${index}].segments`);
    });
  }
  inspect(source.tooltips, '$.tooltips');
  return migrations;
}

export function reviewConfigExport(
  sourceConfig: Record<string, unknown> | null,
  config: OhMyPoshConfig,
  format: ExportFormat
): ConfigReview {
  const changes: ConfigChange[] = [];
  const defaults = sourceConfig ? getDefaults(sourceConfig) : [];
  const migrations = sourceConfig ? getMigrations(sourceConfig) : [];
  const losses: ConfigChange[] = [];

  try {
    const expected = removeUndefined(cleanConfig(config));
    if (sourceConfig) {
      const normalizedSource = cleanConfig(normalizeImportedConfig(sourceConfig, () => ''));
      collectDifferences(removeUndefined(normalizedSource), expected, '$', changes, 'review');
    }
    const exported = parseConfigContent(exportConfig(config, format), format);
    collectDifferences(expected, exported, '$', losses, 'loss');
  } catch {
    losses.push({ path: '$', kind: 'edited' });
  }

  return {
    changes,
    defaults,
    migrations,
    losses: [...new Set(losses.map(({ path }) => path))],
  };
}
