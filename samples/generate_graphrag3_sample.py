#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["graphrag==3.3.0", "httpx", "pyyaml"]
# ///
"""Writes public/samples/graphrag3 by running the real Microsoft GraphRAG indexing pipeline.

The tables are what `graphrag index` wrote, copied without changes. Only the model is fake: a
server on 127.0.0.1 answers the OpenAI-compatible calls with fixed text, so there is no API key, no
cost and no request that leaves the machine except the tokenizer file tiktoken fetches once.

The corpus is invented for this file. Each sentence carries the entities, the relationship and the
claim a model would have extracted from it, and the stub returns those for every sentence it finds
in a prompt. Reports are assembled from the entity titles in the prompt.

Run:  uv run samples/generate_graphrag3_sample.py

GraphRAG gives rows random UUIDs, so a second run writes the same content under different ids.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.metadata import version
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
DIM = 64
TABLES = ("entities", "relationships", "communities", "community_reports", "text_units", "documents", "covariates")

ENTITIES = {
    "LARKHAVEN PORT AUTHORITY": ("ORGANIZATION", "The public body that runs the harbour of Larkhaven"),
    "LARKHAVEN": ("GEO", "A small harbour town on the invented coast of Ostrava Bay"),
    "MIRA HOLT": ("PERSON", "Director of the Larkhaven Port Authority"),
    "NORTH PIER": ("GEO", "The oldest pier in Larkhaven, closed after the winter storm"),
    "WINTER STORM": ("EVENT", "A storm that damaged the harbour in January"),
    "PIER RESTORATION": ("EVENT", "The project that rebuilds the North Pier"),
    "BRACKEN CONSTRUCTION": ("ORGANIZATION", "The contractor hired to rebuild the North Pier"),
    "TOMAS REED": ("PERSON", "Site manager at Bracken Construction"),
    "GULL FERRIES": ("ORGANIZATION", "A ferry company sailing between Larkhaven and Sable Island"),
    "SABLE ISLAND": ("GEO", "An island reached by ferry from Larkhaven"),
    "INES CALDER": ("PERSON", "Founder of Gull Ferries"),
    "HARBOUR FESTIVAL": ("EVENT", "A summer festival held on the Larkhaven waterfront"),
    "TIDEWATER INSTITUTE": ("ORGANIZATION", "A marine research institute on Sable Island"),
    "OWEN PRYCE": ("PERSON", "Marine biologist leading the seagrass survey"),
    "SEAGRASS SURVEY": ("EVENT", "A yearly count of seagrass beds around Sable Island"),
    "COLD BAY": ("GEO", "A shallow bay on the east side of Sable Island"),
    "OSTRAVA BAY FISHERS": ("ORGANIZATION", "A cooperative of forty fishing boats"),
    "LENA MARSH": ("PERSON", "Chair of the Ostrava Bay Fishers cooperative"),
    "NET BAN": ("EVENT", "A seasonal ban on bottom nets in Cold Bay"),
    "FISH MARKET": ("GEO", "The covered market beside the harbour"),
}

# (sentence, source, target, strength, claim or None). A claim is (type, status, start, end).
DOCUMENTS: dict[str, list[tuple]] = {
    "port-notes.txt": [
        ("The Larkhaven Port Authority runs the harbour of Larkhaven.", "LARKHAVEN PORT AUTHORITY", "LARKHAVEN", 9, None),
        ("Mira Holt has been director of the Larkhaven Port Authority for six years.", "MIRA HOLT", "LARKHAVEN PORT AUTHORITY", 9, None),
        ("The winter storm tore forty metres of decking from the North Pier.", "WINTER STORM", "NORTH PIER", 8,
         ("STORM DAMAGE", "TRUE", "2026-01-14", "2026-01-15")),
        ("The Larkhaven Port Authority closed the North Pier the next morning.", "LARKHAVEN PORT AUTHORITY", "NORTH PIER", 7, None),
        ("Bracken Construction won the contract for the pier restoration.", "BRACKEN CONSTRUCTION", "PIER RESTORATION", 9, None),
        ("Tomas Reed manages the site for Bracken Construction.", "TOMAS REED", "BRACKEN CONSTRUCTION", 8, None),
        ("The pier restoration will reopen the North Pier before autumn.", "PIER RESTORATION", "NORTH PIER", 8, None),
        ("Mira Holt said Bracken Construction was three weeks behind schedule.", "MIRA HOLT", "BRACKEN CONSTRUCTION", 5,
         ("PROJECT DELAY", "SUSPECTED", "2026-04-02", "2026-04-02")),
        ("Tomas Reed walks the North Pier with an inspector every Monday.", "TOMAS REED", "NORTH PIER", 4, None),
    ],
    "ferry-newsletter.txt": [
        ("Gull Ferries sails twice a day from Larkhaven.", "GULL FERRIES", "LARKHAVEN", 7, None),
        ("The crossing of Gull Ferries ends at Sable Island.", "GULL FERRIES", "SABLE ISLAND", 8, None),
        ("Ines Calder founded Gull Ferries with one second-hand boat.", "INES CALDER", "GULL FERRIES", 9, None),
        ("Gull Ferries moved its berth while the North Pier was closed.", "GULL FERRIES", "NORTH PIER", 5, None),
        ("The harbour festival fills the waterfront of Larkhaven each July.", "HARBOUR FESTIVAL", "LARKHAVEN", 7, None),
        ("Gull Ferries adds a night sailing for the harbour festival.", "GULL FERRIES", "HARBOUR FESTIVAL", 6, None),
        ("Ines Calder opens the harbour festival with a speech.", "INES CALDER", "HARBOUR FESTIVAL", 5, None),
        ("Gull Ferries was fined for overloading a boat during the harbour festival.", "GULL FERRIES", "HARBOUR FESTIVAL", 4,
         ("SAFETY VIOLATION", "TRUE", "2025-07-19", "2025-07-19")),
    ],
    "survey-report.txt": [
        ("The Tidewater Institute keeps a field station on Sable Island.", "TIDEWATER INSTITUTE", "SABLE ISLAND", 8, None),
        ("Owen Pryce works at the Tidewater Institute as a marine biologist.", "OWEN PRYCE", "TIDEWATER INSTITUTE", 9, None),
        ("Owen Pryce leads the seagrass survey.", "OWEN PRYCE", "SEAGRASS SURVEY", 9, None),
        ("The Tidewater Institute pays for the seagrass survey.", "TIDEWATER INSTITUTE", "SEAGRASS SURVEY", 8, None),
        ("The seagrass survey found that beds in Cold Bay had shrunk by a fifth.", "SEAGRASS SURVEY", "COLD BAY", 8, None),
        ("Cold Bay lies on the east side of Sable Island.", "COLD BAY", "SABLE ISLAND", 7, None),
        ("Owen Pryce dives in Cold Bay from May to September.", "OWEN PRYCE", "COLD BAY", 5, None),
    ],
    "fishers-minutes.txt": [
        ("Lena Marsh chairs the Ostrava Bay Fishers.", "LENA MARSH", "OSTRAVA BAY FISHERS", 9, None),
        ("The Ostrava Bay Fishers sell their catch at the fish market.", "OSTRAVA BAY FISHERS", "FISH MARKET", 8, None),
        ("The fish market stands beside the harbour in Larkhaven.", "FISH MARKET", "LARKHAVEN", 6, None),
        ("The net ban closes Cold Bay to bottom nets from March to June.", "NET BAN", "COLD BAY", 8, None),
        ("The Ostrava Bay Fishers voted to accept the net ban.", "OSTRAVA BAY FISHERS", "NET BAN", 7, None),
        ("Lena Marsh asked for the net ban to end in May.", "LENA MARSH", "NET BAN", 6, None),
        ("A member of the Ostrava Bay Fishers was reported for setting nets in Cold Bay in April.", "OSTRAVA BAY FISHERS", "COLD BAY", 5,
         ("ILLEGAL FISHING", "SUSPECTED", "2026-04-11", "2026-04-11")),
        ("Lena Marsh rents two stalls in the fish market.", "LENA MARSH", "FISH MARKET", 5, None),
    ],
}
SENTENCES = [row for rows in DOCUMENTS.values() for row in rows]
DONE = "<|COMPLETE|>"


def squash(text: str) -> str:
    return re.sub(r"\s+", " ", text)


def found_in(text: str) -> list[tuple]:
    text = squash(text)
    return [row for row in SENTENCES if row[0] in text]


def extract_graph(text: str) -> str:
    rows = found_in(text)
    names = list(dict.fromkeys(name for row in rows for name in row[1:3]))
    records = [f'("entity"<|>{name}<|>{ENTITIES[name][0]}<|>{ENTITIES[name][1]})' for name in names]
    records += [f'("relationship"<|>{s}<|>{t}<|>{sentence}<|>{strength})' for sentence, s, t, strength, _ in rows]
    return "\n##\n".join(records) + f"\n{DONE}"


def extract_claims(text: str) -> str:
    records = [
        f"({s}<|>{t}<|>{claim[0]}<|>{claim[1]}<|>{claim[2]}<|>{claim[3]}<|>{sentence}<|>{sentence})"
        for sentence, s, t, _, claim in found_in(text) if claim
    ]
    return "\n##\n".join(records) + f"\n{DONE}"


def report(text: str) -> str:
    names = [name for name in ENTITIES if name in text][:6]
    rows = [row for row in found_in(text)][:5]
    lead = names[0].title() if names else "Unnamed group"
    return json.dumps({
        "title": f"{lead} and {names[1].title()}" if len(names) > 1 else lead,
        "summary": f"This community is about {', '.join(n.title() for n in names)}.",
        "rating": float(3 + len(rows)),
        "rating_explanation": "A fixed rating from the stub model, not a judgement.",
        "findings": [{"summary": f"{s.title()} and {t.title()}", "explanation": sentence} for sentence, s, t, _, _ in rows],
    })


def complete(messages: list[dict]) -> str:
    def text_of(message: dict) -> str:
        content = message.get("content") or ""
        return content if isinstance(content, str) else "".join(part.get("text", "") for part in content)

    if any(m.get("role") == "assistant" for m in messages):
        return DONE  # a gleaning turn: nothing was missed
    prompt = "\n".join(text_of(m) for m in messages)
    if "connectivity test" in prompt:
        return "Hello World"
    if "Claim description:" in prompt:
        return extract_claims(prompt.rsplit("-Real Data-", 1)[-1])
    if "Entity_types:" in prompt:
        return extract_graph(prompt.rsplit("-Real Data-", 1)[-1])
    if "Description List:" in prompt:
        return " ".join(json.loads(prompt.rsplit("Description List:", 1)[1].split("#######")[0]))
    if "# Report Structure" in prompt:
        return report(prompt.rsplit("# Real Data", 1)[-1])
    raise ValueError(f"The stub has no answer for this prompt: {prompt[:200]!r}")


def embed(text: str) -> list[float]:
    """A bag of hashed words. Texts that share words point the same way, which is all a test needs."""
    vector = [0.0] * DIM
    for word in re.findall(r"[a-z]+", text.lower()):
        digest = hashlib.sha256(word.encode()).digest()
        vector[digest[0] % DIM] += 1.0 if digest[1] % 2 else -1.0
    length = sum(v * v for v in vector) ** 0.5 or 1.0
    return [v / length for v in vector]


class Stub(BaseHTTPRequestHandler):
    calls = {"chat": 0, "embeddings": 0}

    def log_message(self, *_args) -> None:
        pass

    def do_POST(self) -> None:
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        usage = {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}
        if self.path.endswith("/embeddings"):
            Stub.calls["embeddings"] += 1
            texts = body["input"] if isinstance(body["input"], list) else [body["input"]]
            out = {"object": "list", "model": body["model"], "usage": usage,
                   "data": [{"object": "embedding", "index": i, "embedding": embed(t)} for i, t in enumerate(texts)]}
        else:
            Stub.calls["chat"] += 1
            try:
                answer = complete(body["messages"])
            except ValueError as error:  # a 400 is not retried, so an unknown prompt stops the run at once
                return self.reply(400, {"error": {"message": str(error), "type": "invalid_request_error"}})
            out = {"id": "stub", "object": "chat.completion", "created": 0, "model": body["model"], "usage": usage,
                   "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": answer}}]}
        self.reply(200, out)

    def reply(self, status: int, out: dict) -> None:
        payload = json.dumps(out).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=ROOT / "public" / "samples" / "graphrag3")
    parser.add_argument("--project", type=Path, help="keep the GraphRAG project here instead of a temporary folder")
    args = parser.parse_args()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Stub)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base_url = f"http://127.0.0.1:{server.server_port}/v1"
    project = args.project or Path(tempfile.mkdtemp(prefix="graphrag3-sample-"))
    env = {**os.environ, "TZ": "UTC", "GRAPHRAG_API_KEY": "stub", "EMBED_API_KEY": "stub", "EMBED_BASE_URL": base_url,
           "EMBED_MODEL": "stub-embedding", "LITELLM_LOCAL_MODEL_COST_MAP": "True"}
    graphrag = [sys.executable, "-m", "graphrag"]

    # `init` writes the config of the installed version; only what the stub and a tiny corpus need is changed.
    project.mkdir(parents=True, exist_ok=True)
    subprocess.run([*graphrag, "init", "--root", str(project), "--force", "--model", "gpt-4o-mini",
                    "--embedding", "text-embedding-3-small"], check=True, env=env)
    settings_path = project / "settings.yaml"
    settings = yaml.safe_load(settings_path.read_text())
    settings["completion_models"]["default_completion_model"]["api_base"] = base_url
    settings["embedding_models"]["default_embedding_model"]["api_base"] = base_url
    # Per index, because 3.0.1 does not know the shorter vector_store.vector_size.
    settings["vector_store"]["index_schema"] = {
        name: {"index_name": name, "vector_size": DIM} for name in ("text_unit_text", "entity_description", "community_full_content")
    }
    settings["chunking"].update(size=60, overlap=20)
    settings["cluster_graph"]["max_cluster_size"] = 5
    settings["extract_claims"]["enabled"] = True
    settings_path.write_text(yaml.safe_dump(settings, sort_keys=False))
    (project / "input").mkdir(exist_ok=True)
    for name, rows in DOCUMENTS.items():
        (project / "input" / name).write_text(" ".join(row[0] for row in rows) + "\n")

    subprocess.run([*graphrag, "index", "--root", str(project)], check=True, env=env)
    output = project / "output"
    missing = [name for name in TABLES if not (output / f"{name}.parquet").is_file()]
    if missing:
        raise SystemExit(f"GraphRAG wrote no {', '.join(missing)}; see {project / 'logs'}")

    args.out.mkdir(parents=True, exist_ok=True)
    for name in TABLES:
        shutil.copyfile(output / f"{name}.parquet", args.out / f"{name}.parquet")
    # The vectors GraphRAG made are in LanceDB, which a browser cannot read; the repository's own tool writes the sidecar.
    subprocess.run([sys.executable, str(ROOT / "tools" / "embed_index" / "embed_index.py"), "--index", str(args.out)], check=True, env=env)
    server.shutdown()
    print(f"graphrag {version('graphrag')}: {Stub.calls['chat']} chat and {Stub.calls['embeddings']} embedding calls to the stub -> {args.out}")
    if args.project is None:
        shutil.rmtree(project)


if __name__ == "__main__":
    main()
