import type { ExportFormat, OhMyPoshConfig } from '../types/ohmyposh';
import { cleanConfig, exportConfig } from './configExporter';
import { isConfigRecord as isRecord, normalizeImportedConfig, parseConfigContent } from './configImporter';

export type ConfigChangeKind = 'edited' | 'added' | 'removed';

export interface ConfigChange {
  path: string;
  kind: ConfigChangeKind;
}

export type ConfigReview = {
  changes: ConfigChange[];
  defaults: string[];
  migrations: string[];
  losses: string[];
} & ({ content: string; error?: never } | { content: null; error: string });

function childPath(path: string, key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

function collectDifferences(
  expected: unknown,
  actual: unknown,
  path: string,
  differences: ConfigChange[],
  mode: 'review' | 'loss' | 'toml'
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
    const length = mode === 'review' ? Math.max(expected.length, actual.length) : expected.length;
    let outputIndex = 0;
    for (let index = 0; index < length; index += 1) {
      const nextPath = `${path}[${index}]`;
      // TOML omits null entries. Keep subsequent paths relative to the original array.
      if (mode === 'toml' && expected[index] === null) {
        differences.push({ path: nextPath, kind: 'removed' });
        continue;
      }
      if (index >= expected.length) {
        differences.push({ path: nextPath, kind: 'added' });
      } else if (outputIndex >= actual.length) {
        differences.push({ path: nextPath, kind: 'removed' });
      } else {
        collectDifferences(expected[index], actual[outputIndex], nextPath, differences, mode);
      }
      outputIndex++;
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

function reviewImport(
  source: Record<string, unknown>,
  normalized: ReturnType<typeof cleanConfig>,
  losses: ConfigChange[]
) {
  const defaults: string[] = [];
  const migrations: string[] = [];
  const checkField = (record: Record<string, unknown>, key: string, applied: unknown, path: string) => {
    const field = childPath(path, key);
    if (!Object.hasOwn(record, key)) defaults.push(field);
    else collectDifferences(record[key], applied, field, losses, 'loss');
  };
  const checkSegment = (value: unknown, applied: unknown, path: string) => {
    if (!isRecord(value) || !isRecord(applied)) return;
    checkField(value, 'style', applied.style, path);
    if (Object.hasOwn(value, 'properties')) {
      migrations.push(`${path}.properties → ${path}.options`);
      // Compare against the merge at import time, not later edits or deletions.
      collectDifferences(value.properties, applied.options, `${path}.properties`, losses, 'loss');
    }
  };

  checkField(source, '$schema', normalized.$schema, '$');
  checkField(source, 'version', normalized.version, '$');
  if (Array.isArray(source.blocks)) {
    source.blocks.forEach((value, blockIndex) => {
      if (!isRecord(value)) return;
      const blockPath = `$.blocks[${blockIndex}]`;
      const block = normalized.blocks[blockIndex];
      checkField(value, 'type', block.type, blockPath);
      if (!Array.isArray(value.segments)) {
        checkField(value, 'segments', block.segments, blockPath);
      } else {
        value.segments.forEach((segment, segmentIndex) => {
          checkSegment(segment, block.segments[segmentIndex], `${blockPath}.segments[${segmentIndex}]`);
        });
      }
    });
  }

  if (Array.isArray(source.tooltips)) {
    source.tooltips.forEach((value, index) => {
      const tooltip = normalized.tooltips?.[index];
      if (!isRecord(value) || !tooltip) return;
      const path = `$.tooltips[${index}]`;
      checkField(value, 'type', tooltip.type, path);
      checkField(value, 'tips', tooltip.tips, path);
      checkSegment(value, tooltip, path);
    });
  } else if (source.tooltips === null) {
    losses.push({ path: '$.tooltips', kind: 'removed' });
  }

  return { defaults, migrations };
}

// The TOML writer rejects mixed arrays without naming the offending field.
function findMixedArrays(value: unknown, path: string, paths: string[]): void {
  if (Array.isArray(value)) {
    const types = new Set(value.filter(item => item != null).map(item =>
      Array.isArray(item) ? 'array' : item instanceof Date ? 'date' : typeof item
    ));
    if (types.size > 1) paths.push(path);
    value.forEach((item, index) => findMixedArrays(item, `${path}[${index}]`, paths));
  } else if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      findMixedArrays(item, childPath(path, key), paths);
    }
  }
}

export function reviewConfigExport(
  sourceConfig: Record<string, unknown> | null,
  config: OhMyPoshConfig,
  format: ExportFormat
): ConfigReview {
  const changes: ConfigChange[] = [];
  let effects: { defaults: string[]; migrations: string[] } = { defaults: [], migrations: [] };
  const losses: ConfigChange[] = [];
  let expected: unknown;

  try {
    expected = removeUndefined(cleanConfig(config));
    if (sourceConfig) {
      const normalizedSource = cleanConfig(normalizeImportedConfig(sourceConfig, () => ''));
      effects = reviewImport(sourceConfig, normalizedSource, losses);
      collectDifferences(removeUndefined(normalizedSource), expected, '$', changes, 'review');
    }
    const content = exportConfig(config, format);
    const exported = parseConfigContent(content, format);
    collectDifferences(expected, exported, '$', losses, format === 'toml' ? 'toml' : 'loss');
    return { changes, ...effects, losses: [...new Set(losses.map(({ path }) => path))], content };
  } catch {
    const paths: string[] = [];
    if (format === 'toml') findMixedArrays(expected, '$', paths);
    const error = paths.length
      ? 'The TOML exporter cannot write mixed-type arrays. Choose JSON or YAML, or edit the arrays.'
      : `Could not generate valid ${format.toUpperCase()}. Check the configuration or choose another format.`;
    return { changes, ...effects, losses: paths.length ? paths : ['$'], content: null, error };
  }
}
