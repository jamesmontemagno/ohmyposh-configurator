import { create } from 'zustand';
import { get, set, del, keys } from 'idb-keyval';
import type { OhMyPoshConfig, SavedConfig, SavedConfigsBundle } from '../types/ohmyposh';
import { cloneConfigValue } from '../utils/configValues';
import { restoreTheme, serializeTheme } from './configStorage';
import { useConfigStore, generateId } from './configStore';

const CONFIGS_STORAGE_KEY = 'ohmyposh-saved-configs';
const DRAFT_STORAGE_KEY = 'ohmyposh-draft-config';
const LAST_LOADED_KEY = 'ohmyposh-last-loaded-id';
const MAX_CONFIGS = 50;
const DRAFT_DEBOUNCE_MS = 5000;

// Track config snapshot for change detection
let lastConfigSnapshot: string | null = null;

interface EditorSnapshot {
  config: OhMyPoshConfig;
  sourceConfig?: Record<string, unknown> | null;
}

type LocalSavedConfig = SavedConfig & EditorSnapshot;

function snapshot({ config, sourceConfig }: EditorSnapshot): EditorSnapshot {
  return cloneConfigValue({ config, sourceConfig }) as EditorSnapshot;
}

function sourceFor(config: OhMyPoshConfig) {
  const editor = useConfigStore.getState();
  return editor.config === config ? editor.sourceConfig : null;
}

function restoreEditor(saved: EditorSnapshot) {
  const { config, sourceConfig } = snapshot(saved);
  const editor = useConfigStore.getState();
  if (sourceConfig) editor.setImportedConfig(config, sourceConfig);
  else editor.setConfig(config);
}

// A local comparison source can contain values the user has since deleted.
function withoutSource(config: LocalSavedConfig): SavedConfig {
  const saved = { ...config };
  delete saved.sourceConfig;
  return saved;
}

interface DraftData extends EditorSnapshot {
  savedAt: string;
}

interface SavedConfigsState {
  configs: LocalSavedConfig[];
  draftConfig: OhMyPoshConfig | null;
  draftSourceConfig: Record<string, unknown> | null;
  draftSavedAt: string | null;
  lastLoadedId: string | null;
  isLoading: boolean;
  hasUnsavedChanges: boolean;

  // Actions
  loadFromStorage: () => Promise<void>;
  saveConfig: (name: string, description?: string, tags?: string[]) => Promise<SavedConfig | null>;
  updateConfig: (id: string, updates: Partial<Omit<SavedConfig, 'id' | 'createdAt'>>) => Promise<void>;
  deleteConfig: (id: string) => Promise<void>;
  loadConfig: (id: string) => void;
  duplicateConfig: (id: string) => Promise<SavedConfig | null>;
  renameConfig: (id: string, newName: string) => Promise<void>;
  
  // Draft actions
  saveDraft: (config: OhMyPoshConfig, sourceConfig?: EditorSnapshot['sourceConfig']) => Promise<void>;
  clearDraft: () => Promise<void>;
  loadDraft: () => Promise<DraftData | null>;
  restoreDraft: () => void;
  
  // Bundle actions
  exportAllConfigs: () => SavedConfigsBundle;
  importConfigsBundle: (bundle: SavedConfigsBundle, strategy: 'skip' | 'rename') => Promise<{ imported: number; skipped: number }>;
  
  // State management
  setHasUnsavedChanges: (value: boolean) => void;
  clearLastLoadedId: () => void;
  
  // Auto-restore
  autoRestoreLastConfig: () => Promise<string | null>;
}

// Helper to persist configs to IndexedDB
const persistConfigs = async (configs: LocalSavedConfig[]) => {
  await set(CONFIGS_STORAGE_KEY, serializeTheme(configs));
};

export const useSavedConfigsStore = create<SavedConfigsState>((setState, getState) => ({
  configs: [],
  draftConfig: null,
  draftSourceConfig: null,
  draftSavedAt: null,
  lastLoadedId: null,
  isLoading: true,
  hasUnsavedChanges: false,

  loadFromStorage: async () => {
    setState({ isLoading: true });
    try {
      const storedConfigs = await get<LocalSavedConfig[] | string>(CONFIGS_STORAGE_KEY);
      const storedLastLoadedId = await get<string>(LAST_LOADED_KEY);
      setState({ 
        configs: storedConfigs ? restoreTheme(storedConfigs) : [],
        lastLoadedId: storedLastLoadedId || null,
        isLoading: false,
      });
    } catch (error) {
      console.error('Failed to load saved configs:', error);
      setState({ configs: [], isLoading: false });
    }
  },

  saveConfig: async (name, description, tags) => {
    const { configs } = getState();
    
    // Check limit
    if (configs.length >= MAX_CONFIGS) {
      console.error(`Cannot save: Maximum of ${MAX_CONFIGS} configs reached`);
      return null;
    }
    
    // Check for duplicate name
    if (configs.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      console.error('A config with this name already exists');
      return null;
    }
    
    const editor = useConfigStore.getState();
    const now = new Date().toISOString();
    
    const newConfig: LocalSavedConfig = {
      id: generateId(),
      name,
      description,
      ...snapshot(editor),
      createdAt: now,
      updatedAt: now,
      tags,
    };
    
    const updatedConfigs = [...configs, newConfig];
    await persistConfigs(updatedConfigs);
    await set(LAST_LOADED_KEY, newConfig.id);
    
    setState({ 
      configs: updatedConfigs,
      lastLoadedId: newConfig.id,
      hasUnsavedChanges: false,
    });
    
    // Update snapshot to match saved config
    lastConfigSnapshot = JSON.stringify(editor.config);
    
    // Clear draft after explicit save
    await getState().clearDraft();
    
    return newConfig;
  },

  updateConfig: async (id, updates) => {
    const { configs } = getState();
    const index = configs.findIndex(c => c.id === id);
    if (index === -1) return;
    
    // If updating name, check for duplicates
    if (updates.name) {
      const duplicate = configs.some(
        c => c.id !== id && c.name.toLowerCase() === updates.name!.toLowerCase()
      );
      if (duplicate) {
        console.error('A config with this name already exists');
        return;
      }
    }
    
    const updatedConfig: LocalSavedConfig = {
      ...configs[index],
      ...updates,
      ...(updates.config && snapshot({ config: updates.config, sourceConfig: sourceFor(updates.config) })),
      updatedAt: new Date().toISOString(),
    };
    
    const updatedConfigs = [...configs];
    updatedConfigs[index] = updatedConfig;
    
    await persistConfigs(updatedConfigs);
    setState({ configs: updatedConfigs });

    // Renaming a saved theme must not discard a pending draft of the active import.
    if (updates.config && id === getState().lastLoadedId) {
      setState({ hasUnsavedChanges: false });
      lastConfigSnapshot = JSON.stringify(updates.config);
      await getState().clearDraft();
    }
  },

  deleteConfig: async (id) => {
    const { configs, lastLoadedId } = getState();
    const updatedConfigs = configs.filter(c => c.id !== id);
    
    await persistConfigs(updatedConfigs);
    setState({ 
      configs: updatedConfigs,
      lastLoadedId: lastLoadedId === id ? null : lastLoadedId,
    });
    
    // Clear from storage if we just unloaded this config
    if (lastLoadedId === id) {
      del(LAST_LOADED_KEY);
    }
  },

  loadConfig: (id) => {
    const { configs } = getState();
    const config = configs.find(c => c.id === id);
    if (!config) return;
    
    restoreEditor(config);
    
    setState({ 
      lastLoadedId: id,
      hasUnsavedChanges: false,
    });
    
    // Persist lastLoadedId to storage
    set(LAST_LOADED_KEY, id);
    
    // Reset the snapshot to the newly loaded config
    // This needs to happen after a microtask to ensure config is set
    queueMicrotask(() => {
      lastConfigSnapshot = JSON.stringify(useConfigStore.getState().config);
    });
    
    // Clear draft when loading a saved config
    getState().clearDraft();
  },

  duplicateConfig: async (id) => {
    const { configs } = getState();
    
    // Check limit
    if (configs.length >= MAX_CONFIGS) {
      console.error(`Cannot duplicate: Maximum of ${MAX_CONFIGS} configs reached`);
      return null;
    }
    
    const original = configs.find(c => c.id === id);
    if (!original) return null;
    
    // Generate unique name
    let newName = `${original.name} (Copy)`;
    let counter = 1;
    while (configs.some(c => c.name.toLowerCase() === newName.toLowerCase())) {
      counter++;
      newName = `${original.name} (Copy ${counter})`;
    }
    
    const now = new Date().toISOString();
    const duplicated: LocalSavedConfig = {
      id: generateId(),
      name: newName,
      description: original.description,
      ...snapshot(original),
      createdAt: now,
      updatedAt: now,
      tags: original.tags ? [...original.tags] : undefined,
    };
    
    const updatedConfigs = [...configs, duplicated];
    await persistConfigs(updatedConfigs);
    setState({ configs: updatedConfigs });
    
    return duplicated;
  },

  renameConfig: async (id, newName) => {
    await getState().updateConfig(id, { name: newName });
  },

  // Draft management
  saveDraft: async (config, sourceConfig = sourceFor(config)) => {
    const draftData: DraftData = {
      ...snapshot({ config, sourceConfig }),
      savedAt: new Date().toISOString(),
    };
    await set(DRAFT_STORAGE_KEY, serializeTheme(draftData));
    setState({ 
      draftConfig: draftData.config,
      draftSourceConfig: draftData.sourceConfig ?? null,
      draftSavedAt: draftData.savedAt,
    });
  },

  clearDraft: async () => {
    if (draftTimeout) clearTimeout(draftTimeout);
    await del(DRAFT_STORAGE_KEY);
    setState({ draftConfig: null, draftSourceConfig: null, draftSavedAt: null });
  },

  loadDraft: async () => {
    try {
      const stored = await get<DraftData | string>(DRAFT_STORAGE_KEY);
      const draftData = stored ? restoreTheme(stored) : null;
      if (draftData) {
        setState({ 
          draftConfig: draftData.config,
          draftSourceConfig: draftData.sourceConfig ?? null,
          draftSavedAt: draftData.savedAt,
        });
      }
      return draftData || null;
    } catch {
      return null;
    }
  },

  restoreDraft: () => {
    const { draftConfig, draftSourceConfig } = getState();
    if (!draftConfig) return;
    
    restoreEditor({ config: draftConfig, sourceConfig: draftSourceConfig });
    setState({ hasUnsavedChanges: true });
  },

  // Bundle export/import
  exportAllConfigs: () => {
    const { configs } = getState();
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      configs: configs.map(withoutSource),
    };
  },

  importConfigsBundle: async (bundle, strategy) => {
    const { configs } = getState();
    let imported = 0;
    let skipped = 0;
    
    const newConfigs: SavedConfig[] = [];
    
    for (const config of bundle.configs) {
      // Check limit
      if (configs.length + newConfigs.length >= MAX_CONFIGS) {
        skipped += bundle.configs.length - imported - skipped;
        break;
      }
      
      const existingByName = configs.some(
        c => c.name.toLowerCase() === config.name.toLowerCase()
      );
      const alreadyAdded = newConfigs.some(
        c => c.name.toLowerCase() === config.name.toLowerCase()
      );
      
      if (existingByName || alreadyAdded) {
        if (strategy === 'skip') {
          skipped++;
          continue;
        } else {
          // Rename strategy: generate unique name
          let newName = config.name;
          let counter = 1;
          while (
            configs.some(c => c.name.toLowerCase() === newName.toLowerCase()) ||
            newConfigs.some(c => c.name.toLowerCase() === newName.toLowerCase())
          ) {
            counter++;
            newName = `${config.name} (${counter})`;
          }
          config.name = newName;
        }
      }
      
      const now = new Date().toISOString();
      newConfigs.push({
        ...withoutSource(config),
        id: generateId(), // Generate new ID to avoid conflicts
        createdAt: now,
        updatedAt: now,
      });
      imported++;
    }
    
    if (newConfigs.length > 0) {
      const updatedConfigs = [...configs, ...newConfigs];
      await persistConfigs(updatedConfigs);
      setState({ configs: updatedConfigs });
    }
    
    return { imported, skipped };
  },

  setHasUnsavedChanges: (value) => {
    setState({ hasUnsavedChanges: value });
  },

  clearLastLoadedId: () => {
    setState({ lastLoadedId: null });
    del(LAST_LOADED_KEY);
  },

  autoRestoreLastConfig: async () => {
    const { lastLoadedId, configs } = getState();
    
    if (!lastLoadedId) return null;
    
    const config = configs.find(c => c.id === lastLoadedId);
    if (!config) {
      // Config was deleted, clear the stored ID
      setState({ lastLoadedId: null });
      del(LAST_LOADED_KEY);
      return null;
    }
    
    restoreEditor(config);
    
    setState({ hasUnsavedChanges: false });
    
    // Reset the snapshot
    queueMicrotask(() => {
      lastConfigSnapshot = JSON.stringify(useConfigStore.getState().config);
    });
    
    return config.name;
  },
}));

// Auto-save draft with debounce
let draftTimeout: ReturnType<typeof setTimeout> | null = null;
let dirtyCheckTimeout: ReturnType<typeof setTimeout> | null = null;
let isInitializing = false;

export const setupDraftAutoSave = () => {
  // Initialize snapshot with current config
  lastConfigSnapshot = JSON.stringify(useConfigStore.getState().config);
  isInitializing = true;
  
  // Allow initialization to complete before enabling dirty checks
  setTimeout(() => {
    isInitializing = false;
  }, 100);
  
  return useConfigStore.subscribe((state, previous) => {
    const currentConfigStr = JSON.stringify(state.config);
    
    // Check if config actually changed from last snapshot
    const configChanged = currentConfigStr !== lastConfigSnapshot || state.sourceConfig !== previous.sourceConfig;
    
    if (configChanged) {
      // Update snapshot for next comparison
      lastConfigSnapshot = currentConfigStr;
      
      // Clear any pending timeout
      if (draftTimeout) {
        clearTimeout(draftTimeout);
      }
      
      // Set new timeout for draft save
      draftTimeout = setTimeout(() => {
        useSavedConfigsStore.getState().saveDraft(state.config, state.sourceConfig);
      }, DRAFT_DEBOUNCE_MS);
    }
    
    // Skip dirty check during initialization
    if (isInitializing) return;
    
    // Debounce dirty check to ensure all state updates have settled
    // This handles the case where loadConfig sets config before lastLoadedId
    if (dirtyCheckTimeout) {
      clearTimeout(dirtyCheckTimeout);
    }
    
    dirtyCheckTimeout = setTimeout(() => {
      const { lastLoadedId, configs, hasUnsavedChanges } = useSavedConfigsStore.getState();
      if (lastLoadedId) {
        const savedConfig = configs.find(c => c.id === lastLoadedId);
        if (savedConfig) {
          const currentConfig = JSON.stringify(useConfigStore.getState().config);
          const savedConfigStr = JSON.stringify(savedConfig.config);
          const shouldBeUnsaved = currentConfig !== savedConfigStr;
          
          if (shouldBeUnsaved !== hasUnsavedChanges) {
            useSavedConfigsStore.getState().setHasUnsavedChanges(shouldBeUnsaved);
          }
        }
      }
    }, 50); // Small delay to let state settle
  });
};

// Reset the snapshot when loading a config (called from loadConfig)
export const resetConfigSnapshot = () => {
  lastConfigSnapshot = JSON.stringify(useConfigStore.getState().config);
};

// Helper to check if stored keys exist (for debugging)
export const debugStorageKeys = async () => {
  const allKeys = await keys();
  console.log('IndexedDB keys:', allKeys);
};
