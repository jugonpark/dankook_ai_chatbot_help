export interface DecomposedQuery {
  originalQuery: string;
  isDecomposed: boolean;
  subQueries: string[];
  reason?: string;
}

const SCOPE_CUE_RE = /(일반대학원|특수대학원|대학원|석사(?:과정)?|박사(?:과정)?|학부(?:생)?)/;
const COMPARISON_CUE_RE = /차이|비교|뭐가\s*달라|어떻게\s*달라|vs\b/i;

// Substantive Korean question / topic cues so we never split trivial descriptive clauses
const QUESTION_OR_TOPIC_CUE_RE =
  /몇|얼마|어떻게|어디|언제|무엇|뭐|가능|되나요|되나|돼요|돼|받나요|받으면|받을|있나요|있어|없나요|제한|기준|기간|학점|방법|비용|수수료|자격|신청|조건|평점|제적|휴학|복학|졸업|재수강|포기|결석|출석|장학|발급|설치|알려|인가요|인지/;

function cleanClause(text: string): string {
  return text
    .replace(/^[,\s·•]+|[,\s·•]+$/g, '')
    .replace(/^(그리고|또한|또|그러면|그럼)\s+/, '')
    .trim();
}

function inheritScopeCue(left: string, right: string): [string, string] {
  const leftScope = left.match(SCOPE_CUE_RE)?.[1];
  const rightHasScope = SCOPE_CUE_RE.test(right);
  if (leftScope && !rightHasScope) {
    return [left, `${leftScope} ${right}`];
  }
  return [left, right];
}

function isSubstantiveClause(clause: string): boolean {
  const stripped = clause.replace(/[?!.,\s]/g, '');
  return stripped.length >= 6 && QUESTION_OR_TOPIC_CUE_RE.test(clause);
}

/**
 * General syntactic multi-question decomposer for Korean queries.
 * Splits compound questions (e.g., "A는 몇 학점이고 B는 몇 학점인가요?", "A랑 B 같이 알려줘", "A? B?")
 * into up to 2 focused sub-queries so retrieval fetches grounded evidence for BOTH questions.
 */
export function decomposeMultiQuestion(query: string): DecomposedQuery {
  const trimmed = query.trim();
  if (trimmed.length < 14 || COMPARISON_CUE_RE.test(trimmed)) {
    return { originalQuery: trimmed, isDecomposed: false, subQueries: [trimmed] };
  }

  // 1. Multiple explicit question marks: "A? B?"
  const qMarkParts = trimmed
    .split(/\?\s+/)
    .map((p) => cleanClause(p))
    .filter(Boolean);
  if (qMarkParts.length >= 2) {
    const left = `${qMarkParts[0]}?`;
    const right = qMarkParts[1].endsWith('?') ? qMarkParts[1] : `${qMarkParts[1]}?`;
    if (isSubstantiveClause(left) && isSubstantiveClause(right)) {
      const [l, r] = inheritScopeCue(left, right);
      return {
        originalQuery: trimmed,
        isDecomposed: true,
        subQueries: [l, r],
        reason: 'multiple_question_marks',
      };
    }
  }

  // 2. Explicit conjunction ("그리고", "또한")
  const explicitConj = trimmed.match(/^(.{6,}?)\s+(?:그리고|또한)\s+(.{6,})$/);
  if (explicitConj) {
    const left = cleanClause(explicitConj[1]);
    const right = cleanClause(explicitConj[2]);
    if (isSubstantiveClause(left) && isSubstantiveClause(right)) {
      const [l, r] = inheritScopeCue(left, right);
      return {
        originalQuery: trimmed,
        isDecomposed: true,
        subQueries: [l, r],
        reason: 'explicit_conjunction',
      };
    }
  }

  // 3. Coordinated noun requests with "같이 / 둘 다 / 모두 / 각각" OR "이랑/랑/하고 ... 알려줘":
  // e.g. "무료 MS 365 설치 방법이랑 인터넷 증명발급 비용 같이 알려줘", "학부생 졸업요건이랑 수료 신청 기한 알려줘"
  const togetherMatch = trimmed.match(
    /^(.{4,}?)(?:이랑|랑|하고)\s+(.{4,}?)\s+(?:(?:같이|둘\s*다|모두|각각)\s*)?(알려줘|알려주세요|알려\s*줘|궁금해|궁금합니다|뭐야|어떻게\s*돼|어떻게\s*되나요|알고\s*싶어)?$/
  );
  if (togetherMatch && (togetherMatch[3] || /같이|둘\s*다|모두|각각/.test(trimmed))) {
    const tail = cleanClause(togetherMatch[3] ?? '');
    const left = cleanClause(tail ? `${togetherMatch[1]} ${tail}` : togetherMatch[1]);
    const right = cleanClause(tail ? `${togetherMatch[2]} ${tail}` : togetherMatch[2]);
    if (isSubstantiveClause(left) && isSubstantiveClause(right)) {
      const [l, r] = inheritScopeCue(left, right);
      return {
        originalQuery: trimmed,
        isDecomposed: true,
        subQueries: [l, r],
        reason: 'coordinated_items_together',
      };
    }
  }

  // 4. Predicate-coordinating clause boundary:
  // e.g. "... 몇 학점이고 ... 몇 학점까지 되나요?", "... 얼마고 ... 가능한가요?", "... 받고 ... 해야 하나요?"
  const clauseMatch = trimmed.match(
    /^(.{8,}?(?:이고|고|며|면서|는데|인데))\s+(.{8,})$/
  );
  if (clauseMatch) {
    const leftRaw = cleanClause(clauseMatch[1]);
    const rightRaw = cleanClause(clauseMatch[2]);
    // Strip trailing connective suffix from left so lexical/semantic search matches cleanly
    const left = leftRaw.replace(/(?:이고|고|며|면서|는데|인데)$/, '').trim();
    const right = rightRaw;

    // Require BOTH sides to contain clear question/topic cues and not be a single-clause conditional ("4.0 넘으면...")
    const leftHasStrongCue = /몇|얼마|어떻게|어디|뭐|무엇|제한|기준|기간|학점|평점|자격|방법|비용|받고|받으면|이면|인가/.test(
      leftRaw
    );
    if (leftHasStrongCue && isSubstantiveClause(left) && isSubstantiveClause(right)) {
      const [l, r] = inheritScopeCue(left, right);
      return {
        originalQuery: trimmed,
        isDecomposed: true,
        subQueries: [l, r],
        reason: 'predicate_coordination',
      };
    }
  }

  return { originalQuery: trimmed, isDecomposed: false, subQueries: [trimmed] };
}
