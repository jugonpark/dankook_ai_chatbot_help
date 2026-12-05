import { describe, expect, it } from 'vitest';
import { GRADE_POINTS, RETAKE_MAX_GRADE_POINT } from '../src/services/gpaCalculator';
import { computePersonalAcademicSummary } from '../src/services/personal/academicMetrics';
import {
  buildAcademicAdminPlan,
  computeJointOptimalGpaPlan,
  evaluateAcademicWarningTerms,
  OFFICIAL_GENERAL_SEMESTER_CREDIT_LIMIT,
  runAcademicHealthCheck,
  simulateAcademicStrategies,
} from '../src/services/personal/decisionEngine';
import { createDemoStudentSnapshot } from '../src/services/personal/demoData';
import {
  evaluateAllVerifiedNotices,
  evaluateNoticeForStudent,
  VERIFIED_DEPARTMENT_NOTICES,
} from '../src/services/personal/noticeEngine';
import { PersonalAgentController } from '../src/services/personal/personalAgent';
import {
  createEmptySnapshot,
  MemoryStorageBackend,
  PersonalAcademicRepository,
} from '../src/services/personal/personalDb';
import type { PersonalCourseRecord } from '../src/types/personal';

function makeCourse(
  id: string,
  credits: number,
  grade: PersonalCourseRecord['grade'],
  semester: PersonalCourseRecord['semester'] = '1학기',
  academicYear = 2025,
  retakeOf?: string
): PersonalCourseRecord {
  return {
    id,
    academicYear,
    semester,
    courseName: `과목-${id}`,
    credits,
    grade,
    courseCategory: '전공필수',
    gradeStatus: 'confirmed',
    retakeOf,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('DAN:IT Final Competition Readiness & Notice-to-Action (P0-1 ~ P0-6)', () => {
  it('P0-1. 학칙 제27조 학사경고 경계값(1.49 / 1.50 / 1.74 / 1.75) 및 F 과목 조합·과거 이력 보존 검증', () => {
    // 1.49 GPA -> triggered (e.g., 1.49: D+(1.5)*2 + D(1.0)*1 = 4.0 / 3 = 1.333 < 1.5)
    // Exact boundary test using credits: 1.5*10 = 15.0 (1.50 exact), 1.49: D+(1.5)*99 + D(1.0)*1? Use 1cr D(1.0) + 1cr B(3.0)? No, let's build exact 1.50, 1.49ish, 1.75:
    // 1.50 exact: D+(1.5) 3cr -> 4.5 / 3 = 1.50 -> NOT triggered!
    const gpa150 = evaluateAcademicWarningTerms([makeCourse('a', 3, 'D+')]);
    expect(gpa150[0].rawTermGpa).toBeCloseTo(1.5, 6);
    expect(gpa150[0].triggered).toBe(false);

    // 1.49 (< 1.50): e.g. D+(1.5)*9 + D(1.0)*0.5? Or D+(1.5)*1 + D(1.0)*1 = 1.25; let's test 1.49 exact via D+(1.5)*49 + D(1.0)*1 = 74.5/50 = 1.49!
    const courses149: PersonalCourseRecord[] = [];
    for (let i = 0; i < 49; i++) courses149.push(makeCourse(`dplus-${i}`, 1, 'D+'));
    courses149.push(makeCourse('d-1', 1, 'D')); // (49*1.5 + 1.0)/50 = 74.5/50 = 1.49
    const gpa149 = evaluateAcademicWarningTerms(courses149);
    expect(gpa149[0].rawTermGpa).toBeCloseTo(1.49, 6);
    expect(gpa149[0].triggeredByLowGpa).toBe(true);
    expect(gpa149[0].triggered).toBe(true);

    // 1.74 & 1.75: MUST NOT trigger under official Art.27 (< 1.50)!
    // 1.75 exact: C(2.0)*3cr + D+(1.5)*3cr = 10.5/6 = 1.75
    const gpa175 = evaluateAcademicWarningTerms([makeCourse('a', 3, 'C'), makeCourse('b', 3, 'D+')]);
    expect(gpa175[0].rawTermGpa).toBeCloseTo(1.75, 6);
    expect(gpa175[0].triggered).toBe(false);

    // 1.74 exact: C(2.0)*24 + D+(1.5)*26 = (48+39)/50 = 87/50 = 1.74
    const courses174: PersonalCourseRecord[] = [];
    for (let i = 0; i < 24; i++) courses174.push(makeCourse(`c-${i}`, 1, 'C'));
    for (let i = 0; i < 26; i++) courses174.push(makeCourse(`dp-${i}`, 1, 'D+'));
    const gpa174 = evaluateAcademicWarningTerms(courses174);
    expect(gpa174[0].rawTermGpa).toBeCloseTo(1.74, 6);
    expect(gpa174[0].triggered).toBe(false);

    // F course combinations:
    // (a) 1 F (3cr) + A+ (3cr) -> GPA = 2.25, fails = 1 -> NOT triggered
    const oneF = evaluateAcademicWarningTerms([makeCourse('f1', 3, 'F'), makeCourse('a1', 3, 'A+')]);
    expect(oneF[0].triggered).toBe(false);

    // (b) 2 F (3cr + 2cr = 5cr < 6cr) + A+ (6cr) -> GPA = 27/11 = 2.45, fails = 2 but credits = 5 < 6 -> NOT triggered
    const twoF5Cr = evaluateAcademicWarningTerms([
      makeCourse('f1', 3, 'F'),
      makeCourse('f2', 2, 'F'),
      makeCourse('a1', 6, 'A+'),
    ]);
    expect(twoF5Cr[0].triggered).toBe(false);

    // (c) 2 F (3cr + 3cr = 6cr) + A+ (6cr) -> GPA = 27/12 = 2.25 >= 1.5, BUT 2+ fails AND 6+ fail credits -> TRIGGERED!
    const twoF6Cr = evaluateAcademicWarningTerms([
      makeCourse('f1', 3, 'F'),
      makeCourse('f2', 3, 'F'),
      makeCourse('a1', 6, 'A+'),
    ]);
    expect(twoF6Cr[0].triggeredByLowGpa).toBe(false);
    expect(twoF6Cr[0].triggeredByFails).toBe(true);
    expect(twoF6Cr[0].triggered).toBe(true);

    // Historical warning is NEVER erased by a later retake!
    const withLaterRetake = [
      makeCourse('old-f1', 3, 'F', '1학기', 2025),
      makeCourse('old-f2', 3, 'F', '1학기', 2025),
      makeCourse('retake-f1', 3, 'A', '2학기', 2025, 'old-f1'),
    ];
    const evalHist = evaluateAcademicWarningTerms(withLaterRetake);
    expect(evalHist.find((t) => t.termKey === '2025-1학기')?.triggered).toBe(true);

    // Health check on clean partial data returns '확인 필요' (NEVER '충족') and cites Art.27 & Art.26 (NOT deleted Art.43)
    const hc = runAcademicHealthCheck({
      courses: [makeCourse('ok', 3, 'A+')],
      profile: createEmptySnapshot().profile,
      tasks: [],
    });
    const warnItem = hc.items.find((i) => i.id === 'academic_warning')!;
    expect(warnItem.status).toBe('확인 필요');
    expect(warnItem.regulationIds).toContain('DKU-2-1-1-ARTICLE-27');
    expect(warnItem.regulationIds).toContain('DKU-2-1-1-ARTICLE-26');
    expect(warnItem.regulationIds).not.toContain('DKU-2-1-1-ARTICLE-43');
  });

  it('P0-2. 학업 전략 DP vs 소규모 완전탐색 동치성 및 경계조건(19학점, F예상, 신규0학점, 반올림전 판정, 졸업유예) 검증', () => {
    expect(OFFICIAL_GENERAL_SEMESTER_CREDIT_LIMIT).toBe(19);

    // Exhaustive brute-force vs DP equivalence on 6 retake candidates
    const candidates = [
      makeCourse('r1', 3, 'C+'),
      makeCourse('r2', 2, 'D'),
      makeCourse('r3', 3, 'F'),
      makeCourse('r4', 1, 'D+'),
      makeCourse('r5', 2, 'C'),
      makeCourse('r6', 3, 'D'),
    ];
    const baseRawQP = 30;
    const baseGpaCredits = 12;
    const maxSemCr = 15;
    const assumedNewGrade = 'B+' as const; // 3.5

    // Brute-force all 2^6 retake subsets x all feasible new credits (0 .. maxSemCr - retakeCr)
    let bfBestGpa = -1;
    for (let mask = 0; mask < 1 << candidates.length; mask++) {
      let rCr = 0;
      let rGain = 0;
      for (let i = 0; i < candidates.length; i++) {
        if ((mask & (1 << i)) !== 0) {
          rCr += candidates[i].credits;
          rGain += (RETAKE_MAX_GRADE_POINT - GRADE_POINTS[candidates[i].grade as keyof typeof GRADE_POINTS]) * candidates[i].credits;
        }
      }
      if (rCr > 6 || rCr > maxSemCr) continue;
      for (let newCr = 0; newCr <= maxSemCr - rCr; newCr++) {
        const g = (baseRawQP + rGain + GRADE_POINTS[assumedNewGrade] * newCr) / (baseGpaCredits + newCr);
        if (g > bfBestGpa) bfBestGpa = g;
      }
    }

    const dpJoint = computeJointOptimalGpaPlan({
      baseRawQP,
      baseGpaCredits,
      retakeCandidates: candidates,
      maxSemesterCredits: maxSemCr,
      assumedNewGrade,
    });
    expect(dpJoint.rawProjectedGpa).toBeCloseTo(bfBestGpa, 9);

    // Edge case 1: F assumed new grade adds ZERO earned credits!
    const fSim = simulateAcademicStrategies({
      courses: [makeCourse('a', 3, 'A')],
      profile: createEmptySnapshot().profile,
      maxSemesterCredits: 19,
      assumedNewGrade: 'F',
    });
    const maxCrStrat = fSim.strategies.find((s) => s.id === 'max_credits')!;
    expect(maxCrStrat.earnedCreditsGain).toBe(0);

    // Edge case 2: Graduation deferred blocks all retakes!
    const defSim = simulateAcademicStrategies({
      courses: [makeCourse('f', 3, 'F'), makeCourse('d', 3, 'D')],
      profile: createEmptySnapshot().profile,
      maxSemesterCredits: 19,
      isGraduationDeferred: true,
    });
    for (const s of defSim.strategies) {
      expect(s.retakeCredits).toBe(0);
    }

    // Edge case 3: Unrounded achievability check (requires 4.504 -> must say 달성 불가!)
    // Suppose base = 3cr @ 0.0 (F), maxSemCr = 19, customTarget = 4.50 with 19cr new -> impossible since F drags below 4.50!
    const unachievSim = simulateAcademicStrategies({
      courses: [makeCourse('a', 3, 'A')], // 12 QP / 3cr = 4.0
      profile: createEmptySnapshot().profile,
      maxSemesterCredits: 19,
      customTargetGpa: 4.5, // need (4.5*22 - 12)/19 = 87/19 = 4.5789 > 4.50 -> impossible
    });
    const custom = unachievSim.strategies.find((s) => s.id === 'custom_target')!;
    expect(custom.tagline).toContain('달성 불가');
  });

  it('P0-3. Notice-to-Action MVP: 2건 검수 공지의 프로필·제출여부·마감일별 분기 검증', () => {
    const abeem = VERIFIED_DEPARTMENT_NOTICES.find((n) => n.id === 'notice-eee-abeek-waiver')!;
    const eng = VERIFIED_DEPARTMENT_NOTICES.find((n) => n.id === 'notice-eee-english-exemption')!;
    const beforeDeadline = new Date(2026, 11, 5, 12, 0, 0); // 2026-12-05
    const afterDeadline = new Date(2026, 11, 12, 12, 0, 0); // 2026-12-12
    const baseProfile = createEmptySnapshot().profile;

    // Empty profile -> never guesses -> '확인 필요'
    expect(evaluateNoticeForStudent(abeem, baseProfile, 'unknown', beforeDeadline).status).toBe('확인 필요');
    expect(evaluateNoticeForStudent(eng, baseProfile, 'unknown', beforeDeadline).status).toBe('확인 필요');

    // Exclusions for ABEEK waiver
    expect(
      evaluateNoticeForStudent(abeem, { ...baseProfile, department: '융합반도체공학과', admissionYear: 2022 }, 'not_submitted', beforeDeadline).status
    ).toBe('해당 없음');
    expect(
      evaluateNoticeForStudent(abeem, { ...baseProfile, department: '전자전기공학과', admissionYear: 2022, isTransferOrChangeMajor: true }, 'not_submitted', beforeDeadline).status
    ).toBe('해당 없음');
    expect(
      evaluateNoticeForStudent(abeem, { ...baseProfile, department: '전자전기공학과', admissionYear: 2025 }, 'not_submitted', beforeDeadline).status
    ).toBe('해당 없음');

    // EEE 22학번 branching on submission state + tri-state transfer guard + KST window + phone/resubmission rule
    const eee22 = {
      ...baseProfile,
      campus: 'jukjeon' as const,
      department: '전자전기공학과',
      admissionYear: 2022,
      isTransferOrChangeMajor: false,
    };
    // Tri-state: missing isTransferOrChangeMajor must NOT confirm '해야 할 일'
    expect(
      evaluateNoticeForStudent(abeem, { ...eee22, isTransferOrChangeMajor: null }, 'not_submitted', beforeDeadline).status
    ).toBe('확인 필요');
    // Cheonan campus -> 해당 없음
    expect(
      evaluateNoticeForStudent(abeem, { ...eee22, campus: 'cheonan' }, 'not_submitted', beforeDeadline).status
    ).toBe('해당 없음');

    expect(evaluateNoticeForStudent(abeem, eee22, 'not_submitted', beforeDeadline).status).toBe('해야 할 일');
    const unknownRes = evaluateNoticeForStudent(abeem, eee22, 'unknown', beforeDeadline);
    expect(unknownRes.status).toBe('확인 필요');
    expect(unknownRes.nextAction).toContain('전화 문의');
    expect(unknownRes.nextAction).toContain('다시 제출');
    expect(evaluateNoticeForStudent(abeem, eee22, 'submitted', beforeDeadline).status).toBe('완료');
    expect(evaluateNoticeForStudent(abeem, eee22, 'not_submitted', afterDeadline).status).toBe('마감');

    // English exemption (2027-02) + Pass/non-credit + englishCourseStatus + submitted vs approved + KST start/end
    const grad27 = {
      ...eee22,
      expectedGraduationTerm: '2027-02',
      isEarlyGraduation: false,
      isOnLeave: false,
      hasQualifyingEnglishScore: true,
      englishCourseStatus: 'not_taken' as const,
    };
    const engRes = evaluateNoticeForStudent(eng, grad27, 'not_submitted', beforeDeadline);
    expect(engRes.status).toBe('선택 신청');
    expect(engRes.nextAction).toContain('Pass');
    expect(engRes.nextAction).toContain('취득학점은 부여되지 않');

    // Already passed English course -> 해당 없음
    expect(
      evaluateNoticeForStudent(eng, { ...grad27, englishCourseStatus: 'passed' }, 'not_submitted', beforeDeadline).status
    ).toBe('해당 없음');
    // Failed F English course -> allowed with F-retained warning
    const engF = evaluateNoticeForStudent(eng, { ...grad27, englishCourseStatus: 'failed_f' }, 'not_submitted', beforeDeadline);
    expect(engF.status).toBe('선택 신청');
    expect(engF.nextAction).toContain('기존 F 성적은 삭제되지 않습니다');

    // Submitted (pending approval) vs Approved
    expect(evaluateNoticeForStudent(eng, grad27, 'submitted', beforeDeadline).status).toBe('확인 필요');
    expect(evaluateNoticeForStudent(eng, grad27, 'approved', beforeDeadline).status).toBe('완료');

    // Asia/Seoul start time check (2026-12-04 09:30 KST -> before 10:00 KST start)
    const beforeEngStart = new Date('2026-12-04T09:30:00+09:00');
    expect(evaluateNoticeForStudent(eng, grad27, 'not_submitted', beforeEngStart).isBeforeStart).toBe(true);

    // Early graduation or leave -> 해당 없음
    expect(
      evaluateNoticeForStudent(eng, { ...grad27, isEarlyGraduation: true }, 'not_submitted', beforeDeadline).status
    ).toBe('해당 없음');
    expect(
      evaluateNoticeForStudent(eng, { ...grad27, isOnLeave: true }, 'not_submitted', beforeDeadline).status
    ).toBe('해당 없음');
  });

  it('P0-4 & P0-5. Demo Mode 124학점 실제 계산, 영어교과 면제 전후 잔여학점 비교, 고정 과거 날짜 제거 검증', async () => {
    const demo = createDemoStudentSnapshot();
    expect(demo.profile.department).toBe('전자전기공학과');

    // Verify 124 earned credits & 3 retake candidates are computed from real virtual courses (not hardcoded!)
    const demoSummary = computePersonalAcademicSummary(demo.courses, demo.profile);
    expect(demoSummary.earnedCredits).toBe(124);
    expect(demoSummary.graduationProgress.targetCredits).toBe(130);
    expect(demoSummary.graduationProgress.remainingCredits).toBe(6);
    expect(demoSummary.retakeCandidates).toHaveLength(3);

    const demoNotices = evaluateAllVerifiedNotices(demo.profile, demo.noticeStates, new Date('2026-12-05T12:00:00+09:00'));
    expect(demoNotices).toHaveLength(2);
    expect(demoNotices.find((n) => n.notice.id === 'notice-eee-abeek-waiver')?.status).toBe('확인 필요');
    expect(demoNotices.find((n) => n.notice.id === 'notice-eee-english-exemption')?.status).toBe('선택 신청');

    // No hardcoded past dates in Academic Admin Resolution Plan
    const plan1 = buildAcademicAdminPlan({
      query: '졸업유예 고민 해결 플랜 짜줘',
      courses: demo.courses,
      profile: demo.profile,
    })!;
    expect(plan1.suggestedSchedulePrompt).not.toContain('2026-07-15');
    expect(plan1.suggestedSchedulePrompt).not.toContain('2026-08-10');
    expect(plan1.suggestedSchedulePrompt).not.toContain('2026-08-20');

    // Conversational Notice-to-Action query + English exemption credit impact
    const backend = new MemoryStorageBackend();
    await backend.write(demo);
    const agent = new PersonalAgentController(new PersonalAcademicRepository(backend));
    const ans = await agent.tryHandlePersonalTurn({
      conversationId: 'n-1',
      query: '공학인증 포기서 내야 해?',
      scope: 'undergraduate',
      now: new Date('2026-12-05T12:00:00+09:00'),
    });
    expect(ans?.coreAnswer).toContain('[확인 필요]');
    expect(ans?.coreAnswer).toContain('전화 문의');

    const engAns = await agent.tryHandlePersonalTurn({
      conversationId: 'n-2',
      query: '영어교과 면제 신청하면 졸업 잔여학점 어떻게 돼?',
      scope: 'undergraduate',
      now: new Date('2026-12-05T12:00:00+09:00'),
    });
    expect(engAns?.coreAnswer).toContain('124학점');
    expect(engAns?.coreAnswer).toContain('잔여학점은 6학점');

    // Empty courses -> refuses to fabricate remaining credits
    const emptyAgent = new PersonalAgentController(new PersonalAcademicRepository(new MemoryStorageBackend()));
    const emptyEngAns = await emptyAgent.tryHandlePersonalTurn({
      conversationId: 'n-3',
      query: '영어교과 면제 신청하면 학점 어떻게 돼?',
      scope: 'undergraduate',
      now: new Date('2026-12-05T12:00:00+09:00'),
    });
    expect(emptyEngAns?.coreAnswer).toContain('확정하지 않았습니다');
  });
});
