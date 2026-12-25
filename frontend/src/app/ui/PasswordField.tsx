import { useId, useState, type ComponentProps } from "react";
import { Field } from "./Field";

const MIN_LENGTH = 12;

export function PasswordField({
  isNew = false,
  ...props
}: Omit<ComponentProps<typeof Field>, "type"> & { isNew?: boolean }) {
  const [visible, setVisible] = useState(false);
  const hint = useId();
  return (
    <div className="ui-password">
      <Field
        type={visible ? "text" : "password"}
        required
        minLength={isNew ? MIN_LENGTH : 1}
        maxLength={128}
        autoComplete={isNew ? "new-password" : "current-password"}
        aria-describedby={isNew ? hint : undefined}
        {...props}
      />
      <button
        type="button"
        aria-label={`${visible ? "Hide" : "Show"} ${props.label.toLowerCase()}`}
        onClick={() => setVisible(!visible)}
      >
        {visible ? "Hide" : "Show"}
      </button>
      {isNew && <small id={hint}>Use at least {MIN_LENGTH} characters.</small>}
    </div>
  );
}
