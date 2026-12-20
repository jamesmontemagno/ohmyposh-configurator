import { useState, useRef, useEffect, useMemo } from 'react';
import { NerdIcon } from '../NerdIcon';
import { useConfigStore } from '../../store/configStore';
import { useSavedConfigsStore } from '../../store/savedConfigsStore';
import { exportConfig } from '../../utils/configExporter';
import { reviewConfigExport } from '../../utils/configReview';
import { ExportReviewDialog } from '../ExportBar/ExportReviewDialog';
import { getCategories, getIconsByCategory as getIconsByCategoryFromLib } from '../../constants/nerdFontIcons';

type ShareMode = 'menu' | 'library' | 'gist';

export function ShareDialog() {
  const [mode, setMode] = useState<ShareMode>('menu');
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  
  // Library submission state
  const [configName, setConfigName] = useState('');
  const [description, setDescription] = useState('');
  const [author, setAuthor] = useState('');
  const [tags, setTags] = useState('');
  const [icon, setIcon] = useState('misc-star');
  const [isIconPickerOpen, setIsIconPickerOpen] = useState(false);
  const [openedSubmission, setOpenedSubmission] = useState(false);
  const [showExportReview, setShowExportReview] = useState(false);
  const [pendingShareAction, setPendingShareAction] = useState<'gist' | 'issue' | null>(null);
  
  const config = useConfigStore((state) => state.config);
  const sourceConfig = useConfigStore((state) => state.sourceConfig);
  const { lastLoadedId, configs } = useSavedConfigsStore();
  const exportReview = useMemo(
    () => reviewConfigExport(sourceConfig, config, 'json'),
    [sourceConfig, config]
  );
  
  // Get current config name if available
  const currentSavedConfig = lastLoadedId ? configs.find(c => c.id === lastLoadedId) : null;

  // Get all icons organized by category
  const categories = getCategories();
  const iconsByCategory: Record<string, string[]> = {};
  categories.forEach(cat => {
    iconsByCategory[cat] = getIconsByCategoryFromLib(cat).map(icon => icon.id);
  });

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOpenLibraryDialog = () => {
    setShowDropdown(false);
    // Pre-fill with saved config name if available
    if (currentSavedConfig) {
      setConfigName(currentSavedConfig.name);
      setDescription(currentSavedConfig.description || '');
      setTags(currentSavedConfig.tags?.join(', ') || '');
    }
    setMode('library');
  };

  const createGist = () => {
    setShowDropdown(false);
    
    // Get the config as JSON
    const configJson = exportConfig(config, 'json');
    
    // Copy to clipboard first
    navigator.clipboard.writeText(configJson);
    
    // Show gist dialog with instructions
    setMode('gist');
  };

  const handleOpenSubmissionIssue = () => {
    const submissionBody = [
      '## Theme Details',
      '',
      `- **Theme Name:** ${configName.trim()}`,
      `- **Author:** ${author.trim()}`,
      `- **Description:** ${description.trim().replace(/\s+/g, ' ')}`,
      `- **Icon:** ${icon}`,
      `- **Tags:** ${tags.split(',').map((tag) => tag.trim()).filter(Boolean).join(', ')}`,
      '',
      '## Configuration',
      '',
      '```json',
      exportConfig(config, 'json'),
      '```',
      '',
      '## License Confirmation',
      '',
      '- [x] I confirm this configuration is my original work or is properly attributed, and I contribute it under the MIT License.',
    ].join('\n');
    const parameters = new URLSearchParams({
      template: 'theme-submission.md',
      title: `[Theme] ${configName.trim()}`,
      labels: 'theme:submission',
      body: submissionBody,
    });

    window.open(
      `https://github.com/jamesmontemagno/ohmyposh-configurator/issues/new?${parameters.toString()}`,
      '_blank',
      'noopener,noreferrer',
    );
    setOpenedSubmission(true);
  };

  const requestShareAction = (action: 'gist' | 'issue') => {
    if (action === 'gist') setShowDropdown(false);
    if (exportReview.losses.length > 0) {
      setPendingShareAction(action);
      setShowExportReview(true);
      return;
    }
    if (action === 'gist') createGist();
    else handleOpenSubmissionIssue();
  };

  const confirmShareAction = () => {
    const action = pendingShareAction;
    setPendingShareAction(null);
    setShowExportReview(false);
    if (action === 'gist') createGist();
    else if (action === 'issue') handleOpenSubmissionIssue();
  };

  const handleClose = () => {
    setMode('menu');
    setIsIconPickerOpen(false);
  };

  const isFormValid = configName && description && author;

  return (
    <>
      {/* Share button with dropdown */}
      <div className="relative" ref={dropdownRef}>
        <button
          onClick={() => setShowDropdown(!showDropdown)}
          className="flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-sm text-gray-300 hover:text-white bg-[#0f3460] rounded transition-colors"
          title="Share your configuration"
        >
          <NerdIcon icon="action-share" size={16} />
          <span className="hidden sm:inline">Share</span>
          <NerdIcon icon="ui-chevron-down" size={14} className={`transition-transform ${showDropdown ? 'rotate-180' : ''}`} />
        </button>
        
        {showDropdown && (
          <div className="absolute right-0 bottom-full mb-2 w-56 bg-[#1a1a2e] border border-[#0f3460] rounded-lg shadow-xl py-1 z-50">
            <button
              onClick={handleOpenLibraryDialog}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-300 hover:bg-[#0f3460] hover:text-white transition-colors text-left"
            >
              <NerdIcon icon="symbol-heart" size={16} />
              <span>Add to Theme Library</span>
            </button>
            <button
              onClick={() => requestShareAction('gist')}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-300 hover:bg-[#0f3460] hover:text-white transition-colors text-left"
            >
              <NerdIcon icon="vcs-github" size={16} />
              <span>Create GitHub Gist</span>
            </button>
          </div>
        )}
      </div>

      {/* Library submission dialog */}
      {mode === 'library' && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#1a1b2e] border border-gray-700 rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-hidden flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-700">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-purple-600 rounded-lg">
                  <NerdIcon icon="symbol-heart" size={20} className="text-white" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white">Add to Theme Library</h2>
                  <p className="text-sm text-gray-400">
                    Contribute your theme to the community
                  </p>
                </div>
              </div>
              <button
                onClick={handleClose}
                className="p-2 hover:bg-gray-700 rounded-lg transition-colors"
              >
                <NerdIcon icon="ui-close" size={20} className="text-gray-400" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4">
                <p className="text-sm text-blue-300">
                  <strong>How it works:</strong> Fill in the details below and open a prefilled GitHub
                  issue. A maintainer will review it and create the pull request for you.
                </p>
              </div>

              {/* Form */}
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Configuration Name *
                  </label>
                  <input
                    type="text"
                    value={configName}
                    onChange={(e) => setConfigName(e.target.value)}
                    placeholder="e.g., My Awesome Theme"
                    className="dialog-input w-full px-3 py-2 bg-[#0f0f23] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Description *
                  </label>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Brief description of your configuration..."
                    rows={3}
                    className="dialog-input w-full px-3 py-2 bg-[#0f0f23] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-purple-500 resize-none"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Your Name/Username *
                  </label>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="e.g., John Doe or @johndoe"
                    className="dialog-input w-full px-3 py-2 bg-[#0f0f23] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                  />
                </div>

                <div className="relative">
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Icon
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsIconPickerOpen(!isIconPickerOpen)}
                    className="dialog-input w-full px-3 py-2 bg-[#0f0f23] border border-gray-700 rounded-lg text-white hover:border-purple-500 focus:outline-none focus:border-purple-500 transition-colors flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <NerdIcon icon={icon} size={18} />
                      <span>{icon}</span>
                    </div>
                    <NerdIcon icon="ui-chevron-down" size={16} className="text-gray-400" />
                  </button>
                  {isIconPickerOpen && (
                    <div className="dialog-input absolute z-10 w-full mt-1 bg-[#0f0f23] border border-gray-700 rounded-lg shadow-xl max-h-96 overflow-y-auto">
                      <div className="p-3 space-y-4">
                        {Object.entries(iconsByCategory).map(([category, icons]) => (
                          <div key={category}>
                            <h4 className="text-xs font-semibold text-gray-400 mb-2 px-1">{category}</h4>
                            <div className="grid grid-cols-6 gap-1">
                              {icons.map((iconName) => (
                                <button
                                  key={iconName}
                                  type="button"
                                  onClick={() => {
                                    setIcon(iconName);
                                    setIsIconPickerOpen(false);
                                  }}
                                  className={`flex items-center justify-center p-2 rounded hover:bg-gray-700 transition-colors ${
                                    icon === iconName ? 'bg-purple-600/20 border border-purple-500' : ''
                                  }`}
                                  title={iconName}
                                >
                                  <NerdIcon icon={iconName} size={20} className="text-gray-300" />
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    placeholder="e.g., minimal, developer, colorful"
                    className="dialog-input w-full px-3 py-2 bg-[#0f0f23] border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              {/* Instructions */}
              <div className="bg-gray-800 rounded-lg p-4 space-y-3">
                <h3 className="text-sm font-semibold text-white">Submission Steps:</h3>
                <ol className="space-y-2 text-sm text-gray-300 list-decimal list-inside">
                  <li>Fill in all required fields above</li>
                  <li>Click "Open Submission Issue" to review and submit the prefilled issue</li>
                  <li>A maintainer reviews your submission and applies the approval label</li>
                  <li>The approved submission is validated and turned into a draft pull request automatically</li>
                </ol>
              </div>
            </div>

            {/* Footer */}
            <div className="dialog-subtle-surface p-6 border-t border-gray-700 space-y-4">
              <a
                href="https://github.com/jamesmontemagno/ohmyposh-configurator/blob/main/CONTRIBUTING.md"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-gray-400 hover:text-gray-300 transition-colors"
              >
                <NerdIcon icon="ui-external-link" size={14} />
                View Contribution Guide
              </a>
              <div className="flex items-center justify-end gap-3">
                <button
                  onClick={handleClose}
                  className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={() => requestShareAction('issue')}
                  disabled={!isFormValid}
                  className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 disabled:cursor-not-allowed text-white rounded-lg transition-colors text-sm"
                >
                  {openedSubmission ? (
                    <>
                      <NerdIcon icon="ui-check" size={16} />
                      Issue Opened
                    </>
                  ) : (
                    <>
                      <NerdIcon icon="vcs-github" size={16} />
                      Open Submission Issue
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gist creation dialog */}
      {mode === 'gist' && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[#1a1b2e] border border-gray-700 rounded-xl shadow-2xl max-w-md w-full">
            {/* Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-700">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-gray-700 rounded-lg">
                  <NerdIcon icon="vcs-github" size={20} className="text-white" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white">Create GitHub Gist</h2>
                  <p className="text-sm text-gray-400">Share your theme via Gist</p>
                </div>
              </div>
              <button
                onClick={handleClose}
                className="p-2 hover:bg-gray-700 rounded-lg transition-colors"
              >
                <NerdIcon icon="ui-close" size={20} className="text-gray-400" />
              </button>
            </div>

            {/* Content */}
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3 p-4 bg-green-500/10 border border-green-500/30 rounded-lg">
                <NerdIcon icon="ui-check" size={24} className="text-green-400 flex-shrink-0" />
                <div>
                  <p className="text-sm font-medium text-green-300">Configuration copied!</p>
                  <p className="text-xs text-green-400/80">Your config is ready to paste</p>
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-white">Next steps:</h3>
                <ol className="space-y-2 text-sm text-gray-300 list-decimal list-inside">
                  <li>GitHub Gist has opened in a new tab</li>
                  <li>Click "Add file" if needed</li>
                  <li>Name your file <code className="bg-gray-800 px-1.5 py-0.5 rounded text-xs text-purple-300">my-theme.omp.json</code></li>
                  <li>Paste your configuration (Ctrl/Cmd + V)</li>
                  <li>Add a description and click "Create gist"</li>
                  <li>Share the gist URL with others!</li>
                </ol>
              </div>

              <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-3">
                <p className="text-xs text-blue-300">
                  <strong>Tip:</strong> Make it a "Public" gist so others can easily use your theme with Oh My Posh!
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-gray-700 flex justify-end gap-3">
              <button
                onClick={handleClose}
                className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
              >
                Close
              </button>
              <a
                href="https://gist.github.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg transition-colors text-sm"
              >
                <NerdIcon icon="vcs-github" size={16} />
                Open GitHub Gist
              </a>
            </div>
          </div>
        </div>
      )}

      <ExportReviewDialog
        isOpen={showExportReview}
        format="json"
        review={exportReview}
        pendingAction={pendingShareAction ? 'continue' : null}
        onClose={() => {
          setShowExportReview(false);
          setPendingShareAction(null);
        }}
        onConfirm={confirmShareAction}
      />
    </>
  );
}
