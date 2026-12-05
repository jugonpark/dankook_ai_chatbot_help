import { describe, expect, it } from 'vitest';
import {
  buildAcademicAdminPlan,
  runAcademicHealthCheck,
  simulateAcademicStrategies,
} from '../src/services/personal/decisionEngine';
import { PersonalAgentController } from '../src/services/personal/personalAgent';
import {
  createEmptySnapshot,
  MemoryStorageBackend,
  PersonalAcademicRepository,
} from '../src/services/personal/personalDb';
import type { PersonalCourseRecord } from '../src/types/personal';

describe('DAN:IT Decision Engine (Health Check, Strategy Simulator, Admin Resolution Plan)', () => {
  it('1. Academic Health Check classifies all 7 dimensions accurately without fabricating criteria', () => {
    const emptyProfile = createEmptySnapshot().profile;
    const now = new Date(2026, 3, 10, 10, 0, 0);

    // Case A: Empty personal data -> holds judgment (확인 필요), never assumes 130 credits
    const emptyReport = runAcademicHealthCheck({
      courses: [],
      profile: emptyProfile,
      tasks: [],
      now,
    });
    expect(emptyReport.items).toHaveLength(7);
    expect(emptyReport.items.find((i) => i.id === 'grad_credits')?.status).toBe('확인 필요');
    expect(emptyReport.items.find((i) => i.id === 'graduation_requirements')?.status).toBe('확인 필요');

    // Case B: Student with low semester (< 1.75), retake candidates, overdue task, and user-set graduation target
    const courses: PersonalCourseRecord[] = [
      {
        id: 'c1',
        academicYear: 2025,
        semester: '1학기',
        courseName: '일반물리',
        credits: 3,
        grade: 'F',
        courseCategory: '교양필수',
        gradeStatus: 'confirmed',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'c2',
        academicYear: 2025,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'D',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    const report = runAcademicHealthCheck({
      courses,
      profile: { ...emptyProfile, graduationTargetCredits: 130 },
      tasks: [
        {
          id: 't1',
          title: '지난 과제',
          kind: 'assignment',
          dueDate: '2026-04-01',
          priority: 'high',
          completed: false,
          createdAt: 1,
        },
      ],
      now,
    });
    expect(report.items.find((i) => i.id === 'grad_credits')?.status).toBe('미충족');
    expect(report.items.find((i) => i.id === 'academic_warning')?.status).toBe('미충족');
    expect(report.items.find((i) => i.id === 'schedule_deadlines')?.status).toBe('미충족');
    expect(report.items.find((i) => i.id === 'retake_review')?.status).toBe('확인 필요');
    expect(report.items.find((i) => i.id === 'graduation_requirements')?.status).toBe('확인 필요');
  });

  it('2. AI Academic Strategy Simulator respects total semester load cap, DP retake <= 6cr, and raw QP', () => {
    const profile = {
      ...createEmptySnapshot().profile,
      graduationTargetCredits: 130,
      targetGpa: 3.8,
    };
    const courses: PersonalCourseRecord[] = [
      {
        id: 'c1',
        academicYear: 2025,
        semester: '1학기',
        courseName: '일반물리',
        credits: 3,
        grade: 'F',
        courseCategory: '교양필수',
        gradeStatus: 'confirmed',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'c2',
        academicYear: 2025,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'D',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        createdAt: 2,
        updatedAt: 2,
      },
      {
        id: 'c3',
        academicYear: 2025,
        semester: '2학기',
        courseName: '자료구조',
        credits: 3,
        grade: 'A+',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        createdAt: 3,
        updatedAt: 3,
      },
    ];

    const res = simulateAcademicStrategies({
      courses,
      profile,
      maxSemesterCredits: 18,
      assumedNewGrade: 'A',
    });

    // 4 standard strategies + 1 custom_target because profile.targetGpa = 3.8
    expect(res.strategies).toHaveLength(5);
    for (const s of res.strategies) {
      expect(s.totalLoadCredits).toBeLessThanOrEqual(18);
      expect(s.retakeCredits).toBeLessThanOrEqual(6);
    }

    const maxGpa = res.strategies.find((s) => s.id === 'max_gpa')!;
    const maxCredits = res.strategies.find((s) => s.id === 'max_credits')!;
    const minLoad = res.strategies.find((s) => s.id === 'min_load')!;

    // Joint optimal GPA picks F + D = 6cr retake + 0cr new (4.17 GPA) because adding 12cr of A(4.0) dilutes 4.17 -> 4.07!
    expect(maxGpa.retakeCredits).toBe(6);
    expect(maxGpa.newCourseCredits).toBe(0);
    expect(maxGpa.projectedGpa).toBe(4.17);
    expect(maxGpa.earnedCreditsGain).toBe(3);

    // max_credits picks F (3cr) + 15cr new = 18cr total -> +18 earned credits!
    expect(maxCredits.earnedCreditsGain).toBe(18);
    expect(maxCredits.projectedEarnedCredits).toBeGreaterThan(maxGpa.projectedEarnedCredits);

    // min_load caps total load at <= 12 credits
    expect(minLoad.totalLoadCredits).toBeLessThanOrEqual(12);
  });

  it('3. Academic Admin Resolution Plan & Conversational Decision Engine triggers work without mutating DB', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    await repo.addCourses([
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'D',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
    ]);
    const agent = new PersonalAgentController(repo);

    // 1) Conversational Health Check
    const hcAns = await agent.tryHandlePersonalTurn({
      conversationId: 'dec-1',
      query: '내 학사 건강진단 해줘',
      scope: 'undergraduate',
    });
    expect(hcAns?.agentMeta?.interactiveCard?.actionItems).toHaveLength(7);

    // 2) Conversational Strategy Comparison
    const stratAns = await agent.tryHandlePersonalTurn({
      conversationId: 'dec-1',
      query: '18학점 기준으로 AI 학업 전략 비교해줘',
      scope: 'undergraduate',
    });
    expect(stratAns?.coreAnswer).toContain('18학점');
    expect(stratAns?.agentMeta?.interactiveCard?.actionItems?.length).toBeGreaterThanOrEqual(4);

    // 3) Conversational Admin Resolution Plan (must NOT mutate DB!)
    const planAns = await agent.tryHandlePersonalTurn({
      conversationId: 'dec-1',
      query: '졸업유예랑 재수강 고민 해결 플랜 짜줘',
      scope: 'undergraduate',
    });
    expect(planAns?.agentMeta?.goalLabel).toContain('졸업유예');
    expect(planAns?.pendingPersonalMutation).toBeUndefined();
    expect((await repo.loadSnapshot()).tasks).toHaveLength(0);

    // Direct helper check for leave/return
    const snap = await repo.loadSnapshot();
    const leavePlan = buildAcademicAdminPlan({
      query: '휴학하고 복학할 때 해결 플랜 알려줘',
      courses: snap.courses,
      profile: snap.profile,
    });
    expect(leavePlan?.topic).toBe('leave_return');
    expect(leavePlan?.regulationIds).toContain('DKU-2-1-1-ARTICLE-22');
  });
});
