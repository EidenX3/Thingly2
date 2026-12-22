import { useRef, useState } from 'react';
import { Ellipsis, Pencil, Trash2 } from 'lucide-react';

export function ReviewActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => Promise<void> }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [deleting, setDeleting] = useState(false);

  return (
    <details ref={menu} className="relative shrink-0" onKeyDown={event => {
      if (event.key === 'Escape' && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector('summary')?.focus();
      }
    }}>
      <summary aria-label="Review options" className="grid h-9 w-9 cursor-pointer list-none place-items-center rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 [&::-webkit-details-marker]:hidden">
        <Ellipsis size={18} aria-hidden="true" />
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-40 rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
        <button type="button" disabled={deleting} onClick={() => {
          if (menu.current) menu.current.open = false;
          onEdit();
        }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-100">
          <Pencil size={14} aria-hidden="true" /> Edit review
        </button>
        <button type="button" disabled={deleting} onClick={async () => {
          if (!window.confirm('Delete this review?')) return;
          setDeleting(true);
          try { await onDelete(); } finally { setDeleting(false); }
        }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50 disabled:opacity-60">
          <Trash2 size={14} aria-hidden="true" /> {deleting ? 'Deleting…' : 'Delete review'}
        </button>
      </div>
    </details>
  );
}
