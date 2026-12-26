import { useId, useState } from "react";
import { CheckCircleIcon, UploadIcon } from "./Icons";

/** The real file input covers the whole area, so a click, the keyboard and a drop all work. */
export function FilePicker({
  label,
  hint,
  accept,
  current,
  disabled = false,
  onFile,
}: {
  label: string;
  /** Allowed types and size, shown until a file is chosen. */
  hint: string;
  accept: string;
  /** What is chosen now, such as the file name. */
  current?: string | null;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const id = useId();
  const [over, setOver] = useState(false);
  return (
    <div
      className="ui-file"
      data-over={over || undefined}
      data-chosen={!!current || undefined}
      onDragEnter={() => setOver(!disabled)}
      onDragLeave={() => setOver(false)}
      onDrop={() => setOver(false)}
    >
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-detail`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          // Otherwise choosing the same file again would do nothing.
          event.target.value = "";
        }}
      />
      <span className="ui-file-icon">
        {current ? <CheckCircleIcon size={20} /> : <UploadIcon size={20} />}
      </span>
      <span className="ui-file-text">
        <strong id={`${id}-label`}>{label}</strong>
        <small id={`${id}-detail`} role="status">
          {current || hint}
        </small>
      </span>
      <span className="ui-file-action" aria-hidden="true">
        {current ? "Change" : "Choose file"}
      </span>
    </div>
  );
}
