import { NerdIcon } from '../NerdIcon';
import type { ExportFormat } from '../../types/ohmyposh';
import type { ConfigReview } from '../../utils/configReview';

type ExportAction = 'copy' | 'download' | 'continue' | null;

interface ExportReviewDialogProps {
  isOpen: boolean;
  format: ExportFormat;
  review: ConfigReview;
  pendingAction: ExportAction;
  onClose: () => void;
  onConfirm: () => void;
}

function PathList({ paths, emptyText }: { paths: string[]; emptyText: string }) {
  if (paths.length === 0) {
    return <p className="text-sm text-gray-400">{emptyText}</p>;
  }

  return (
    <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-lg bg-black/20 p-2">
      {paths.map((path) => (
        <li key={path} className="break-all font-mono text-xs text-gray-200">{path}</li>
      ))}
    </ul>
  );
}

export function ExportReviewDialog({
  isOpen,
  format,
  review,
  pendingAction,
  onClose,
  onConfirm,
}: ExportReviewDialogProps) {
  if (!isOpen) return null;

  const actionText = pendingAction === 'copy'
    ? 'Copy'
    : pendingAction === 'download' ? 'Download' : 'Continue';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-review-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-amber-500/40 bg-[#1a1b2e] shadow-2xl"
      >
        <header className="flex items-center gap-3 border-b border-amber-500/20 bg-amber-900/20 p-4">
          <NerdIcon icon="status-warning" size={22} className="text-amber-400" />
          <div>
            <h2 id="export-review-title" className="font-semibold text-white">
              Review {format.toUpperCase()} export
            </h2>
            <p className="text-sm text-gray-300">
              {review.losses.length > 0
                ? 'Some values will not survive this export format.'
                : 'Review changes, defaults, and migrations before exporting.'}
            </p>
          </div>
        </header>

        <div className="space-y-4 overflow-y-auto p-4">
          {review.losses.length > 0 && (
            <section aria-labelledby="export-losses-title">
              <h3 id="export-losses-title" className="font-medium text-amber-300">
                Lost or unsupported values
              </h3>
              <PathList paths={review.losses} emptyText="" />
            </section>
          )}

          {review.changes.length > 0 && (
            <section aria-labelledby="export-edits-title">
              <h3 id="export-edits-title" className="font-medium text-white">Edits since import</h3>
              <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-lg bg-black/20 p-2">
                {review.changes.map(({ path, kind }, index) => (
                  <li key={`${path}-${index}`} className="break-all font-mono text-xs text-gray-200">
                    {kind}: {path}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {review.defaults.length > 0 && (
            <section aria-labelledby="export-defaults-title">
              <h3 id="export-defaults-title" className="font-medium text-blue-300">Defaults applied</h3>
              <PathList paths={review.defaults} emptyText="" />
            </section>
          )}

          {review.migrations.length > 0 && (
            <section aria-labelledby="export-migrations-title">
              <h3 id="export-migrations-title" className="font-medium text-purple-300">Migrations</h3>
              <PathList paths={review.migrations} emptyText="" />
            </section>
          )}

          {review.losses.length === 0 &&
            review.changes.length === 0 &&
            review.defaults.length === 0 &&
            review.migrations.length === 0 && (
              <p className="text-sm text-gray-300">
                No semantic changes or format-specific data loss were found.
              </p>
            )}
        </div>

        <footer className="flex justify-end gap-3 border-t border-[#0f3460] bg-[#0f0f23] p-4">
          <button
            onClick={onClose}
            className="rounded-lg bg-[#0f3460] px-4 py-2 text-sm font-medium text-gray-200 hover:bg-[#1a4a7a]"
          >
            {pendingAction ? 'Cancel export' : 'Close'}
          </button>
          {pendingAction && (
            <button
              onClick={onConfirm}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              {actionText} anyway
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
