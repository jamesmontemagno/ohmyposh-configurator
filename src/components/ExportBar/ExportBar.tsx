import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { NerdIcon } from '../NerdIcon';
import { useConfigStore } from '../../store/configStore';
import { useSavedConfigsStore } from '../../store/savedConfigsStore';
import { useToastStore } from '../../store/toastStore';
import { exportConfig, downloadConfig, copyToClipboard } from '../../utils/configExporter';
import { ImportDialog } from '../ImportDialog';
import { ShareDialog } from '../ShareDialog';
import { SaveConfigDialog } from '../SaveConfigDialog';
import { ConfigCodePreview } from './ConfigCodePreview';
import { ExportReviewDialog } from './ExportReviewDialog';
import { reviewConfigExport } from '../../utils/configReview';
import type { ExportFormat } from '../../types/ohmyposh';

type ExportAction = 'copy' | 'download' | null;

const formatOptions: { value: ExportFormat; label: string; iconName: string }[] = [
  { value: 'json', label: 'JSON', iconName: 'file-json' },
  { value: 'yaml', label: 'YAML', iconName: 'file-code' },
  { value: 'toml', label: 'TOML', iconName: 'file-code' },
];

export function ExportBar() {
  const config = useConfigStore((state) => state.config);
  const sourceConfig = useConfigStore((state) => state.sourceConfig);
  const exportFormat = useConfigStore((state) => state.exportFormat);
  const setExportFormat = useConfigStore((state) => state.setExportFormat);
  const { hasUnsavedChanges, lastLoadedId, configs, updateConfig } = useSavedConfigsStore();
  const showToast = useToastStore((state) => state.showToast);
  const [copied, setCopied] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [showReviewDialog, setShowReviewDialog] = useState(false);
  const [pendingExport, setPendingExport] = useState<ExportAction>(null);
  const [importMethod, setImportMethod] = useState<'file' | 'paste'>('file');
  const [showImportDropdown, setShowImportDropdown] = useState(false);
  const importDropdownRef = useRef<HTMLDivElement>(null);

  // Get the name of the currently loaded config (if any)
  const currentConfigName = lastLoadedId 
    ? configs.find(c => c.id === lastLoadedId)?.name 
    : null;
  const exportReview = useMemo(
    () => reviewConfigExport(sourceConfig, config, exportFormat),
    [sourceConfig, config, exportFormat]
  );

  // Quick save function for keyboard shortcut
  const handleQuickSave = useCallback(async () => {
    if (lastLoadedId) {
      // Update existing config with current config state
      const currentConfig = configs.find(c => c.id === lastLoadedId);
      if (currentConfig) {
        await updateConfig(lastLoadedId, { config: config });
        showToast(`Saved "${currentConfig.name}"`, 'success');
      }
    } else {
      // No config loaded, show dialog
      setShowSaveDialog(true);
    }
  }, [lastLoadedId, configs, updateConfig, config, showToast]);

  // Keyboard shortcut handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+S (Windows/Linux) or Cmd+S (Mac)
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        handleQuickSave();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleQuickSave]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (importDropdownRef.current && !importDropdownRef.current.contains(event.target as Node)) {
        setShowImportDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const performExport = async (action: Exclude<ExportAction, null>) => {
    if (action === 'download') {
      downloadConfig(config, exportFormat, currentConfigName || undefined);
      return;
    }

    const content = exportConfig(config, exportFormat);
    await copyToClipboard(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const requestExport = (action: Exclude<ExportAction, null>) => {
    if (exportReview.losses.length > 0) {
      setPendingExport(action);
      setShowReviewDialog(true);
      return;
    }
    void performExport(action);
  };

  const confirmExport = () => {
    if (pendingExport) {
      void performExport(pendingExport);
      setPendingExport(null);
    }
    setShowReviewDialog(false);
  };

  const handleImportOptionClick = (method: 'file' | 'paste') => {
    setImportMethod(method);
    setShowImportDropdown(false);
    setShowImportDialog(true);
  };

  const configContent = showCode ? exportConfig(config, exportFormat) : '';

  return (
    <div className="bg-[#16213e] border-t border-[#0f3460] relative">
      <div className="flex flex-col gap-2 px-2 sm:px-4 py-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowCode(!showCode)}
            className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-sm text-gray-300 hover:text-white bg-[#0f3460] rounded transition-colors"
            aria-label={showCode ? 'Hide configuration code' : 'View configuration code'}
            title={showCode ? 'Hide configuration code' : 'View configuration code'}
          >
            {showCode ? <NerdIcon icon="ui-eye-off" size={16} /> : <NerdIcon icon="ui-eye" size={16} />}
            <span className="hidden sm:inline">{showCode ? 'Hide' : 'View'} Config</span>
          </button>
          
          <div className="hidden sm:block w-px h-6 bg-[#0f3460]" />
          
          <span className="text-sm text-gray-300 hidden sm:inline">Format:</span>
          <div className="flex items-center gap-1 bg-[#1a1a2e] rounded p-0.5">
            {formatOptions.map((format) => (
              <button
                key={format.value}
                onClick={() => setExportFormat(format.value)}
                className={`px-2 sm:px-3 py-1 text-xs rounded transition-colors ${
                  exportFormat === format.value
                    ? 'bg-[#e94560] text-white'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {format.label}
              </button>
            ))}
          </div>
          {(sourceConfig || exportReview.losses.length > 0) && (
            <button
              onClick={() => {
                setPendingExport(null);
                setShowReviewDialog(true);
              }}
              className="px-2 py-1 text-xs text-amber-300 hover:text-amber-200"
            >
              Review changes
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Save button */}
          <button
            onClick={() => setShowSaveDialog(true)}
            className="relative flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-sm text-gray-300 hover:text-green-400 hover:bg-green-900/20 rounded transition-colors"
            title={lastLoadedId ? `Update "${currentConfigName}"` : "Save to My Configs"}
          >
            <NerdIcon icon="action-save" size={16} />
            <span className="hidden sm:inline">Save</span>
            {/* Unsaved indicator dot */}
            {hasUnsavedChanges && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-amber-500 rounded-full border-2 border-[#16213e]" />
            )}
          </button>

          <div className="relative" ref={importDropdownRef}>
            <button
              onClick={() => setShowImportDropdown(!showImportDropdown)}
              className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-sm text-gray-300 hover:text-white bg-[#0f3460] rounded transition-colors"
              title="Import configuration"
            >
              <NerdIcon icon="action-upload" size={16} />
              <span className="hidden sm:inline">Import</span>
              <NerdIcon icon="ui-chevron-down" size={14} className={`transition-transform ${showImportDropdown ? 'rotate-180' : ''}`} />
            </button>
            
            {showImportDropdown && (
              <div className="absolute right-0 bottom-full mb-2 w-56 bg-[#1a1a2e] border border-[#0f3460] rounded-lg shadow-xl py-1 z-50">
                <button
                  onClick={() => handleImportOptionClick('file')}
                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-300 hover:bg-[#0f3460] hover:text-white transition-colors text-left"
                >
                  <NerdIcon icon="file-json" size={16} />
                  <span>Import from File</span>
                </button>
                <button
                  onClick={() => handleImportOptionClick('paste')}
                  className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-300 hover:bg-[#0f3460] hover:text-white transition-colors text-left"
                >
                  <NerdIcon icon="file-code" size={16} />
                  <span>Paste Configuration</span>
                </button>
              </div>
            )}
          </div>

          <ShareDialog />

          <button
            onClick={() => requestExport('copy')}
            className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-sm text-gray-300 hover:text-white bg-[#0f3460] rounded transition-colors"
            aria-label={copied ? 'Configuration copied' : 'Copy configuration'}
            title={copied ? 'Configuration copied' : 'Copy configuration'}
          >
            {copied ? <NerdIcon icon="ui-check" size={16} className="text-green-400" /> : <NerdIcon icon="action-copy" size={16} />}
            <span className="hidden sm:inline">{copied ? 'Copied!' : 'Copy'}</span>
          </button>

          <button
            onClick={() => requestExport('download')}
            className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-sm text-white bg-[#e94560] hover:bg-[#d63850] rounded transition-colors"
            aria-label="Download configuration"
            title="Download configuration"
          >
            <NerdIcon icon="action-download" size={16} />
            <span className="hidden sm:inline">Download</span>
          </button>
        </div>
      </div>

      {showCode && (
        <div className="border-t border-[#0f3460] max-h-64 overflow-auto">
          {exportReview.losses.length > 0 && (
            <div className="flex items-center justify-between gap-3 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
              <span>{exportReview.losses.length} value(s) will be lost in this export.</span>
              <button
                onClick={() => {
                  setPendingExport(null);
                  setShowReviewDialog(true);
                }}
                className="font-medium underline"
              >
                Review paths
              </button>
            </div>
          )}
          <ConfigCodePreview content={configContent} format={exportFormat} />
        </div>
      )}

      {showImportDialog && (
        <ImportDialog 
          isOpen={showImportDialog} 
          onClose={() => setShowImportDialog(false)} 
          initialMethod={importMethod}
        />
      )}

      <ExportReviewDialog
        isOpen={showReviewDialog}
        format={exportFormat}
        review={exportReview}
        pendingAction={pendingExport}
        onClose={() => {
          setShowReviewDialog(false);
          setPendingExport(null);
        }}
        onConfirm={confirmExport}
      />

      {/* Save Config Dialog */}
      <SaveConfigDialog
        isOpen={showSaveDialog}
        onClose={() => setShowSaveDialog(false)}
        editingId={lastLoadedId}
        onSaveSuccess={(name) => showToast(`Saved "${name}"`, 'success')}
      />
    </div>
  );
}
