# Sample dataset

`public/samples/demo/` holds a synthetic dataset in the Microsoft GraphRAG (>= 1.0) output layout:
`entities.parquet`, `relationships.parquet`, `communities.parquet`, `community_reports.parquet`,
`text_units.parquet`, `documents.parquet`.

It describes an invented e-commerce platform (services, data stores, queues, teams, vendors,
incidents) organized in three community levels: domains, areas, topics. Twenty "legacy" entities
belong to no community, and a couple of dozen entities have no relationships at all, so the coverage and integrity panels
have something to show.

Regenerate it with `uv run samples/generate_sample.py` (or `python3` with pyarrow installed).
The generator is deterministic (seed 7); ids are UUID5 values derived from titles.

Nothing in this folder comes from a real system. Keep it that way: real exports belong in
`public/data/` (ignored by Git) and are opened with `?data=./data/<folder>`.

`public/samples/legacy/` is the same data written with GraphRAG 0.3 file names and columns
(`create_final_*`, entity `name`, no `entity_ids`, no parents): `uv run samples/generate_sample.py --legacy-names --out public/samples/legacy`.
For a stress set that stays out of Git: `uv run samples/generate_sample.py --scale 53 --edge-factor 5 --out local-data/stress`.

`public/samples/graphrag3/` is the one sample this project did not write itself: the tables are what
`graphrag index` 3.3.0 produced from four short invented documents, claims included, copied
unchanged. `uv run samples/generate_graphrag3_sample.py` installs that version in its own
environment and runs the pipeline against a stub on 127.0.0.1 that stands in for the model, so it
needs no key and costs nothing. `embeddings.parquet` beside them comes from `tools/embed_index` and
the same stub; its vectors are hashed words and rank nothing meaningfully. Row ids are random UUIDs,
so a new run changes the files but not their content. GraphRAG is MIT licensed and none of its code
or prompts is in the sample.
