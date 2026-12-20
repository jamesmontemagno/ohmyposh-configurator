import * as yaml from 'js-yaml';
import * as toml from '@iarna/toml';
import type { OhMyPoshConfig, Segment, Tooltip } from '../types/ohmyposh';
import { generateId } from '../store/configStore';

export interface ImportedConfig {
  config: OhMyPoshConfig;
  sourceConfig: Record<string, unknown>;
}

const ROOT_FIELDS = [
  '$schema', 'version', 'final_space', 'enable_cursor_positioning', 'shell_integration',
  'pwd', 'patch_pwsh_bleed', 'async', 'console_title_template', 'terminal_background',
  'accent_color', 'blocks', 'tooltips', 'tooltips_action', 'transient_prompt', 'valid_line',
  'error_line', 'secondary_prompt', 'debug_prompt', 'palette', 'palettes', 'cycle', 'var',
  'maps', 'upgrade', 'iterm_features', 'extends',
];
const BLOCK_FIELDS = [
  'id', 'type', 'alignment', 'newline', 'leading_diamond', 'trailing_diamond', 'overflow',
  'filler', 'force', 'index', 'segments',
];
const SEGMENT_FIELDS = [
  'id', 'type', 'style', 'foreground', 'foreground_templates', 'background',
  'background_templates', 'template', 'templates', 'templates_logic', 'powerline_symbol',
  'leading_diamond', 'trailing_diamond', 'invert_powerline', 'leading_powerline_symbol',
  'min_width', 'max_width', 'interactive', 'alias', 'include_folders', 'exclude_folders',
  'options', 'properties', 'cache',
];
const TOOLTIP_FIELDS = [...SEGMENT_FIELDS, 'tips'];

function cloneConfigValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(cloneConfigValue);
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [key, cloneConfigValue(nestedValue)])
    );
  }
  return value;
}

function copyUnknownFields(source: Record<string, unknown>, knownFields: string[]): Record<string, unknown> {
  const known = new Set(knownFields);
  return Object.fromEntries(
    Object.entries(source)
      .filter(([key]) => !known.has(key))
      .map(([key, value]) => [key, cloneConfigValue(value)])
  );
}

function normalizeOptions(options: unknown, properties: unknown): unknown {
  if (
    options && typeof options === 'object' && !Array.isArray(options) &&
    properties && typeof properties === 'object' && !Array.isArray(properties)
  ) {
    return Object.fromEntries([
      ...Object.entries(properties),
      ...Object.entries(options),
    ].map(([key, value]) => [key, cloneConfigValue(value)]));
  }
  return cloneConfigValue(options ?? properties);
}

/**
 * Imports and parses an Oh My Posh configuration file
 * Supports JSON, YAML, and TOML formats
 */
export function importConfig(content: string, filename: string): OhMyPoshConfig {
  return importConfigWithSource(content, filename).config;
}

export function importConfigWithSource(content: string, filename: string): ImportedConfig {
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

  // Validate and normalize the config
  const sourceConfig = cloneConfigValue(parsedConfig) as Record<string, unknown>;
  return {
    config: normalizeConfig(parsedConfig as Record<string, unknown>),
    sourceConfig,
  };
}

export function normalizeImportedConfig(config: Record<string, unknown>): OhMyPoshConfig {
  return normalizeConfig(config);
}

/**
 * Normalizes and validates an Oh My Posh config object
 * Adds required IDs for drag-and-drop functionality
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalizeConfig(config: Record<string, any>): OhMyPoshConfig {
  if (!config || typeof config !== 'object') {
    throw new Error('Invalid configuration: not an object');
  }

  if (!Array.isArray(config.blocks)) {
    throw new Error('Invalid configuration: missing or invalid blocks array');
  }

  // Normalize blocks and segments by adding IDs
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const normalizedBlocks = config.blocks.map((block: any) => {
    if (!block || typeof block !== 'object') {
      throw new Error('Invalid block in configuration');
    }

    // Add IDs to segments if missing
    const blockSegments = Array.isArray(block.segments) ? block.segments : [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const normalizedSegments = blockSegments.map((segment: any): Segment => {
      if (!segment || typeof segment !== 'object') {
        throw new Error('Invalid segment in configuration');
      }

      if (!segment.type) {
        throw new Error('Segment missing required "type" field');
      }

      return {
        ...copyUnknownFields(segment, SEGMENT_FIELDS),
        id: segment.id || generateId(),
        type: segment.type,
        style: segment.style || 'powerline',
        foreground: segment.foreground,
        foreground_templates: segment.foreground_templates,
        background: segment.background,
        background_templates: segment.background_templates,
        template: segment.template,
        templates: segment.templates,
        templates_logic: segment.templates_logic,
        powerline_symbol: segment.powerline_symbol,
        leading_diamond: segment.leading_diamond,
        trailing_diamond: segment.trailing_diamond,
        invert_powerline: segment.invert_powerline,
        leading_powerline_symbol: segment.leading_powerline_symbol,
        min_width: segment.min_width,
        max_width: segment.max_width,
        interactive: segment.interactive,
        alias: segment.alias,
        include_folders: segment.include_folders,
        exclude_folders: segment.exclude_folders,
        // Migrate legacy properties while retaining any non-conflicting options.
        options: normalizeOptions(segment.options, segment.properties),
        cache: segment.cache,
      } as Segment;
    });

    return {
      ...copyUnknownFields(block, BLOCK_FIELDS),
      id: block.id || generateId(),
      type: block.type || 'prompt',
      alignment: block.alignment,
      newline: block.newline,
      leading_diamond: block.leading_diamond,
      trailing_diamond: block.trailing_diamond,
      overflow: block.overflow,
      filler: block.filler,
      force: block.force,
      index: block.index,
      segments: normalizedSegments,
    } as OhMyPoshConfig['blocks'][number];
  });

  // Normalize tooltips by adding IDs
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const normalizedTooltips = config.tooltips?.map((tooltip: any): Tooltip => {
    if (!tooltip || typeof tooltip !== 'object') {
      throw new Error('Invalid tooltip in configuration');
    }

    return {
      ...copyUnknownFields(tooltip, TOOLTIP_FIELDS),
      id: tooltip.id || generateId(),
      type: tooltip.type || 'text',
      style: tooltip.style || 'plain',
      tips: tooltip.tips || [],
      foreground: tooltip.foreground,
      foreground_templates: tooltip.foreground_templates,
      background: tooltip.background,
      background_templates: tooltip.background_templates,
      template: tooltip.template,
      templates: tooltip.templates,
      templates_logic: tooltip.templates_logic,
      powerline_symbol: tooltip.powerline_symbol,
      leading_diamond: tooltip.leading_diamond,
      trailing_diamond: tooltip.trailing_diamond,
      invert_powerline: tooltip.invert_powerline,
      leading_powerline_symbol: tooltip.leading_powerline_symbol,
      min_width: tooltip.min_width,
      max_width: tooltip.max_width,
      interactive: tooltip.interactive,
      alias: tooltip.alias,
      include_folders: tooltip.include_folders,
      exclude_folders: tooltip.exclude_folders,
      options: normalizeOptions(tooltip.options, tooltip.properties),
      cache: tooltip.cache,
    } as Tooltip;
  });

  // Return normalized config
  return {
    ...copyUnknownFields(config, ROOT_FIELDS),
    $schema: config.$schema,
    version: config.version,
    final_space: config.final_space,
    enable_cursor_positioning: config.enable_cursor_positioning,
    shell_integration: config.shell_integration,
    pwd: config.pwd,
    patch_pwsh_bleed: config.patch_pwsh_bleed,
    async: config.async,
    console_title_template: config.console_title_template,
    terminal_background: config.terminal_background,
    accent_color: config.accent_color,
    blocks: normalizedBlocks,
    tooltips: normalizedTooltips,
    tooltips_action: config.tooltips_action,
    transient_prompt: config.transient_prompt,
    valid_line: config.valid_line,
    error_line: config.error_line,
    secondary_prompt: config.secondary_prompt,
    debug_prompt: config.debug_prompt,
    palette: config.palette,
    palettes: config.palettes,
    cycle: config.cycle,
    var: config.var,
    maps: config.maps,
    // Advanced settings
    upgrade: config.upgrade,
    iterm_features: config.iterm_features,
    extends: config.extends,
  };
}
