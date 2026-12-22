import { readFileSync, readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// public/samples/graphrag3 is what `graphrag index` 3.3.0 wrote for four short invented documents.
const DIR = "public/samples/graphrag3";
const DOCUMENTS = /(ferry-newsletter|port-notes|survey-report|fishers-minutes)\.txt/;

const open = async (page: Page) => {
  await page.goto("/?data=./samples/graphrag3");
  await expect(page.getByRole("tab", { name: /^Health/ })).toBeVisible();
};

test("every view of a GraphRAG 3 output opens on its rows", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page);

  await page.getByRole("tab", { name: /^Health/ }).click();
  await expect(page.locator(".summary")).toContainText("20 entities and 31 relationships");
  await expect(page.locator(".summary")).toContainText("7 communities on 2 levels");
  await expect(page.locator(".health-count")).toHaveText("nothing to fix");
  await expect(page.locator(".integrity summary")).toContainText("no problems found");

  // v3 renamed the column; the table view has to follow it to documents.
  await page.getByRole("tab", { name: "Types", exact: true }).click();
  const units = page.locator(".tcard", { has: page.locator(".tcard-name", { hasText: "text_units" }) });
  await expect(units.locator("li.col.ref", { hasText: "document_id" })).toContainText("→ documents.id");

  for (const name of ["Graph", "Communities", "Centrality", "Shape checks", "Quality", "Matrix", "Formation"]) {
    await page.getByRole("tab", { name, exact: true }).click();
    await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
  }
  expect(errors).toEqual([]);
});

test("community and entity panels show the report, the claim and the document behind the text", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: /^Health/ }).click();
  await page.locator(".ctable tbody tr").first().click();
  const panel = page.locator("aside.inspector");
  await expect(panel).toContainText("This community is about");
  await expect(panel.locator(".evidence-doc").first()).toHaveText(DOCUMENTS);

  await page.getByPlaceholder("Find a record").fill("GULL FERRIES");
  await page.locator(".finder-hits li button").first().click();
  await expect(panel.locator(".claims")).toContainText("SAFETY VIOLATION · TRUE · 2025-07-19");
  await expect(panel.locator(".evidence-doc").first()).toHaveText(DOCUMENTS);
  await expect(panel).not.toContainText("no document");
});

test("local and global search run on the 3.x tables, with sources named by document", async ({ page }) => {
  // The provider is this route. No request leaves the test.
  const prompts: string[] = [];
  await page.route("https://stub.invalid/v1/**", async (route) => {
    const body = route.request().postDataJSON() as { input?: string | string[]; messages?: { content: string }[] };
    if (route.request().url().endsWith("/embeddings")) {
      const inputs = [body.input ?? ""].flat();
      return route.fulfill({ json: { data: inputs.map((_, index) => ({ index, embedding: Array.from({ length: 64 }, (_v, i) => Math.sin(i + 1)) })) } });
    }
    const prompt = (body.messages ?? []).map((m) => m.content).join("\n");
    prompts.push(prompt);
    const content = prompt.includes('{"points"')
      ? '{"points":[{"description":"The ferry ties the town to the island.","score":80,"reports":["1"]}]}'
      : prompt.includes("## Sources")
        ? "It is in the notes [Data: Sources (1); Entities (1)]."
        : "The town lives off its harbour [Data: Reports (1)].";
    return route.fulfill({ json: { choices: [{ message: { role: "assistant", content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } } });
  });

  await open(page);
  await page.getByRole("tab", { name: "Ask", exact: true }).click();
  await page.getByLabel("Base URL").fill("https://stub.invalid/v1");
  await page.getByLabel("API key").fill("stub");
  await page.getByLabel("Embedding model").fill("stub-embedding");

  await page.getByRole("tab", { name: "Local" }).click();
  await page.getByRole("textbox", { name: "Ask about this index" }).fill("who sails to the island?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.locator(".search .answer")).toContainText("It is in the notes");
  await page.locator(".search .answer .cite button").first().click();
  await expect(page.locator(".search .record-pane h3")).toHaveText(DOCUMENTS);
  expect(prompts[0]).toContain("## Claims");

  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save this run" }).click();
  expect(readFileSync(await (await saved).path(), "utf8")).toMatch(DOCUMENTS);

  await page.getByRole("tab", { name: "Global" }).click();
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.locator(".search .answer")).toContainText("lives off its harbour");
  expect(prompts.some((p) => p.includes("# Reports") && p.includes("This community is about"))).toBe(true);
});

test("the tables and the graph can be exported", async ({ page }) => {
  await open(page);
  await page.getByRole("tab", { name: /^Health/ }).click();
  const csv = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV", exact: true }).click();
  expect(readFileSync(await (await csv).path(), "utf8").trim().split("\n")).toHaveLength(8); // a header and 7 communities

  await page.getByRole("tab", { name: "Graph", exact: true }).click();
  // The button answers only once the canvas is mounted, which is after the text beside it appears.
  await page.waitForFunction(() => {
    const cy = (window as unknown as { __cyNetwork?: { destroyed(): boolean; nodes(): { length: number } } }).__cyNetwork;
    return cy !== undefined && !cy.destroyed() && cy.nodes().length > 0;
  });
  const png = page.waitForEvent("download");
  await page.getByRole("button", { name: "PNG", exact: true }).click();
  expect(readFileSync(await (await png).path()).subarray(1, 4).toString()).toBe("PNG");
});

test("a column that is missing is named on Health instead of leaving a view empty", async ({ page }) => {
  // The browser asks for text_units.parquet and gets the claims table: a real file without the columns.
  await page.route("**/samples/graphrag3/text_units.parquet", (route) =>
    route.fulfill({ body: readFileSync(`${DIR}/covariates.parquet`), contentType: "application/octet-stream" }),
  );
  await open(page);
  await page.getByRole("tab", { name: /^Health/ }).click();
  await expect(page.locator(".health")).toContainText("text_units.parquet has no document_id / document_ids column");
  await expect(page.locator(".integrity")).toContainText("text_units: document_id / document_ids");
  await page.locator("header, body").first().getByRole("button", { name: "한국어" }).click();
  await expect(page.locator(".health")).toContainText("text_units.parquet 에 document_id / document_ids 열이 없습니다");
});

test("choosing the files of an upgraded folder reads the new ones", async ({ page }) => {
  await page.goto("/");
  const legacy = readdirSync("public/samples/legacy").map((name) => `public/samples/legacy/${name}`);
  await page.locator('input[type="file"]').setInputFiles([...legacy, ...readdirSync(DIR).map((name) => `${DIR}/${name}`)]);
  await page.getByRole("tab", { name: /^Health/ }).click();
  await expect(page.locator(".summary")).toContainText("20 entities and 31 relationships");
});
