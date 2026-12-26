import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// Screens loaded on demand can take over a second on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => cleanup());

afterEach(() => window.localStorage?.clear());
