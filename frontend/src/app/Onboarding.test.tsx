import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { completeOnboarding, uploadResume } from "../api/student";
import { Onboarding } from "./Onboarding";

vi.mock("../api/student", () => ({
  completeOnboarding: vi.fn(),
  uploadResume: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

const profile = {
  student_id: "student_test",
  display_name: "Alex",
  target_role_id: null,
  interested_role_ids: [],
  onboarding_completed: false,
  avatar_data_url: null,
  version: 1,
};
const roles = [
  {
    id: "role_backend",
    kind: "Role",
    name: "Backend Developer",
    description: "Build APIs",
  },
  {
    id: "role_data",
    kind: "Role",
    name: "Data Scientist",
    description: "Analyze data",
  },
];

it("requires a role, supports multiple interests, and saves with optional steps skipped", async () => {
  const onComplete = vi.fn();
  vi.mocked(completeOnboarding).mockResolvedValue({
    ...profile,
    onboarding_completed: true,
  });
  render(
    <Onboarding
      token="token"
      profile={profile}
      roles={roles}
      knowledgeAvailable
      onRetryRoles={vi.fn()}
      onComplete={onComplete}
      onResume={vi.fn()}
      onSignOut={vi.fn()}
    />,
  );
  expect(screen.getByRole("button", { name: /continue/i })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Backend Developer/i }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Data Scientist/i }));
  fireEvent.change(screen.getByLabelText(/Primary role for interviews/i), {
    target: { value: "role_data" },
  });
  fireEvent.click(screen.getByRole("button", { name: /continue/i }));
  fireEvent.click(screen.getByRole("button", { name: /skip for now/i }));
  fireEvent.click(screen.getByRole("button", { name: /skip and finish/i }));
  await waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
  expect(completeOnboarding).toHaveBeenCalledWith(
    "token",
    ["role_backend", "role_data"],
    "role_data",
    null,
  );
  expect(uploadResume).not.toHaveBeenCalled();
});

it("lets the user retry when career roles are unavailable", () => {
  const retry = vi.fn().mockResolvedValue(undefined);
  render(
    <Onboarding
      token="token"
      profile={profile}
      roles={[]}
      knowledgeAvailable={false}
      onRetryRoles={retry}
      onComplete={vi.fn()}
      onResume={vi.fn()}
      onSignOut={vi.fn()}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent(/unavailable/i);
  fireEvent.click(screen.getByRole("button", { name: /retry loading roles/i }));
  expect(retry).toHaveBeenCalledOnce();
});
