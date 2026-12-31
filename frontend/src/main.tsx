import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { ErrorBoundary } from "./app/ErrorBoundary";
import { startTheme } from "./app/theme";
import "@fontsource-variable/inter";
import "./app/tokens.css";
import "./app/ui/controls.css";
import "./app/styles.css";
import "./app/workspace-pages.css";

startTheme();
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
