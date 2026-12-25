import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const RAW_COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/gi;

it("keeps every colour in tokens.css", () => {
  const folder = "src/app";
  const strays = readdirSync(folder, { recursive: true })
    .map(String)
    .filter((name) => name.endsWith(".css") && name !== "tokens.css")
    .flatMap((name) =>
      (readFileSync(`${folder}/${name}`, "utf8").match(RAW_COLOUR) ?? []).map(
        (colour) => `${name}: ${colour}`,
      ),
    );
  expect(strays).toEqual([]);
});
