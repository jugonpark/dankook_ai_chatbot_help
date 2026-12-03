import {
  calculateRequiredGradeForTarget,
  roundGpa,
} from '../gpaCalculator';
import type { CalculationResultData, ExtractedEntities } from '../../types/conversation';

/**
 * Executes verified deterministic GPA calculations from natural language queries
 * without delegating arithmetic to any generative model.
 */
export function runGpaCalculationTool(
  query: string,
  entities: ExtractedEntities
): CalculationResultData | null {
  const credits = entities.credits ?? [];
  const gpas = entities.gpa ?? [];

  if (credits.length < 2 || gpas.length < 2) {
    return null;
  }

  const isTargetQuery = /되려면|달성하려면|목표\s*평점|몇\s*점\s*받아야/.test(query);

  if (isTargetQuery) {
    // Example: "현재 90학점에 평점 3.5인데 남은 30학점으로 3.7 되려면 몇 점 받아야 해?"
    const [currentCredits, remainingCredits] = credits;
    const [currentGpa, targetGpa] = gpas;
    const res = calculateRequiredGradeForTarget(
      currentGpa,
      currentCredits,
      targetGpa,
      remainingCredits
    );
    return {
      title: '목표 평점 달성 필요 성적 계산 결과',
      headline: res.achievable
        ? `남은 ${remainingCredits}학점에서 평균 ${res.requiredGpa.toFixed(2)} 이상 필요`
        : `단순 추가 수강만으로는 달성 불가 (필요 평점 ${res.requiredGpa.toFixed(2)} > 4.50)`,
      details: [
        `현재 상태: ${currentCredits}학점 / 평점 ${currentGpa.toFixed(2)}`,
        `목표 설정: 추가 ${remainingCredits}학점 이수 후 누적 평점 ${targetGpa.toFixed(2)}`,
        res.message,
      ],
      formulaNote:
        '단순 가중평균 계산(4.5 만점 기준)이며, P/F 과목은 분모에서 제외됩니다. 재수강(제7조)이나 학점포기(제7조의3)는 좌측 [학점 관리] 시뮬레이터에서 함께 반영할 수 있습니다.',
    };
  }

  // Projection query:
  // Example: "지금 110학점에 평점 3.8인데 18학점을 4.0으로 받으면 전체 평점이 어떻게 돼?"
  const [currentCredits, nextCredits] = credits;
  const [currentGpa, nextGpa] = gpas;
  const totalCredits = currentCredits + nextCredits;
  const projected =
    totalCredits > 0
      ? roundGpa((currentGpa * currentCredits + nextGpa * nextCredits) / totalCredits)
      : 0;
  const delta = roundGpa(projected - currentGpa);

  return {
    title: '예상 누적 평점평균 계산 결과',
    headline: `예상 전체 평점평균: ${projected.toFixed(2)} / 4.50 (${delta >= 0 ? '+' : ''}${delta.toFixed(2)})`,
    details: [
      `기존 이수: ${currentCredits}학점 × 평점 ${currentGpa.toFixed(2)} = ${(currentCredits * currentGpa).toFixed(2)}점`,
      `추가 수강: ${nextCredits}학점 × 예상 평점 ${nextGpa.toFixed(2)} = ${(nextCredits * nextGpa).toFixed(2)}점`,
      `합산 결과: 총 ${totalCredits}학점 기준 예상 누적 평점 ${projected.toFixed(2)}`,
    ],
    formulaNote:
      '학칙 시행세칙 제12조 평점 산출식(∑과목별 성적×학점수 / 평점반영 총학점수) 기준이며 P/F 과목은 분모에서 제외됩니다.',
  };
}
