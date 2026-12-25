import type { ReactNode } from "react";
import { CloseIcon } from "../ui/Icons";

export function StudioHeader({
  title,
  detail,
  closeLabel,
  onClose,
  children,
}: {
  title: string;
  detail?: string;
  closeLabel: string;
  onClose?: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="iv-header">
      <div>
        <strong>{title}</strong>
        {detail && <span>{detail}</span>}
      </div>
      {children}
      {onClose && (
        <button
          type="button"
          className="iv-icon-button"
          onClick={onClose}
          aria-label={closeLabel}
        >
          <CloseIcon size={20} />
        </button>
      )}
    </header>
  );
}
