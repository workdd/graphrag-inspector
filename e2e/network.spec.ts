import { expect, test } from "@playwright/test";

// The app opens on the whole knowledge graph; communities are something you add to it.
test("network view opens by default and arranges entity types in columns", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await expect(page.getByRole("tab", { name: "Graph", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".rail")).toHaveCount(0);
  // The schema is the frame: each type is one node until it is opened.
  await expect(page.locator(".graph-stats")).toContainText("types drawn", { timeout: 30_000 });
  const arrange = page.locator(".control", { hasText: new RegExp("^Arrange") }).locator("select");
  await expect(arrange).toHaveValue("schema");
  await arrange.selectOption("layers");
  await expect(page.locator(".graph-stats")).toContainText("point forward", { timeout: 30_000 });

  // Communities start off and are added as an overlay.
  const communities = page.locator(".control", { hasText: new RegExp("^Communities") }).locator("select");
  await expect(communities).toHaveValue("off");
  await communities.selectOption("clouds");
  await expect(page.locator("canvas.cloud-layer")).toHaveCount(1);

  await arrange.selectOption("force");
  await expect(page.locator(".graph-stats")).not.toContainText("point forward");
});

test("hiding a relationship type redraws the graph without it", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await page.locator(".control", { hasText: new RegExp("^Arrange") }).locator("select").selectOption("layers");
  await expect(page.locator(".graph-stats")).toContainText("233 relationships", { timeout: 30_000 });
  await page.locator(".graph-legend button", { hasText: "related" }).first().click();
  await expect(page.locator(".graph-stats")).toContainText("0 relationships");
});

test("the schema strip walks the data outwards one relationship at a time", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await expect(page.locator(".schema-strip .chip").first()).toBeVisible({ timeout: 30_000 });
  // Every entity type is on the strip, grouped into layers.
  await expect(page.locator(".strip-band")).not.toHaveCount(0);

  await page.locator(".schema-strip .chip", { hasText: "Service" }).first().click();
  await expect(page.locator(".chip.static")).toContainText("from the schema: Service");
  await expect(page.locator(".schema-strip .chip.on").first()).toBeVisible();
});

test("part and whole are the same switch in every arrangement", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  const show = page.locator(".control", { hasText: new RegExp("^Show") }).locator("select");
  const arrange = page.locator(".control", { hasText: new RegExp("^Arrange") }).locator("select");
  await expect(show).toHaveValue("some");
  await expect(page.locator(".graph-stats")).toContainText("Part:", { timeout: 30_000 });

  await arrange.selectOption("layers");
  await expect(page.locator(".graph-stats")).toContainText("Part:", { timeout: 30_000 });
  await show.selectOption("all");
  await expect(page.locator(".graph-stats")).toContainText("Whole:", { timeout: 30_000 });
  // Whole means whole, isolated records included.
  await expect(page.locator(".graph-stats")).toContainText("189 of 189 entities");
});

test("opening a type names two records and counts the rest", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await expect(page.locator(".graph-stats")).toContainText("types drawn", { timeout: 30_000 });
  await expect(page.locator(".graph-stats")).toContainText("names its two busiest records");
  // Nothing on screen offers a node count to choose.
  await expect(page.locator(".control", { hasText: "At most" })).toHaveCount(0);
  await expect(page.locator(".graph-view")).not.toContainText("800");
});

test("communities are laid out together when the clouds are on", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await page.locator(".control", { hasText: new RegExp("^Arrange") }).locator("select").selectOption("force");
  await page.locator(".control", { hasText: new RegExp("^Communities") }).locator("select").selectOption("clouds");
  await expect(page.locator("canvas.cloud-layer")).toHaveCount(1);
  await expect(page.locator(".graph-stats")).toContainText("entities and", { timeout: 30_000 });
});

test("turning communities on lays them out as separate blobs", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await expect(page.locator(".graph-stats")).toContainText("types drawn", { timeout: 30_000 });
  // Asking for communities from the schema view has to show them, not do nothing.
  await page.locator(".control", { hasText: new RegExp("^Communities") }).locator("select").selectOption("clouds");
  await expect(page.locator(".control", { hasText: new RegExp("^Arrange") }).locator("select")).toHaveValue("force");
  await expect(page.locator(".graph-stats")).toContainText("entities and", { timeout: 30_000 });
  await expect(page.locator("canvas.cloud-layer")).toHaveCount(1);
});

// Turning communities on has to name them, and clicking a record must not fade the picture away.
test("communities are named on the canvas and listed under it, at any zoom", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await expect(page.locator(".graph-stats")).toContainText("types drawn", { timeout: 30_000 });
  await page.locator(".control", { hasText: new RegExp("^Communities") }).locator("select").selectOption("clouds");
  const canvas = page.locator("canvas.cloud-layer");
  await expect(canvas).toHaveCount(1);

  // Every community is listed with the colour it was drawn in, so no name is ever out of reach.
  const listed = page.locator(".graph-legend", { hasText: "Communities" }).locator("button.legend-item");
  await expect(listed.first()).toBeVisible({ timeout: 30_000 });
  const names = await listed.count();
  expect(names).toBeGreaterThan(1);

  // Names are on the canvas with the whole graph in view, not only once it is zoomed into.
  await page.locator(".btn", { hasText: "Fit" }).click();
  await expect.poll(async () => Number(await canvas.getAttribute("data-names")), { timeout: 15_000 }).toBeGreaterThan(0);

  // Reading a community from the list puts it in the inspector without leaving the graph.
  await listed.first().click();
  await expect(page.locator(".inspector h2")).not.toBeEmpty();
  await expect(page.getByRole("tab", { name: "Graph", exact: true })).toHaveAttribute("aria-selected", "true");
});

// A community is mostly the links between its members, so a clickable edge makes the community
// itself unclickable over most of its area. Links are read from the inspector instead.
test("links take no clicks, so a tap inside a community reads the community", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await expect(page.locator(".graph-stats")).toContainText("types drawn", { timeout: 30_000 });
  await page.locator(".control", { hasText: new RegExp("^Communities") }).locator("select").selectOption("clouds");
  await expect(page.locator("canvas.cloud-layer")).toHaveCount(1);
  await expect.poll(async () => Number(await page.locator("canvas.cloud-layer").getAttribute("data-names")), { timeout: 20_000 }).toBeGreaterThan(0);

  const canvas = page.locator(".graph-canvas");
  const box = (await canvas.boundingBox())!;
  const headings: string[] = [];
  for (const [fx, fy] of [[0.5, 0.5], [0.42, 0.58], [0.58, 0.42], [0.5, 0.35], [0.35, 0.5]]) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(400);
    headings.push((await page.locator(".inspector h2").first().innerText().catch(() => "")).trim());
  }
  // A relationship heading reads "A → B"; no click may ever produce one.
  expect(headings.filter((heading) => heading.includes("\u2192"))).toEqual([]);
  // and at least one of those clicks landed on a community rather than on nothing
  expect(headings.filter((heading) => heading !== "").length).toBeGreaterThan(0);
});

// Mirrors notARecord in NetworkView.tsx.
const NOT_A_RECORD = ["typenode", "typebox", "commgroup", "summary", "band"];

// A click reads a record where it stands. The graph it sits in has to stay on screen.
test("clicking a record keeps the graph and centres it only on a double-click", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await expect(page.locator(".graph-stats")).toContainText("types drawn", { timeout: 30_000 });
  const arrange = page.locator(".control", { hasText: new RegExp("^Arrange") }).locator("select");
  await arrange.selectOption("force");
  await expect(page.locator(".graph-stats")).toContainText("entities and", { timeout: 30_000 });

  const canvas = page.locator(".graph-canvas");
  const record = page.locator(".inspector button", { hasText: "Explore neighbourhood" });
  // Where a record is drawn depends on the browser's layout run, so read it from the graph rather
  // than probing the canvas blind. The largest visible record is the easiest to hit.
  const where = async () => {
    const box = (await canvas.boundingBox())!;
    const at = await page.evaluate((notARecord) => {
      type Node = { visible(): boolean; hasClass(name: string): boolean; renderedPosition(): { x: number; y: number }; renderedWidth(): number };
      const cy = (window as unknown as { __cyNetwork?: { destroyed(): boolean; nodes(): { map<T>(f: (node: Node) => T): T[] } } }).__cyNetwork;
      // A redraw replaces the graph; the handle can still name the one it replaced for a moment.
      const nodes = cy && !cy.destroyed()
        ? cy.nodes().map((node) => ({
            // The same test the view uses to decide that a tap read a record.
            record: node.visible() && !notARecord.some((name) => node.hasClass(name)),
            width: node.renderedWidth(),
            ...node.renderedPosition(),
          }))
        : [];
      const records = nodes.filter((node) => node.record).sort((a, b) => b.width - a.width);
      return records[0] ?? null;
    }, NOT_A_RECORD);
    return at ? { x: box.x + at.x, y: box.y + at.y } : null;
  };
  // The handle is set once the layout has run, which can be after the stats line changes.
  await expect.poll(() => where(), { timeout: 20_000 }).not.toBeNull();
  const first = (await where())!;
  await page.mouse.click(first.x, first.y);
  await expect(record).toHaveCount(1);

  // The arrangement is untouched: the reader is still looking at the same picture.
  await expect(arrange).toHaveValue("force");
  await expect(page.locator(".chip.static", { hasText: "centred on" })).toHaveCount(0);

  // Centring on the record is a second, deliberate click, on the same spot.
  await page.mouse.dblclick(first.x, first.y);
  await expect(arrange).toHaveValue("focus", { timeout: 30_000 });
  await expect(page.locator(".chip.static", { hasText: "centred on" })).toHaveCount(1);
});

// A type bubble is sized by how many records it stands for, so one type is many times the width of
// its neighbours and a force layout drops the small ones inside it.
test("no two type bubbles or their names sit on top of each other", async ({ page }) => {
  await page.goto("/?data=./samples/demo#view=network");
  await expect(page.locator(".graph-stats")).toContainText("types drawn", { timeout: 30_000 });
  await expect.poll(async () => page.locator(".graph-canvas").getAttribute("data-apart"), { timeout: 20_000 }).toBe("true");

  // Opening a type redraws the picture, and it has to come out clean again.
  await page.locator(".graph-legend button", { hasText: "Service" }).first().click();
  await page.locator(".graph-legend button", { hasText: "Service" }).first().click();
  await expect.poll(async () => page.locator(".graph-canvas").getAttribute("data-apart"), { timeout: 20_000 }).toBe("true");
});
