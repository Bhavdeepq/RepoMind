"""Full-generation dense search with an exact cosine scan, scoped by RLS."""

from functools import lru_cache
from pathlib import Path
from threading import Lock

import numpy as np
from sqlalchemy import text

REV = "1110a243fdf4706b3f48f1d95db1a4f5529b4d41"
MODEL = "minilm-64-v1:" + REV
_PARENTS = Path(__file__).resolve().parents
ROOT = (
    _PARENTS[min(5, len(_PARENTS) - 1)]
    / ".local"
    / "hf"
    / "hub"
    / "models--sentence-transformers--all-MiniLM-L6-v2"
    / "snapshots"
    / REV
)
WEIGHTS = ROOT / "onnx" / "model_quint8_avx2.onnx"
guard = Lock()


@lru_cache(maxsize=1)
def encoder():
    import onnxruntime as ort
    from tokenizers import Tokenizer

    tokenizer = Tokenizer.from_file(str(ROOT / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=64)
    tokenizer.enable_padding()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 3
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(WEIGHTS), options, providers=["CPUExecutionProvider"])
    return tokenizer, session


def encode(texts):
    tokenizer, session = encoder()
    tokens = tokenizer.encode_batch(texts)
    mask = np.asarray([t.attention_mask for t in tokens], dtype=np.int64)
    inputs = {
        "input_ids": np.asarray([t.ids for t in tokens], dtype=np.int64),
        "attention_mask": mask,
        "token_type_ids": np.zeros_like(mask),
    }
    hidden = session.run(None, {i.name: inputs[i.name] for i in session.get_inputs()})[0]
    pooled = (hidden * mask[:, :, None].astype(np.float32)).sum(axis=1)
    return pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-8)


def passages(db, job):
    rows = db.execute(
        text("""SELECT path,source,analysis FROM public_sources
        WHERE run_id=:id ORDER BY path"""),
        {"id": job},
    )
    for row in rows:
        raw = row.source.encode()
        symbols = {s["start"]: s["name"] for s in row.analysis["symbols"]}
        for span in row.analysis["chunks"]:
            part = raw[span["startByte"] : span["endByte"]].decode()
            yield f"{row.path} {symbols.get(span['start'], '')} {part[:1024]}"


def build_vectors(db, job):
    if not WEIGHTS.exists():
        raise FileNotFoundError("Download the encoder first")
    with guard:
        docs = list(passages(db, job))
        if not docs or len(docs) > 50000:
            raise ValueError("Vector budget exceeded")
        chunks = [encode(docs[i : i + 32]) for i in range(0, len(docs), 32)]
        matrix = np.concatenate(chunks).astype("<f2")
        if not np.isfinite(matrix).all():
            raise ValueError("Invalid vector")
        db.execute(
            text("""INSERT INTO source_vectors VALUES (:id,:model,:n,:data)
            ON CONFLICT DO NOTHING"""),
            {"id": job, "model": MODEL, "n": len(docs), "data": matrix.tobytes()},
        )
        return len(docs)


def nearest(db, job, query):
    row = db.execute(
        text("SELECT item_count,matrix FROM source_vectors WHERE run_id=:id AND model=:model"),
        {"id": job, "model": MODEL},
    ).first()
    if not row or not WEIGHTS.exists():
        return None
    matrix = np.frombuffer(row.matrix, dtype="<f2").reshape(row.item_count, 384).astype(np.float32)
    scores = matrix @ encode([query])[0]
    return {int(i): float(scores[i]) for i in np.argsort(-scores, kind="stable")[:40]}


def fuse(lexical, dense):
    scores = {}
    for items in (lexical, dense):
        for rank, key in enumerate(items, 1):
            scores[key] = scores.get(key, 0) + 1 / (60 + rank)
    return sorted(scores, key=lambda key: (-scores[key], key))
