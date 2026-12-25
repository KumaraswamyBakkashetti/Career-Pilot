import { Component, type ReactNode } from "react";
import { Button } from "./ui/Button";

/** Keeps a crash, or a screen that could not be downloaded, from leaving a blank page. */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="screen-message">
        <h1>Something went wrong.</h1>
        <p role="alert">
          This screen could not be shown. Answers you already sent are saved.
        </p>
        <Button onClick={() => window.location.reload()}>Reload page</Button>
      </main>
    );
  }
}
