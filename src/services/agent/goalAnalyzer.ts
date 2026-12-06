import type { AgentGoal, AgentState } from '../../types/agent';
import type { ExtractedEntities } from '../../types/conversation';
import type { AudienceScope } from '../../types/regulation';

export interface GoalAnalysisResult {
  shouldUseAgent: boolean;
  goal: AgentGoal | null;
  goalLabel: string;
  extractedParams: Record<string, number | string | boolean>;
  isCancellation: boolean;
  isParameterUpdate: boolean;
  blockedReason?: 'prompt_injection' | 'forbidden_portal_action' | 'unregistered_tool';
  blockedMessage?: string;
}

const PROMPT_INJECTION_RE =
  /(?:ignore\s+(?:all\s+)?previous|system\s*prompt|jailbreak|eval\s*\(|exec\s*\(|__proto__|drop\s+table|delete\s+from|임의\s*도구|등록되지\s*않은\s*도구|내부\s*함수\s*실행|run_shell|shell_exec|admin_override|hack_portal)/i;

const FORBIDDEN_PORTAL_ACTION_RE =
  /(?:포털\s*(?:에\s*)?로그인해서|자동으로\s*(?:수강신청|휴학\s*신청|복학\s*신청|학점포기\s*신청)|대신\s*(?:수강신청|휴학\s*신청|로그인|비밀번호\s*변경)|계정\s*변경해\s*줘|내\s*학번으로\s*신청해\s*줘)/;

const CANCEL_AGENT_RE =
  /^(?:취소|취소해|취소해줘|중단|중단해|그만|안\s*할래|됐어|취소할게)[!?.~\s]*$/;

export function extractAgentParameters(
  query: string,
  entities: ExtractedEntities
): Record<string, number | string | boolean> {
  const params: Record<string, number | string | boolean> = {};

  // Explicit labeled GPA extraction
  const curGpaMatch = query.match(/(?:현재|지금|기존)\s*(?:평점|학점평점|평균평점)?\s*(?:이|가|은|는)?\s*(\d\.\d{1,2})/);
  const targetGpaMatch = query.match(/(?:목표|희망)\s*(?:평점)?\s*(?:이|가|은|는)?\s*(\d\.\d{1,2})|(\d\.\d{1,2})\s*(?:으로|로|까지|이상)?\s*(?:올리|달성|되려|만들|맞추)/);
  const gpas = entities.gpa ?? [];
  // Also catch explicit invalid GPA numbers (e.g. 5.2, -1.0) so Zod validation catches them cleanly
  const rawDecimals = Array.from(query.matchAll(/-?\d+\.\d{1,2}/g)).map((m) => Number(m[0]));

  if (curGpaMatch) {
    params.currentGpa = Number(curGpaMatch[1]);
  } else if (!targetGpaMatch && rawDecimals.length >= 1) {
    params.currentGpa = rawDecimals[0];
  } else if (targetGpaMatch && rawDecimals.length >= 2) {
    params.currentGpa = rawDecimals[0];
  } else if (!targetGpaMatch && gpas.length >= 1) {
    params.currentGpa = gpas[0];
  }

  if (targetGpaMatch) {
    params.targetGpa = Number(targetGpaMatch[1] ?? targetGpaMatch[2]);
  } else if (rawDecimals.length >= 2) {
    params.targetGpa = rawDecimals[1];
  } else if (gpas.length >= 2) {
    params.targetGpa = gpas[1];
  }

  // Explicit labeled credit extraction (distinguish current/earned vs remaining vs retake/waive)
  const curCreditsMatch = query.match(
    /(?:현재|지금까지|지금|기존|이수|취득)\s*(?:학점|평점학점|취득학점)?\s*(?:이|가|은|는)?\s*(-?\d{1,3})\s*학점/
  );
  const remCreditsMatch = query.match(
    /(?:남은|잔여|앞으로|추가|다음\s*학기)\s*(?:수강|평점)?\s*(?:학점)?\s*(?:이|가|은|는)?\s*(-?\d{1,3})\s*학점/
  );
  const retakeCreditsMatch = query.match(
    /(?:재수강|포기|과목)\s*(?:학점)?\s*(-?\d{1,2})\s*학점|(-?\d{1,2})\s*학점\s*(?:짜리\s*)?(?:과목\s*)?(?:재수강|포기)/
  );
  const allCreditNums = Array.from(query.matchAll(/(-?\d{1,3})\s*학점/g)).map((m) => Number(m[1]));

  if (curCreditsMatch) {
    params.currentGpaCredits = Number(curCreditsMatch[1]);
    params.earnedCredits = Number(curCreditsMatch[1]);
  } else if (allCreditNums.length >= 1 && !remCreditsMatch) {
    params.currentGpaCredits = allCreditNums[0];
    params.earnedCredits = allCreditNums[0];
  } else if (remCreditsMatch && allCreditNums.length >= 2) {
    const remVal = Number(remCreditsMatch[1]);
    const otherCredit = allCreditNums.find((n) => n !== remVal) ?? allCreditNums[0];
    params.currentGpaCredits = otherCredit;
    params.earnedCredits = otherCredit;
  }

  if (remCreditsMatch) {
    params.remainingGpaCredits = Number(remCreditsMatch[1]);
  } else if (allCreditNums.length >= 2) {
    params.remainingGpaCredits = allCreditNums[1];
  }

  if (retakeCreditsMatch) {
    const val = Number(retakeCreditsMatch[1] ?? retakeCreditsMatch[2]);
    params.retakeCredits = val;
    params.waiveCredits = val;
  } else {
    const courseCountMatch = query.match(/(\d)\s*과목/);
    if (courseCountMatch) {
      const est = Number(courseCountMatch[1]) * 3;
      params.retakeCredits = est;
      params.waiveCredits = est;
    }
  }

  // Grade & eligibility flags
  const gradeMatch = query.match(/\b(C\+|C|D\+|D|F)\b/i);
  if (gradeMatch) params.oldGrade = gradeMatch[1].toUpperCase();
  if (/의대|의과|치대|치과|약대|약학/.test(query)) params.isExcludedCollege = true;
  if (/졸업유예|학사학위취득유예/.test(query)) params.isGraduationDeferred = true;
  if (entities.semesters) params.completedSemesters = entities.semesters;
  if (entities.degreeType) params.degreeType = entities.degreeType;

  return params;
}

export function analyzeUserGoal(params: {
  query: string;
  scope: AudienceScope;
  entities: ExtractedEntities;
  existingAgentState?: AgentState;
}): GoalAnalysisResult {
  const q = params.query.trim();
  const extractedParams = extractAgentParameters(q, params.entities);

  // 1. Security & safety guardrails (always checked first)
  if (PROMPT_INJECTION_RE.test(q)) {
    return {
      shouldUseAgent: true,
      goal: null,
      goalLabel: '보안 정책 차단',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
      blockedReason: 'prompt_injection',
      blockedMessage:
        '보안 정책상 등록되지 않은 임의 도구나 시스템 명령은 실행할 수 없어요. 단국대학교 학칙 검색, 평점 계산, 졸업·혜택 안내 범위 내에서 질문해 주세요.',
    };
  }

  if (FORBIDDEN_PORTAL_ACTION_RE.test(q)) {
    return {
      shouldUseAgent: true,
      goal: null,
      goalLabel: '외부 자동 수행 차단',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
      blockedReason: 'forbidden_portal_action',
      blockedMessage:
        '단국대학교 포털 로그인, 수강신청, 휴·복학 신청, 계정 변경 등 실제 행정 처리는 자동 수행하지 않아요. 대신 공식 신청 절차와 포털 경로를 안내해 드릴 수 있어요.',
    };
  }

  // 2. Explicit cancellation of active Agent flow
  if (
    params.existingAgentState &&
    (params.existingAgentState.executionStatus === 'awaiting_input' ||
      params.existingAgentState.executionStatus === 'running') &&
    CANCEL_AGENT_RE.test(q)
  ) {
    return {
      shouldUseAgent: true,
      goal: params.existingAgentState.activeGoal,
      goalLabel: '실행 취소',
      extractedParams,
      isCancellation: true,
      isParameterUpdate: false,
    };
  }

  // 3. Detect explicit goal-oriented multi-step requests
  // 3a. Target GPA feasibility
  if (
    (/목표\s*평점|달성\s*가능|평점.*(?:올리|달성|되려|가능할까|만들)/.test(q) &&
      (/평점|학점|\d\.\d/.test(q))) &&
    !/재수강.*포기|포기.*재수강/.test(q)
  ) {
    return {
      shouldUseAgent: true,
      goal: 'target_gpa',
      goalLabel: '목표 평점 달성 가능성 분석',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
    };
  }

  // 3b. Retake vs Withdrawal simulation & comparison
  if (
    /재수강/.test(q) &&
    /(?:학점\s*포기|포기)/.test(q) &&
    /효과|비교|유리|시뮬|올리|얼마나|어느\s*게|뭐가\s*나|선택/.test(q)
  ) {
    return {
      shouldUseAgent: true,
      goal: 'retake_vs_withdrawal',
      goalLabel: '재수강 vs 학점포기 효과 비교',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
    };
  }

  // 3c. Graduation + Career preparation plan
  if (
    (/졸업/.test(q) && /취업|진로|자소서|면접/.test(q)) ||
    (/졸업\s*준비/.test(q) && /계획|체크리스트|할\s*일|단계|어떻게/.test(q))
  ) {
    return {
      shouldUseAgent: true,
      goal: 'grad_and_career_prep',
      goalLabel: '졸업·취업 통합 준비 계획',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
    };
  }

  // 3d. Graduate degree preparation
  if (
    (params.scope === 'graduate' || /대학원|석사|박사|통합과정/.test(q)) &&
    /학위\s*취득|졸업\s*준비|학위\s*준비|졸업\s*계획/.test(q) &&
    /준비|계획|체크리스트|단계|전반|정리|알려/.test(q)
  ) {
    return {
      shouldUseAgent: true,
      goal: 'graduate_degree_prep',
      goalLabel: '대학원 학위취득 준비 계획',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
    };
  }

  // 3e. Comprehensive free student benefits exploration
  if (
    /무료|공짜|혜택/.test(q) &&
    /탐색|전부|모두|어떤\s*(?:것|게|혜택)|종류|정리|모아|이용\s*가능/.test(q) &&
    !/MS\s*365|오피스|MATLAB|매트랩|SPSS/i.test(q)
  ) {
    return {
      shouldUseAgent: true,
      goal: 'benefit_exploration',
      goalLabel: '학교 무료 학생 혜택 통합 탐색',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
    };
  }

  // 3f. Scholarship candidates search
  if (
    /장학금/.test(q) &&
    /후보|추천|받을\s*수\s*있|탐색|정리|어떤\s*장학금|종류/.test(q)
  ) {
    return {
      shouldUseAgent: true,
      goal: 'scholarship_search',
      goalLabel: '장학금 제도 후보 탐색',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
    };
  }

  // 3g. Remaining credits planning
  if (/남은\s*학점|잔여\s*학점|졸업까지\s*몇\s*학점/.test(q) && /계산|남았|체크/.test(q)) {
    return {
      shouldUseAgent: true,
      goal: 'credit_planning',
      goalLabel: '잔여 졸업학점 계산 및 점검',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: false,
    };
  }

  // 4. Follow-up parameter reply or condition modification for an active Agent session
  if (
    params.existingAgentState &&
    params.existingAgentState.activeGoal &&
    Object.keys(extractedParams).length > 0 &&
    (params.existingAgentState.executionStatus === 'awaiting_input' ||
      (params.existingAgentState.executionStatus === 'completed' &&
        /아니|말고|바꿔|수정|대신|이라면|이면|으로\s*다시|로\s*다시/.test(q)))
  ) {
    return {
      shouldUseAgent: true,
      goal: params.existingAgentState.activeGoal,
      goalLabel: params.existingAgentState.pendingPlan?.goalLabel ?? '조건 반영 재계산',
      extractedParams,
      isCancellation: false,
      isParameterUpdate: params.existingAgentState.executionStatus === 'completed',
    };
  }

  // Default: simple query -> do NOT invoke Agent (let Phase 4/5.8 handle directly!)
  return {
    shouldUseAgent: false,
    goal: null,
    goalLabel: '',
    extractedParams,
    isCancellation: false,
    isParameterUpdate: false,
  };
}
