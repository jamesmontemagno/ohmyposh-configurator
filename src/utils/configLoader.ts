import type { OhMyPoshConfig } from '../types/ohmyposh';
import { importParsedConfig, type ImportedConfig } from './configImporter';

export interface ConfigMetadata {
  id: string;
  name: string;
  description: string;
  icon: string;
  author: string;
  tags: string[];
  file: string;
}

export interface ConfigManifest {
  version: string;
  lastUpdated: string;
  configs: ConfigMetadata[];
}

// Config files now contain only the Oh My Posh configuration
// Metadata is stored separately in manifest.json
export type ConfigFile = Omit<OhMyPoshConfig, 'blocks'> & {
  blocks: Array<{
    type: 'prompt' | 'rprompt';
    alignment?: 'left' | 'right';
    newline?: boolean;
    segments: Array<{
      type: string;
      style: string;
      [key: string]: unknown;
    }>;
  }>;
};

const BASE_PATH = import.meta.env.BASE_URL || '/';

// Cache for manifests and config files
const manifestCache = new Map<string, ConfigManifest>();
const manifestPromises = new Map<string, Promise<ConfigManifest>>();
const configFileCache = new Map<string, ConfigFile>();
const configFilePromises = new Map<string, Promise<ConfigFile | null>>();

export function getConfigPreviewUrl(category: 'samples' | 'community', filename: string): string {
  const previewName = filename.replace(/\.json$/, '');
  return `${BASE_PATH}configs/${category}/previews/${previewName}.svg`;
}

/**
 * Fetch configs manifest from a category (samples or community)
 */
export async function fetchConfigManifest(category: 'samples' | 'community'): Promise<ConfigManifest> {
  if (manifestCache.has(category)) {
    return manifestCache.get(category)!;
  }

  if (manifestPromises.has(category)) {
    return manifestPromises.get(category)!;
  }

  const promise = (async () => {
    try {
      const response = await fetch(`${BASE_PATH}configs/${category}/manifest.json`);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${category} manifest`);
      }
      const data = await response.json();
      manifestCache.set(category, data);
      manifestPromises.delete(category);
      return data;
    } catch (error) {
      console.error(`Error loading ${category} manifest:`, error);
      manifestPromises.delete(category);
      return { version: '1.0.0', lastUpdated: new Date().toISOString(), configs: [] };
    }
  })();

  manifestPromises.set(category, promise);
  return promise;
}

/**
 * Fetch a specific config file
 */
export async function fetchConfigFile(
  category: 'samples' | 'community',
  filename: string
): Promise<ConfigFile | null> {
  const cacheKey = `${category}/${filename}`;
  
  if (configFileCache.has(cacheKey)) {
    return configFileCache.get(cacheKey)!;
  }

  if (configFilePromises.has(cacheKey)) {
    return configFilePromises.get(cacheKey)!;
  }

  const promise = (async () => {
    try {
      const response = await fetch(`${BASE_PATH}configs/${category}/${filename}`);
      if (!response.ok) {
        throw new Error(`Failed to fetch config file: ${filename}`);
      }
      const data = await response.json();
      configFileCache.set(cacheKey, data);
      configFilePromises.delete(cacheKey);
      return data;
    } catch (error) {
      console.error(`Error loading config file ${filename}:`, error);
      configFilePromises.delete(cacheKey);
      return null;
    }
  })();

  configFilePromises.set(cacheKey, promise);
  return promise;
}

/**
 * Load and convert config file to runtime config with unique IDs
 */
export async function loadConfig(
  category: 'samples' | 'community',
  filename: string
): Promise<OhMyPoshConfig | null> {
  const loaded = await loadConfigWithSource(category, filename);
  return loaded?.config ?? null;
}

export async function loadConfigWithSource(
  category: 'samples' | 'community',
  filename: string
): Promise<ImportedConfig | null> {
  const configFile = await fetchConfigFile(category, filename);
  return configFile ? importParsedConfig(configFile) : null;
}

/**
 * Load all configs from both categories
 */
export async function loadAllConfigs(): Promise<{
  samples: ConfigMetadata[];
  community: ConfigMetadata[];
}> {
  const [samplesManifest, communityManifest] = await Promise.all([
    fetchConfigManifest('samples'),
    fetchConfigManifest('community'),
  ]);

  return {
    samples: samplesManifest.configs,
    community: communityManifest.configs,
  };
}
