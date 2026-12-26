"""Check pinned, local CPU inference without importing any repository code."""

import gc

import torch
from transformers import AutoModel, AutoModelForSequenceClassification, AutoTokenizer

EMBED = ("Qwen/Qwen3-Embedding-0.6B", "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3")
RERANK = ("BAAI/bge-reranker-base", "2cfc18c9415c912f9d8155881c133215df768a70")


@torch.inference_mode()
def check():
    torch.set_num_threads(2)
    name, revision = EMBED
    tokenizer = AutoTokenizer.from_pretrained(
        name, revision=revision, padding_side="left"
    )
    model = AutoModel.from_pretrained(
        name, revision=revision, use_safetensors=True, trust_remote_code=False
    ).eval()
    batch = tokenizer(
        [
            "Instruct: Retrieve source code\nQuery: add numbers",
            "def add(a,b): return a+b",
        ],
        return_tensors="pt",
        padding=True,
    )
    # Check norms in float32 even when the checkpoint uses bfloat16 weights.
    vectors = torch.nn.functional.normalize(
        model(**batch).last_hidden_state[:, -1].float(), dim=1
    )
    assert vectors.shape == (2, 1024) and torch.isfinite(vectors).all()
    assert torch.allclose(vectors.norm(dim=1), torch.ones(2), atol=1e-3)
    print("Embedding shape and norms OK", flush=True)
    del model, tokenizer
    gc.collect()
    name, revision = RERANK
    tokenizer = AutoTokenizer.from_pretrained(name, revision=revision)
    model = AutoModelForSequenceClassification.from_pretrained(
        name, revision=revision, use_safetensors=True, trust_remote_code=False
    ).eval()
    inputs = tokenizer(
        ["add numbers"] * 2,
        ["add(a, b)", "open(path)"],
        padding=True,
        return_tensors="pt",
    )
    scores = model(**inputs).logits
    assert scores.shape == (2, 1) and torch.isfinite(scores).all()
    print("Reranker scores finite, shape OK")


if __name__ == "__main__":
    check()
