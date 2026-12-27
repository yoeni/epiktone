import test from "node:test";
import assert from "node:assert/strict";
import { SIGNATURE_HASH } from "../src/catalog/toneSignatures.js";
import { signatureHash } from "../scripts/tone/signatures.mjs";

test("tone signatures match the engine, the presets and the analyser", () => {
  assert.equal(SIGNATURE_HASH, signatureHash(), "run node scripts/tone/signatures.mjs (needs CMake and a C++ compiler)");
});
