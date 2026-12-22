// The files under public/samples/graphrag3 were written by `graphrag index` 3.3.0, not by hand.
// samples/generate_graphrag3_sample.py is how to make them again.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { claimsForEntity, evidenceForCommunity, evidenceForEntity, evidenceForRelationship } from "../evidence";
import { describeTables } from "../schema";
import { buildLocalContext } from "../search/local";
import { fingerprintMatches } from "./embeddings";
import { loadFromFiles } from "./files";
import { buildDataset, type Tables } from "./graphrag";
import { readParquet, type Row } from "./parquet";

const DIR = "public/samples/graphrag3";
const bytes = (path: string): ArrayBuffer => new Uint8Array(readFileSync(path)).buffer;
const fileOf = (dir: string, name: string, as = name) => new File([bytes(`${dir}/${name}`)], as);
const sample = () => loadFromFiles(readdirSync(DIR).map((name) => fileOf(DIR, name)));
const rows = (name: string): Promise<Row[]> => readParquet(bytes(`${DIR}/${name}.parquet`));
const tables = async (): Promise<Tables> => ({
  entities: await rows("entities"),
  relationships: await rows("relationships"),
  communities: await rows("communities"),
  community_reports: await rows("community_reports"),
  text_units: await rows("text_units"),
  documents: await rows("documents"),
  covariates: await rows("covariates"),
});
const without = (list: Row[], ...columns: string[]): Row[] =>
  list.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !columns.includes(key))));

describe("a real GraphRAG 3.3.0 output folder", () => {
  it("has the v3 column and not the v2 one, so the fixture cannot drift back", async () => {
    const columns = Object.keys((await rows("text_units"))[0]);
    expect(columns).toContain("document_id");
    expect(columns).not.toContain("document_ids");
  });

  it("loads every table without a complaint", async () => {
    const { dataset, notes } = await sample();
    expect(notes).toEqual([]);
    expect(dataset.entities.size).toBe(20);
    expect(dataset.relationships).toHaveLength(31);
    expect(dataset.documents.size).toBe(4);
    expect(dataset.partitions[0].levels).toEqual([0, 1]);
    expect([...dataset.partitions[0].communities.values()].every((c) => c.report && c.report.findings.length > 0)).toBe(true);
  });

  it("links every text unit to its document through document_id", async () => {
    const { dataset } = await sample();
    expect(dataset.textUnits.size).toBeGreaterThan(0);
    for (const unit of dataset.textUnits.values()) {
      expect(unit.documentIds).toHaveLength(1);
      expect(dataset.documents.has(unit.documentIds[0])).toBe(true);
    }
  });

  it("names the document behind an entity, a relationship and a community", async () => {
    const { dataset } = await sample();
    const ferries = [...dataset.entities.values()].find((e) => e.title === "INES CALDER")!;
    expect(new Set(evidenceForEntity(dataset, ferries.id).flatMap((e) => e.documentTitles))).toEqual(new Set(["ferry-newsletter.txt"]));
    const edge = dataset.relationships.find((r) => r.sourceId === ferries.id)!;
    expect(evidenceForRelationship(dataset, edge.id)[0].documentTitles).toEqual(["ferry-newsletter.txt"]);
    const community = [...dataset.partitions[0].communities.values()][0];
    expect(evidenceForCommunity(dataset, community).every((e) => e.documentTitles[0]?.endsWith(".txt"))).toBe(true);
  });

  it("resolves claims, and hands local search sources titled by document", async () => {
    const { dataset, embeddings, fingerprints } = await sample();
    const ferries = [...dataset.entities.values()].find((e) => e.title === "GULL FERRIES")!;
    expect(claimsForEntity(dataset, ferries.id)).toMatchObject([{ type: "SAFETY VIOLATION", status: "TRUE", objectTitle: "HARBOUR FESTIVAL" }]);
    expect(embeddings?.vectors.has(ferries.id)).toBe(true);
    expect(fingerprintMatches(embeddings!, fingerprints!)).toBe(true);
    const { context } = buildLocalContext(dataset, dataset.partitions[0], [{ id: ferries.id, title: ferries.title, score: 1 }]);
    expect(context.sources.length).toBeGreaterThan(0);
    expect(context.sources.every((s) => s.title.endsWith(".txt"))).toBe(true);
  });

  it("shows document_id as a reference to documents in the table view", async () => {
    const { tables: loaded } = await sample();
    const units = describeTables(loaded).find((t) => t.name === "text_units")!;
    expect(units.columns.find((c) => c.name === "document_id")).toMatchObject({ kind: "ref", dangling: false, ref: { to: "documents", toColumn: "id" } });
  });
});

describe("folders that mix GraphRAG generations", () => {
  it("reads document_ids and document_id row by row, as an update on an unmigrated index leaves them", async () => {
    const input = await tables();
    const [first, second, ...rest] = input.text_units!;
    const documentId = second.document_id as string;
    // Appending v3 rows to a v2 table leaves both columns, each empty where the other version wrote the row.
    const { document_id: _, ...older } = second;
    input.text_units = [{ ...first, document_ids: null }, { ...older, document_ids: [documentId], document_id: null }, ...rest];
    const { dataset } = buildDataset(input, []);
    expect(dataset.textUnits.get(first.id as string)?.documentIds).toEqual([first.document_id]);
    expect(dataset.textUnits.get(second.id as string)?.documentIds).toEqual([documentId]);
  });

  it("prefers the current file over the create_final_ one whatever order they are dropped in", async () => {
    const legacy = readdirSync("public/samples/legacy").map((name) => fileOf("public/samples/legacy", name));
    const current = readdirSync(DIR).map((name) => fileOf(DIR, name));
    const { dataset, fingerprints } = await loadFromFiles([...legacy, ...current]);
    expect(dataset.entities.size).toBe(20);
    expect(dataset.source.files.filter((name) => name.startsWith("create_final_"))).toEqual([]);
    expect(Object.keys(fingerprints!).filter((name) => name.startsWith("create_final_"))).toEqual([]);
  });

  it("still takes a create_final_ table the current names do not cover", async () => {
    const files = readdirSync(DIR).filter((name) => name !== "documents.parquet").map((name) => fileOf(DIR, name));
    const { dataset } = await loadFromFiles([...files, fileOf(DIR, "documents.parquet", "create_final_documents.parquet")]);
    expect(dataset.documents.size).toBe(4);
  });
});

describe("a needed column that is not there", () => {
  it("is named, with both spellings the versions use", async () => {
    const input = await tables();
    input.text_units = without(input.text_units!, "document_id");
    const { missingColumns, notes } = buildDataset(input, []);
    expect(missingColumns).toMatchObject([{ table: "text_units", columns: ["document_id", "document_ids"] }]);
    expect(notes).toMatchObject([{ kind: "missing-column", count: input.text_units.length, samples: ["text_units: document_id / document_ids"] }]);
  });

  it("is reported for each table that has one", async () => {
    const input = await tables();
    input.entities = without(input.entities, "title");
    input.communities = without(input.communities!, "entity_ids", "relationship_ids");
    input.community_reports = without(input.community_reports!, "summary");
    input.documents = without(input.documents!, "title");
    input.covariates = without(input.covariates!, "subject_id");
    expect(buildDataset(input, []).missingColumns?.map((m) => `${m.table}.${m.columns[0]}`)).toEqual([
      "entities.title", "communities.entity_ids", "community_reports.summary", "documents.title", "covariates.subject_id",
    ]);
  });

  it("stops the load when relationships have no ends, and says which column", async () => {
    const input = await tables();
    input.relationships = without(input.relationships, "target");
    expect(() => buildDataset(input, [])).toThrow(/relationships\.parquet has no target column/);
  });

  it("is not claimed of the shipped samples of any version, nor of an empty table", async () => {
    for (const dir of ["demo", "legacy", "minimal"].map((name) => `public/samples/${name}`)) {
      const files = readdirSync(dir).filter((name) => name.endsWith(".parquet")).map((name) => fileOf(dir, name));
      expect((await loadFromFiles(files)).missingColumns, dir).toEqual([]);
    }
    expect(buildDataset({ entities: [], relationships: [], text_units: [] }, []).missingColumns).toEqual([]);
  });
});
