"""Local NLI screen for generated prose. Scores are heuristic on code."""

import re
from functools import lru_cache

import numpy as np

from repomind.retrieval.local import ROOT

MODEL = (
    ROOT
    / ".local/hf/hub/models--cross-encoder--nli-deberta-v3-xsmall/snapshots/a150876415327c80daeff35ca6f68f5ed8cf5c24"
)


@lru_cache(maxsize=1)
def model():
    import onnxruntime as ort
    from tokenizers import Tokenizer

    tokenizer = Tokenizer.from_file(str(MODEL / "tokenizer.json"))
    tokenizer.enable_padding()
    tokenizer.enable_truncation(max_length=256)
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    session = ort.InferenceSession(
        str(MODEL / "onnx/model_quint8_avx2.onnx"), opts, providers=["CPUExecutionProvider"]
    )
    return tokenizer, session


def score(pairs):
    tokenizer, session = model()
    batch = tokenizer.encode_batch(pairs)
    feeds = {
        "input_ids": [t.ids for t in batch],
        "attention_mask": [t.attention_mask for t in batch],
        "token_type_ids": [t.type_ids for t in batch],
    }
    logits = session.run(
        None, {i.name: np.asarray(feeds[i.name], dtype=np.int64) for i in session.get_inputs()}
    )[0]
    weights = np.exp(logits - logits.max(axis=1, keepdims=True))
    return weights / weights.sum(axis=1, keepdims=True)


def assess(result):
    prose = re.sub(r"```.*?(?:```|$)", "", result["draft"], flags=re.S)
    claims = [
        line[:320] for line in re.split(r"(?<=[.?!])\s+|\n", prose) if len(line.split()) >= 4
    ][:4]
    snippets = [h["snippet"] for h in result["results"]][:3]
    if not claims or not snippets:
        return "No prose claims to screen. Review generated code manually."
    if not (MODEL / "tokenizer.json").exists():
        return "Semantic check unavailable. Review the draft manually."
    evidence = score([(snippet, c) for c in claims for snippet in snippets]).reshape(
        len(claims), len(snippets), 3
    )
    supported = evidence[:, :, 1].max(axis=1)
    if ((evidence[:, :, 0].max(axis=1) > 0.90) & (supported < 0.5)).any():
        result["draft"] = (
            "Draft withheld due to a possible contradiction. Inspect the cited source."
        )
    return f"Local language model found support for {int((supported > 0.65).sum())} of {len(claims)} sampled prose claims. This is a heuristic."
