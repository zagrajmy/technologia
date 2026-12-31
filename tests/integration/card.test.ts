import { expect, it } from "vitest";

import appDrawing from "../../card/app-card.svg?raw";
import docsDrawing from "../../card/technologia-card.svg?raw";
import app from "../../index.html?raw";
import tasks from "../../mise.toml?raw";
import site from "../../mkdocs.yml?raw";
import docs from "../../overrides/main.html?raw";

// The app page repeats these by hand. The docs template reads them from mkdocs.yml.
const url = /^site_url: (\S+)$/m.exec(site)?.[1];
const name = /^site_name: (.*)$/m.exec(site)?.[1];
const description = /^site_description: "(.*)"$/m.exec(site)?.[1];

it("describes the app as the docs site does", () => {
  const meta = /name="description"\s+property="og:description"\s+content="([^"]*)"/.exec(app);
  expect(meta?.[1]).toBe(description);
});

it("titles the app as the docs homepage", () => {
  const words = new RegExp(`property="og:title" content="${name}([^"]*)"`).exec(app)?.[1];
  expect(docs).toContain(`config.site_name ~ "${words}"`);
});

it("names the pictures that site:card renders", () => {
  expect(tasks).toContain("for card in technologia-card app-card;");
  expect(tasks).toContain("docs/assets/$card.png");
  expect(app).toContain(`content="${url}/assets/app-card.png"`);
  expect(docs).toContain('config.site_url ~ "assets/technologia-card.png"');
});

it.each([
  [app, appDrawing],
  [docs, docsDrawing],
])("gives the size and the text of its drawing", (page, drawing) => {
  const alt = /<desc id="d">(.*)<\/desc>/.exec(drawing)?.[1];
  const [, width, height] = /<svg [^>]*width="(\d+)" height="(\d+)"/.exec(drawing) ?? [];
  expect(page).toContain(`property="og:image:width" content="${width}"`);
  expect(page).toContain(`property="og:image:height" content="${height}"`);
  expect(page).toContain(`content="${alt}"`);
});
