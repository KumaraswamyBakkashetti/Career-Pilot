import { AccountPanel } from "../profile/AccountPanel";
import type { PageProps } from "./PageProps";
import { PageHead } from "./parts";

export function SettingsPage({ token }: PageProps) {
  return (
    <>
      <PageHead title="Settings" intro="Your account and password." />
      <AccountPanel token={token} />
    </>
  );
}
