import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { StudentRecords } from "../useStudentRecords";
import { ResumePanel } from "./ResumePanel";

it("shows the chosen resume, uploads it and clears it once the list reloads", () => {
  const upload = vi.fn();
  const records = { busy: false, resumes: [], upload };
  const panel = (value: object) => (
    <ResumePanel records={value as unknown as StudentRecords} />
  );
  const { rerender } = render(panel(records));
  const button = screen.getByRole("button", { name: "Upload and process" });
  const input = screen.getByLabelText("PDF or DOCX resume");
  expect(button).toBeDisabled();
  expect(input).toHaveAccessibleDescription(/Up to 5 MB/);

  const file = new File(["%PDF"], "asha.pdf", { type: "application/pdf" });
  fireEvent.change(input, { target: { files: [file] } });
  expect(input).toHaveAccessibleDescription("asha.pdf");
  fireEvent.click(button);
  expect(upload).toHaveBeenCalledExactlyOnceWith(file);

  // A failed upload keeps the list, so the file stays ready to send again.
  rerender(panel({ ...records }));
  expect(button).toBeEnabled();
  rerender(panel({ ...records, resumes: [] }));
  expect(button).toBeDisabled();
});
