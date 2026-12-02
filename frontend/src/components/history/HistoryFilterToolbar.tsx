import { ChangeEvent } from "react";

interface HistoryFilterToolbarProps {
  searchQuery: string;
  onSearchChange: (e: ChangeEvent<HTMLInputElement>) => void;
}

export function HistoryFilterToolbar({ searchQuery, onSearchChange }: HistoryFilterToolbarProps) {
  return (
    <div className="flex items-center bg-surface-lowest border border-surface-high rounded-lg p-3">
      <div className="relative flex-1">
        <input
          type="text"
          value={searchQuery}
          onChange={onSearchChange}
          placeholder="Cari makanan..."
          className="w-full pl-9 pr-3 py-1.5 text-xs bg-surface-low border border-surface-high rounded-md text-on-surface placeholder:text-outline outline-none focus:border-primary"
        />
        <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-outline pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      </div>
    </div>
  );
}
