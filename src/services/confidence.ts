import type { ConfidenceLevel, RankedHit, SearchMode } from '../types/regulation';

/**
 * Determines retrieval confidence from calibrated rank-fusion and raw lexical/semantic signals.
 * Calibrated empirically on 60 independent student queries (data/evaluation/test_queries.json)
 * using Xenova/multilingual-e5-small (q8 ONNX), where in-domain cosine scores typically fall
 * in [0.855, 0.93] and out-of-domain campus-life queries fall in [0.80, 0.85].
 *
 * Note: Represents retrieval confidence, NOT a guarantee of legal interpretation accuracy.
 */
export function evaluateConfidence(hits: RankedHit[], mode: SearchMode): ConfidenceLevel {
  if (hits.length === 0) return 'none';

  const top = hits[0];
  if (top.exactMatch) return 'high';

  if (mode === 'hybrid') {
    // Out-of-domain guard calibrated from empirical score distribution:
    // Both lexical signal and semantic similarity must clear domain floor.
    if (top.lexicalScore < 6.0 && top.semanticScore < 0.855) {
      return 'none';
    }
    if (top.lexicalScore >= 9.0 && top.semanticScore >= 0.855) {
      return 'high';
    }
    if (top.lexicalScore >= 6.0 || top.semanticScore >= 0.865) {
      return 'medium';
    }
    if (top.lexicalScore >= 3.0 && top.semanticScore >= 0.855) {
      return 'low';
    }
    return 'none';
  }

  // Lexical-only fallback mode
  if (top.lexicalScore >= 10.0) return 'high';
  if (top.lexicalScore >= 6.0) return 'medium';
  if (top.lexicalScore >= 4.0) return 'low';
  return 'none';
}
