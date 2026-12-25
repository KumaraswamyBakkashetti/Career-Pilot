import type { ComponentProps } from "react";
import "./ui.css";

export function Field({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="ui-field">
      {label}
      <input {...props} />
    </label>
  );
}
