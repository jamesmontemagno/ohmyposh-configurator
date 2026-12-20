import { useEffect, useRef } from 'react';
import { NerdIcon } from '../NerdIcon';
import type { ExportFormat } from '../../types/ohmyposh';
import type { ConfigReview } from '../../utils/configReview';

type ExportAction = 'copy' | 'download' | 'continue' | null;

interface ExportReviewDialogProps {
  format: ExportFormat;
  review: ConfigReview;
  pendingAction: ExportAction;
  onClose: () => void;
  onConfirm: () => void;
}

function PathList({ paths }: { paths: string[] }) {
  return (
    <ul className="dialog-subtle-surface mt-2 max-h-36 space-y-1 overflow-y-auto rounded-lg p-2">
      {paths.map((path) => (
        <li key={path} className="wrap-anywhere font-mono text-xs text-gray-200">{path}</li>
      ))}
    </ul>
  );
}

export function ExportReviewDialog({
  format,
  review,
  pendingAction,
  onClose,
  onConfirm,
}: ExportReviewDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  const hasLosses = review.losses.length > 0;
  const canConfirm = pendingAction && review.content !== null;
  const actionText = pendingAction === 'copy'
    ? 'Copy'
    : pendingAction === 'download' ? 'Download' : 'Continue';

  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      aria-labelledby="export-review-title"
      aria-describedby="export-review-summary"
      className="m-auto w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-xl border border-[#0f3460] bg-[#1a1b2e] shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm"
    >
      <div className="flex max-h-[90dvh] flex-col">
        <header className={`flex items-center gap-3 border-b border-[#0f3460] p-4 ${hasLosses ? 'bg-amber-900/30' : 'bg-blue-900/30'}`}>
          {hasLosses
            ? <NerdIcon icon="status-warning" size={22} className="text-amber-400" />
            : <NerdIcon icon="status-info" size={22} className="text-blue-300" />}
          <div>
            <h2 id="export-review-title" className="font-semibold text-white">
              {review.error ? 'Cannot export' : 'Review'} {format.toUpperCase()}{!review.error && ' export'}
            </h2>
            <p id="export-review-summary" className="text-sm text-gray-300">
              {review.error ?? (hasLosses
                ? 'This export will change or omit some values.'
                : 'Review changes, defaults, and migrations before exporting.')}
            </p>
          </div>
        </header>

        <div className="space-y-4 overflow-y-auto p-4">
          {hasLosses && (
            <section aria-labelledby="export-losses-title">
              <h3 id="export-losses-title" className="font-medium text-amber-300">
                {review.error ? 'Unsupported values' : 'Lost or changed values'}
              </h3>
              <PathList paths={review.losses} />
            </section>
          )}

          {review.changes.length > 0 && (
            <section aria-labelledby="export-edits-title">
              <h3 id="export-edits-title" className="font-medium text-white">Edits since import</h3>
              <PathList paths={review.changes.map(({ path, kind }) => `${kind}: ${path}`)} />
            </section>
          )}

          {review.defaults.length > 0 && (
            <section aria-labelledby="export-defaults-title">
              <h3 id="export-defaults-title" className="font-medium text-blue-300">Defaults applied</h3>
              <PathList paths={review.defaults} />
            </section>
          )}

          {review.migrations.length > 0 && (
            <section aria-labelledby="export-migrations-title">
              <h3 id="export-migrations-title" className="font-medium text-purple-300">Migrations</h3>
              <p className="text-sm text-gray-300">
                When values conflict, <code>options</code> take precedence over <code>properties</code>.
              </p>
              <PathList paths={review.migrations} />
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

        <footer className="flex flex-wrap justify-end gap-3 border-t border-[#0f3460] bg-[#0f0f23] p-4">
          <button
            onClick={onClose}
            className="rounded-lg bg-[#0f3460] px-4 py-2 text-sm font-medium text-gray-200 hover:bg-[#1a4a7a]"
          >
            {canConfirm ? 'Cancel export' : 'Close'}
          </button>
          {canConfirm && (
            <button
              onClick={onConfirm}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
            >
              {actionText} anyway
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}
