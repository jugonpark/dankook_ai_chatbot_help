/**
 * Phase 2: Precompute multilingual-e5-small (q8) embeddings for public/knowledge/life_items.json.
 * Uses the EXACT same model, dtype, pooling, normalization, and E5 passage prefix as articles.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pipeline } from '@huggingface/transformers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const KB_DIR = path.join(ROOT, 'public', 'knowledge');

const MODEL_ID = 'Xenova/multilingual-e5-small';
const DTYPE = 'q8';
const DIMENSIONS = 384;
const PASSAGE_PREFIX = 'passage: ';

async function main() {
  const items = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'life_items.json'), 'utf-8'));
  console.log(`Loading ${MODEL_ID} (${DTYPE}) for ${items.length} life knowledge items...`);
  const extractor = await pipeline('feature-extraction', MODEL_ID, { dtype: DTYPE });

  const vectors = new Float32Array(items.length * DIMENSIONS);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const passage = [
      it.title,
      it.summary,
      `키워드: ${(it.keywords || []).join(' ')}`,
      `관련어: ${(it.synonyms || []).join(' ')}`,
      `조건: ${(it.conditions || []).join(' ')}`,
    ].join('\n');
    const out = await extractor(`${PASSAGE_PREFIX}${passage}`, {
      pooling: 'mean',
      normalize: true,
    });
    vectors.set(out.data, i * DIMENSIONS);
  }

  const binBuf = Buffer.from(vectors.buffer, vectors.byteOffset, vectors.byteLength);
  fs.writeFileSync(path.join(KB_DIR, 'life_embeddings.bin'), binBuf);

  const meta = {
    model_id: MODEL_ID,
    dtype: DTYPE,
    dimensions: DIMENSIONS,
    pooling: 'mean',
    normalize: true,
    query_prefix: 'query: ',
    passage_prefix: PASSAGE_PREFIX,
    item_count: items.length,
    binary_bytes: binBuf.byteLength,
    binary_sha256: crypto.createHash('sha256').update(binBuf).digest('hex'),
    item_ids: items.map((it) => it.id),
  };

  fs.writeFileSync(
    path.join(KB_DIR, 'life_embedding_metadata.json'),
    JSON.stringify(meta, null, 2),
    'utf-8'
  );
  console.log(
    `Saved life_embeddings.bin (${(binBuf.byteLength / 1024).toFixed(1)} KB) for ${items.length} items.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
