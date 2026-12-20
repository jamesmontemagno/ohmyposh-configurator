import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConfigStore } from '../../../store/configStore';
import { useToastStore } from '../../../store/toastStore';
import * as exporter from '../../../utils/configExporter';
import { importParsedConfig } from '../../../utils/configImporter';
import { ExportBar } from '../ExportBar';

describe('ExportBar review', () => {
  let container: HTMLDivElement;
  let root: Root;
  const writeText = vi.fn<(text: string) => Promise<void>>();
  const download = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    writeText.mockReset().mockResolvedValue(undefined);
    download.mockReset();
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(download);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useConfigStore.setState(useConfigStore.getInitialState());
    useToastStore.setState({ toasts: [] });
    vi.restoreAllMocks();
  });

  function renderTheme(theme: Record<string, unknown>) {
    useConfigStore.setState({ ...importParsedConfig({ blocks: [], ...theme }), exportFormat: 'toml' });
    act(() => root.render(<ExportBar />));
  }

  async function click(label: string) {
    const button = Array.from(container.querySelectorAll('button')).find(
      el => el.getAttribute('aria-label') === label || el.title === label || el.textContent?.trim().endsWith(label)
    );
    expect(button, label).toBeDefined();
    await act(async () => button!.click());
  }

  it('shows the reviewed text and waits for explicit consent before copying or downloading', async () => {
    renderTheme({ values: [1, null, 2] });
    await click('View configuration code');
    const preview = container.querySelector('pre')?.textContent;
    expect(preview).toContain('values = [ 1, 2 ]');
    await click('Review paths');
    expect(container.querySelector('dialog[open]')?.textContent).toContain('$.values[1]');
    expect(container.textContent).not.toContain('anyway');
    await click('Close');

    await click('Copy configuration');
    await click('Cancel export');
    expect(writeText).not.toHaveBeenCalled();
    await click('Copy configuration');
    await click('Copy anyway');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(preview);

    await click('Download configuration');
    await click('Cancel export');
    expect(download).not.toHaveBeenCalled();
    await click('Download configuration');
    await click('Download anyway');
    expect(download).toHaveBeenCalledOnce();
    expect(container.querySelector('dialog')).toBeNull();
  });

  it('blocks an invalid preview and export, then recovers by switching formats', async () => {
    renderTheme({ mixed: [true, 'two'] });
    await click('View configuration code');
    expect(container.querySelector('pre')).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('mixed-type arrays');
    for (const action of ['Copy configuration', 'Download configuration']) {
      await click(action);
      const dialog = container.querySelector('dialog[open]');
      expect(dialog?.textContent).toContain('$.mixed');
      expect(dialog?.textContent).not.toContain('anyway');
      await click('Close');
    }
    expect(writeText).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();

    await click('YAML');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await click('Copy configuration');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(container.querySelector('pre')?.textContent);
  });

  it('reviews JSON for sharing even when another export format is selected', async () => {
    renderTheme({ tooltips: [{ properties: { format: 'old' }, options: { format: 'new' } }] });
    await click('Share your configuration');
    await click('Create GitHub Gist');
    const dialog = container.querySelector('dialog[open]');
    expect(dialog?.textContent).toContain('Review JSON export');
    expect(dialog?.textContent).toContain('$.tooltips[0].properties.format');
    await act(async () => { dialog!.dispatchEvent(new Event('cancel')); });
    expect(container.querySelector('dialog')).toBeNull();
    expect(writeText).not.toHaveBeenCalled();

    await click('Share your configuration');
    await click('Create GitHub Gist');
    await click('Continue anyway');
    expect(writeText).toHaveBeenCalledOnce();
    expect(JSON.parse(writeText.mock.calls[0][0]).tooltips[0].options.format).toBe('new');
  });

  it('does not claim a successful copy or Gist when clipboard access is denied', async () => {
    renderTheme({});
    writeText.mockRejectedValue(new Error('Clipboard unavailable'));
    await click('Copy configuration');
    expect(container.textContent).not.toContain('Copied!');
    await click('Share your configuration');
    await click('Create GitHub Gist');
    expect(container.textContent).not.toContain('ready to paste');
    expect(useToastStore.getState().toasts.map(toast => toast.type)).toEqual(['error', 'error']);
  });

  it('does not offer to share a failed JSON export', async () => {
    renderTheme({});
    vi.spyOn(exporter, 'exportConfig').mockImplementation(() => { throw new Error('Failed'); });
    await click('Share your configuration');
    await click('Create GitHub Gist');
    expect(container.querySelector('dialog[open]')?.textContent).toContain('Cannot export JSON');
    expect(container.textContent).not.toContain('anyway');
    await click('Close');
    expect(writeText).not.toHaveBeenCalled();
  });
});
