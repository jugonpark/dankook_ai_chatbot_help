/**
 * Phase 5: Precompute L2-normalized multilingual-e5-small embeddings for all Article-aware chunks.
 *
 * Uses @huggingface/transformers (ONNX Runtime) with the EXACT same model, dtype, tokenizer,
 * pooling ('mean'), normalization (true), and E5 prefix ('passage: ') used in the browser Web Worker.
 *
 * Outputs:
 * - public/knowledge/embeddings.bin (Float32Array binary, num_chunks * 384 * 4 bytes)
 * - public/knowledge/embedding_metadata.json
 * - public/knowledge/manifest.json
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
const QUERY_PREFIX = 'query: ';
const PASSAGE_PREFIX = 'passage: ';

async function main() {
  const t0 = Date.now();
  const chunks = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'chunks.json'), 'utf-8'));
  const regulations = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'regulations.json'), 'utf-8'));
  const articles = JSON.parse(fs.readFileSync(path.join(KB_DIR, 'articles.json'), 'utf-8'));

  console.log(`Loading ${MODEL_ID} (dtype=${DTYPE}) for ${chunks.length} chunks...`);
  const extractor = await pipeline('feature-extraction', MODEL_ID, {
    dtype: DTYPE,
  });
  const modelLoadMs = Date.now() - t0;
  console.log(`Model loaded in ${modelLoadMs}ms. Embedding chunks...`);

  const tEmbedStart = Date.now();
  const vectors = new Float32Array(chunks.length * DIMENSIONS);

  // Batch size 16 balances throughput and memory
  const BATCH_SIZE = 16;
  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const inputs = batch.map((c) => `${PASSAGE_PREFIX}${c.text}`);
    const output = await extractor(inputs, { pooling: 'mean', normalize: true });
    const data = output.data;
    for (let j = 0; j < batch.length; j++) {
      const srcOffset = j * DIMENSIONS;
      const dstOffset = (i + j) * DIMENSIONS;
      vectors.set(data.subarray(srcOffset, srcOffset + DIMENSIONS), dstOffset);
    }
    if ((i + BATCH_SIZE) % 80 === 0 || i + BATCH_SIZE >= chunks.length) {
      console.log(`  Embedded ${Math.min(i + BATCH_SIZE, chunks.length)} / ${chunks.length}`);
    }
  }

  const embedMs = Date.now() - tEmbedStart;
  const binBuf = Buffer.from(vectors.buffer, vectors.byteOffset, vectors.byteLength);
  const binPath = path.join(KB_DIR, 'embeddings.bin');
  fs.writeFileSync(binPath, binBuf);

  const binSha256 = crypto.createHash('sha256').update(binBuf).digest('hex');
  const datasetHashInput = regulations.map((r) => `${r.id}:${r.sha256}`).sort().join('|');
  const datasetVersion = `2026.09.30-${crypto.createHash('sha256').update(datasetHashInput).digest('hex').slice(0, 8)}`;

  const embeddingMeta = {
    dataset_version: datasetVersion,
    model_id: MODEL_ID,
    dtype: DTYPE,
    dimensions: DIMENSIONS,
    pooling: 'mean',
    normalize: true,
    query_prefix: QUERY_PREFIX,
    passage_prefix: PASSAGE_PREFIX,
    chunk_count: chunks.length,
    binary_bytes: binBuf.byteLength,
    binary_sha256: binSha256,
    build_time_ms: embedMs,
    chunks: chunks.map((c) => ({
      chunk_id: c.chunk_id,
      article_id: c.article_id,
      regulation_id: c.regulation_id,
      audience: c.audience,
      chunk_type: c.chunk_type,
      paragraph_number: c.paragraph_number,
    })),
  };

  fs.writeFileSync(
    path.join(KB_DIR, 'embedding_metadata.json'),
    JSON.stringify(embeddingMeta, null, 2),
    'utf-8'
  );

  const manifest = {
    schema_version: '1.0.0',
    dataset_version: datasetVersion,
    generated_at: new Date().toISOString(),
    official_source_url: 'https://rule.dankook.ac.kr/',
    latest_revision_date: regulations.map((r) => r.revision_date).sort().at(-1),
    documents: regulations.map((r) => ({
      id: r.id,
      name: r.regulation_name,
      audience: r.audience,
      revision_date: r.revision_date,
      effective_date: r.effective_date,
      sha256: r.sha256,
      active_article_count: r.active_article_count,
    })),
    counts: {
      regulations: regulations.length,
      articles: articles.length,
      active_articles: articles.filter((a) => a.status === 'active').length,
      deleted_articles: articles.filter((a) => a.status === 'deleted').length,
      chunks: chunks.length,
    },
    embedding: {
      model_id: MODEL_ID,
      dtype: DTYPE,
      dimensions: DIMENSIONS,
      pooling: 'mean',
      normalize: true,
      query_prefix: QUERY_PREFIX,
      passage_prefix: PASSAGE_PREFIX,
      binary_file: 'embeddings.bin',
      binary_bytes: binBuf.byteLength,
      binary_sha256: binSha256,
    },
  };

  fs.writeFileSync(
    path.join(KB_DIR, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8'
  );

  console.log(
    `Done! Saved embeddings.bin (${(binBuf.byteLength / 1024).toFixed(1)} KB) in ${embedMs}ms. ` +
      `Dataset version: ${datasetVersion}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
