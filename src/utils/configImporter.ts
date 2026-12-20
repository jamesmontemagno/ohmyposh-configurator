import * as yaml from 'js-yaml';
import * as toml from '@iarna/toml';
import type { OhMyPoshConfig, Segment, Tooltip } from '../types/ohmyposh';
import { generateId } from '../store/configStore';

export interface ImportedConfig {
  config: OhMyPoshConfig;
  sourceConfig: Record<string, unknown>;
}

export function isConfigRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
}

function normalizeOptions(options: unknown, properties: unknown): unknown {
  if (!isConfigRecord(options) || !isConfigRecord(properties)) {
    return options === undefined ? properties : options;
  }
  // Only combine own data properties. Arrays and scalar values in options take precedence.
  return {
    ...properties,
    ...Object.fromEntries(Object.entries(options).map(([key, value]) => [
      key, Object.hasOwn(properties, key) ? normalizeOptions(value, properties[key]) : value,
    ])),
  };
}

/**
 * Imports and parses an Oh My Posh configuration file
 * Supports JSON, YAML, and TOML formats
 */
export function importConfig(content: string, filename: string): OhMyPoshConfig {
  return importConfigWithSource(content, filename).config;
}

export function importConfigWithSource(content: string, filename: string): ImportedConfig {
  return importParsedConfig(parseConfigContent(content, filename));
}

export function parseConfigContent(content: string, filename: string): unknown {
  const extension = filename.split('.').pop()?.toLowerCase();

  let parsedConfig: unknown;

  try {
    switch (extension) {
      case 'json':
        parsedConfig = JSON.parse(content);
        break;
      case 'yaml':
      case 'yml':
        parsedConfig = yaml.load(content);
        break;
      case 'toml':
        parsedConfig = toml.parse(content);
        break;
      default:
        // Try JSON first, then YAML as fallback
        try {
          parsedConfig = JSON.parse(content);
        } catch {
          parsedConfig = yaml.load(content);
        }
    }
  } catch (error) {
    throw new Error(`Failed to parse ${extension?.toUpperCase() || 'config'} file: ${error instanceof Error ? error.message : 'Invalid format'}`);
  }

  return parsedConfig;
}

export function importParsedConfig(sourceConfig: unknown): ImportedConfig {
  if (!isConfigRecord(sourceConfig)) {
    throw new Error('Invalid configuration: not an object');
  }
  // Reject circular YAML aliases and values that cannot be persisted before updating the store.
  try {
    JSON.stringify(sourceConfig);
  } catch {
    throw new Error('Invalid configuration: values must be serializable in the editor');
  }
  return { sourceConfig, config: normalizeImportedConfig(structuredClone(sourceConfig)) };
}

/**
 * Normalizes and validates an Oh My Posh config object
 * Adds required IDs for drag-and-drop functionality
 */
export function normalizeImportedConfig(config: Record<string, unknown>, createId = generateId): OhMyPoshConfig {
  if (!Array.isArray(config.blocks)) {
    throw new Error('Invalid configuration: missing or invalid blocks array');
  }

  const editorId = (id: unknown) => typeof id === 'string' && id ? id : createId();
  const normalizeSegment = (value: unknown, tooltip = false): Segment => {
    if (!isConfigRecord(value)) {
      throw new Error(`Invalid ${tooltip ? 'tooltip' : 'segment'} in configuration`);
    }
    if (!tooltip && !value.type) {
      throw new Error('Segment missing required "type" field');
    }

    const { properties, ...segment } = value;
    return {
      ...segment,
      id: editorId(segment.id),
      type: segment.type || 'text',
      style: segment.style || (tooltip ? 'plain' : 'powerline'),
      ...(tooltip && { tips: segment.tips || [] }),
      ...(properties !== undefined && { options: normalizeOptions(segment.options, properties) }),
    } as Segment;
  };

  const blocks = config.blocks.map((block: unknown) => {
    if (!isConfigRecord(block)) {
      throw new Error('Invalid block in configuration');
    }
    return {
      ...block,
      id: editorId(block.id),
      type: block.type || 'prompt',
      segments: Array.isArray(block.segments) ? block.segments.map(item => normalizeSegment(item)) : [],
    } as OhMyPoshConfig['blocks'][number];
  });

  if (config.tooltips != null && !Array.isArray(config.tooltips)) {
    throw new Error('Invalid configuration: invalid tooltips array');
  }
  const tooltips = config.tooltips?.map(item => normalizeSegment(item, true) as Tooltip);
  return { ...config, blocks, tooltips };
}
