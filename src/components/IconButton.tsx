import type { ReactNode } from 'react';

export function IconButton({ label, children, onClick }: { label: string; children: ReactNode; onClick: () => void }) {
  return <button type="button" className="icon-button" title={label} aria-label={label} onClick={onClick}>{children}</button>;
}
