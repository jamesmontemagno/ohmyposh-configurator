import yaml from 'js-yaml';
import TOML from '@iarna/toml';
import type { OhMyPoshConfig, Block, Segment, ExportFormat, Tooltip } from '../types/ohmyposh';

// Type for cleaned segment (without internal id)
type CleanedSegment = Omit<Segment, 'id'>;

// Type for cleaned tooltip (without internal id)
type CleanedTooltip = Omit<Tooltip, 'id'>;

// Type for cleaned block (without internal ids)
interface CleanedBlock extends Omit<Block, 'id' | 'segments'> {
  segments: CleanedSegment[];
}

// Type for cleaned config
interface CleanedConfig extends Omit<OhMyPoshConfig, 'blocks' | 'tooltips'> {
  blocks: CleanedBlock[];
  tooltips?: CleanedTooltip[];
}

const ROOT_FIELDS = new Set([
  '$schema', 'version', 'final_space', 'enable_cursor_positioning', 'shell_integration',
  'pwd', 'patch_pwsh_bleed', 'async', 'console_title_template', 'terminal_background',
  'accent_color', 'blocks', 'tooltips', 'tooltips_action', 'transient_prompt', 'valid_line',
  'error_line', 'secondary_prompt', 'debug_prompt', 'palette', 'palettes', 'cycle', 'var',
  'maps', 'upgrade', 'iterm_features', 'extends',
]);

function cloneConfigValue(value: unknown, omitNulls = false): unknown {
  if (Array.isArray(value)) {
    const items = omitNulls ? value.filter(item => item != null) : value;
    return items.map(item => cloneConfigValue(item, omitNulls));
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => !omitNulls || item != null)
        .map(([key, item]) => [key, cloneConfigValue(item, omitNulls)])
    );
  }
  return value;
}

// Remove internal IDs before export
function cleanSegment(segment: Segment): CleanedSegment {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, ...rest } = segment;
  return rest;
}

function cleanBlock(block: Block): CleanedBlock {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, ...rest } = block;
  return {
    ...rest,
    segments: rest.segments.map(cleanSegment),
  };
}

// Remove internal ID from tooltip before export
function cleanTooltip(tooltip: Tooltip): CleanedTooltip {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, ...rest } = tooltip;
  return rest;
}

export function cleanConfig(config: OhMyPoshConfig): CleanedConfig {
  // Ensure global settings are always at the top in a consistent order
  const {
    blocks,
    $schema,
    version,
    final_space,
    console_title_template,
    terminal_background,
    accent_color,
    enable_cursor_positioning,
    shell_integration,
    pwd,
    patch_pwsh_bleed,
    async: asyncPrompt,
    tooltips,
    tooltips_action,
    transient_prompt,
    valid_line,
    error_line,
    secondary_prompt,
    debug_prompt,
    palette,
    palettes,
    cycle,
    var: configVar,
    maps,
    upgrade,
    iterm_features,
    extends: extendsConfig,
  } = config;

  // Build the cleaned config with explicit ordering
  const cleanedConfig = Object.fromEntries(
    Object.entries(config)
      .filter(([key]) => !ROOT_FIELDS.has(key))
      .map(([key, value]) => [key, cloneConfigValue(value)])
  ) as Partial<CleanedConfig>;

  // Always add schema (default to official Oh My Posh schema)
  cleanedConfig.$schema = $schema || 'https://raw.githubusercontent.com/JanDeDobbeleer/oh-my-posh/main/themes/schema.json';
  
  // Add version (default to 4)
  cleanedConfig.version = version !== undefined ? version : 4;

  // Add global settings in a logical order (only if explicitly set)
  if (final_space !== undefined) cleanedConfig.final_space = final_space;
  if (console_title_template !== undefined) cleanedConfig.console_title_template = console_title_template;
  if (terminal_background !== undefined) cleanedConfig.terminal_background = terminal_background;
  if (accent_color !== undefined) cleanedConfig.accent_color = accent_color;
  if (enable_cursor_positioning !== undefined) cleanedConfig.enable_cursor_positioning = enable_cursor_positioning;
  if (shell_integration !== undefined) cleanedConfig.shell_integration = shell_integration;
  if (pwd !== undefined) cleanedConfig.pwd = pwd;
  if (patch_pwsh_bleed !== undefined) cleanedConfig.patch_pwsh_bleed = patch_pwsh_bleed;
  if (asyncPrompt !== undefined) cleanedConfig.async = asyncPrompt;

  // Add blocks (required)
  cleanedConfig.blocks = blocks.map(cleanBlock);

  // Add optional prompts and tooltips
  if (tooltips !== undefined) {
    cleanedConfig.tooltips = tooltips.map(cleanTooltip);
  }
  if (tooltips_action !== undefined) cleanedConfig.tooltips_action = tooltips_action;
  if (transient_prompt !== undefined) cleanedConfig.transient_prompt = transient_prompt;
  if (valid_line !== undefined) cleanedConfig.valid_line = valid_line;
  if (error_line !== undefined) cleanedConfig.error_line = error_line;
  if (secondary_prompt !== undefined) cleanedConfig.secondary_prompt = secondary_prompt;
  if (debug_prompt !== undefined) cleanedConfig.debug_prompt = debug_prompt;

  // Add theme customization
  if (palette !== undefined) cleanedConfig.palette = palette;
  if (palettes !== undefined) cleanedConfig.palettes = palettes;
  if (cycle !== undefined) cleanedConfig.cycle = cycle;

  // Add variables and maps
  if (configVar !== undefined) cleanedConfig.var = configVar;
  if (maps !== undefined) cleanedConfig.maps = maps;

  // Add advanced settings
  if (upgrade !== undefined) cleanedConfig.upgrade = upgrade;
  if (iterm_features !== undefined) cleanedConfig.iterm_features = iterm_features;
  if (extendsConfig !== undefined) cleanedConfig.extends = extendsConfig;

  return cleanedConfig as CleanedConfig;
}

export function exportToJson(config: OhMyPoshConfig): string {
  const cleanedConfig = cleanConfig(config);
  
  // Custom replacer to escape unicode characters
  const escapeUnicode = (str: string): string => {
    return str.replace(/[\u0080-\uffff]/g, (char) => {
      return '\\u' + ('0000' + char.charCodeAt(0).toString(16)).slice(-4);
    });
  };
  
  // Stringify with proper formatting
  const jsonString = JSON.stringify(cleanedConfig, null, 2);
  
  // Escape unicode characters in string values
  return jsonString.replace(/"([^"\\]*(\\.[^"\\]*)*)"/g, (match) => {
    // Only process string values (not keys), and only if they contain high unicode
    if (/[\u0080-\uffff]/.test(match)) {
      const inner = match.slice(1, -1); // Remove quotes
      const escaped = escapeUnicode(inner);
      return '"' + escaped + '"';
    }
    return match;
  });
}

export function exportToYaml(config: OhMyPoshConfig): string {
  const cleanedConfig = cleanConfig(config);
  return yaml.dump(cleanedConfig, {
    indent: 2,
    lineWidth: 120,
    noRefs: true,
  });
}

export function exportToToml(config: OhMyPoshConfig): string {
  // Drop nulls even in arrays of tables, without converting TOML dates to JSON strings.
  return TOML.stringify(cloneConfigValue(cleanConfig(config), true) as TOML.JsonMap);
}

export function exportConfig(config: OhMyPoshConfig, format: ExportFormat): string {
  switch (format) {
    case 'json':
      return exportToJson(config);
    case 'yaml':
      return exportToYaml(config);
    case 'toml':
      return exportToToml(config);
    default:
      return exportToJson(config);
  }
}

export function downloadConfig(config: OhMyPoshConfig, format: ExportFormat, name?: string): void {
  const content = exportConfig(config, format);
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  
  const extension = format === 'yaml' ? 'yaml' : format;
  // Use provided name (sanitized) or default to 'config'
  const baseName = name 
    ? name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
    : 'config';
  const filename = `${baseName}.omp.${extension}`;
  
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function copyToClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}
