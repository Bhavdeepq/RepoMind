# Pilot 01 · provisional annotation rubric

The frozen split in [manifest.json](datasets/manifest.json) is repository-disjoint. Three development repositories and three held-out repositories cover Python, TypeScript and JavaScript. Each head and its first parent were recorded from GitHub. Licenses reflect GitHub repository metadata. Review upstream licenses before redistributing excerpts. No source is bundled.

[Questions](datasets/questions.jsonl) contains 40 preliminary development items across pallets/click and sindresorhus/ky, with 36 answerable tasks and four negative controls. No held-out questions were used. Files are addressed by revision key and path, with SHA-256 hashes over original bytes. Ranges use inclusive, one-based lines. A group identifies a required fact or step. Equivalent alternatives may share a group. Grades are 3 for direct proof, 2 for partial support, 1 for relevant context and 0 for irrelevant material. Initial spans mark direct proof. Add alternatives during blind adjudication.

Run `python evaluation/verify.py --fetch` to validate all 14 source hashes and 68 line ranges. This checks file provenance and span bounds. Human review is outstanding. Have a second reviewer answer without seeing retrieval results, check every multi-hop path and negative, sample other cases and record conflicting labels before freezing. A supported response should explain the requested behavior and cite its defining spans. For negative controls, decline to infer unavailable runtime or future information.

See the [evaluation protocol](../docs/blueprint/06-validation-and-delivery.md) for split policy, denominators and five retrieval treatments. No retrieval or answer metrics have been measured.
