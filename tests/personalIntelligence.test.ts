import { describe, expect, it } from 'vitest';
import { computePersonalAcademicSummary } from '../src/services/personal/academicMetrics';
import { parseBulkGradeText } from '../src/services/personal/bulkGradeImporter';
import { parseNaturalLanguageScheduleCommand } from '../src/services/personal/nlScheduleParser';
import { PersonalAgentController } from '../src/services/personal/personalAgent';
import {
  findPotentialRetakeCandidates,
  MemoryStorageBackend,
  PersonalAcademicRepository,
} from '../src/services/personal/personalDb';
import {
  buildGroundedExamStudyPlan,
  computeDeterministicRetakeStrategy,
} from '../src/services/personal/retakeStrategy';

describe('DAN:IT Personal Intelligence & Daily Campus Assistant', () => {
  it('1. Audit fix: never auto-links retakeOf by courseName alone; requires explicit confirmation', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    const { added: first } = await repo.addCourses([
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'C+',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
    ]);

    // Adding same courseName in a later semester WITHOUT explicit retakeOf must NOT auto-link
    const { added: second } = await repo.addCourses([
      {
        academicYear: 2026,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'A',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
    ]);
    expect(second[0].retakeOf).toBeUndefined();

    // Candidate helper detects the earlier semester course for UI opt-in
    const candidates = findPotentialRetakeCandidates('전자회로', 2026, '1학기', first);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].id).toBe(first[0].id);

    // Explicit retakeOf DOES supersede the earlier course in GPA summary
    const repo2 = new PersonalAcademicRepository(new MemoryStorageBackend());
    const { added: orig } = await repo2.addCourses([
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'C+',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
    ]);
    await repo2.addCourses([
      {
        academicYear: 2026,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'A',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        retakeOf: orig[0].id,
      },
    ]);
    const snap2 = await repo2.loadSnapshot();
    const summary2 = computePersonalAcademicSummary(snap2.courses, snap2.profile);
    expect(summary2.supersededCourseIds).toContain(orig[0].id);
    expect(summary2.cumulativeGpa).toBe(4.0);
  });

  it('2. Duplicate confirmation guard prevents double-execution on concurrent or repeated confirms', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    const agent = new PersonalAgentController(repo);

    const preview = await agent.tryHandlePersonalTurn({
      conversationId: 'dup-sess',
      query: '2026년 1학기 자료구조 3학점 A+ 등록해줘',
      scope: 'undergraduate',
    });
    expect(preview?.pendingPersonalMutation).toBeDefined();

    // Simulate rapid double-click (concurrent Promise.all)
    const [r1, r2] = await Promise.all([
      agent.confirmPendingMutation('dup-sess', 'undergraduate'),
      agent.confirmPendingMutation('dup-sess', 'undergraduate'),
    ]);
    expect(r1).not.toBeNull();
    expect(r2).toBeNull();
    expect((await repo.loadSnapshot()).courses).toHaveLength(1);
  });

  it('3. P0 Bulk Grade Import parses semester blocks, TSV, CSV, flags issues, and keeps linkAsRetake opt-in', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    const { snapshot } = await repo.addCourses([
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'C+',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
    ]);

    // Semester-grouped multi-line text
    const blockText = `
2025년 1학기
전자회로 3학점 C+ 전공필수
2026년 1학기
전자회로 3학점 A 전공필수
알고리즘 3학점 B+ 전공선택
사회봉사 2학점 P 교양선택
    `;
    const res1 = parseBulkGradeText(blockText, snapshot.courses);
    expect(res1.formatDetected).toBe('multiline_text');
    expect(res1.rows).toHaveLength(4);
    expect(res1.rows[0].isDuplicate).toBe(true);
    expect(res1.rows[0].selected).toBe(false);
    // 2026-1 전자회로 surfaces retake candidate but linkAsRetake MUST default to false
    expect(res1.rows[1].potentialRetakeOfId).toBe(snapshot.courses[0].id);
    expect(res1.rows[1].linkAsRetake).toBe(false);
    expect(res1.rows[2].courseName).toBe('알고리즘');
    expect(res1.rows[3].grade).toBe('P');

    // CSV format with header & missing grade row
    const csvText = `연도,학기,과목명,학점,성적,이수구분
2026,1학기,운영체제,3,A+,전공필수
2026,1학기,미입력과목,3,,전공선택`;
    const res2 = parseBulkGradeText(csvText, snapshot.courses);
    expect(res2.formatDetected).toBe('csv');
    expect(res2.rows).toHaveLength(2);
    expect(res2.rows[0].issues).toHaveLength(0);
    expect(res2.rows[0].selected).toBe(true);
    expect(res2.rows[1].issues).toContain('성적 등급 누락/오류');
    expect(res2.rows[1].selected).toBe(false);

    // TSV format
    const tsvText = `2026\t2학기\t컴퓨터네트워크\t3\tA\t전공선택`;
    const res3 = parseBulkGradeText(tsvText, snapshot.courses);
    expect(res3.formatDetected).toBe('tsv');
    expect(res3.rows[0].courseName).toBe('컴퓨터네트워크');
    expect(res3.rows[0].credits).toBe(3);
    expect(res3.rows[0].grade).toBe('A');
  });

  it('4. P0 Conversational Timetable & Task Management enforces explicit time, relative date confirmation, and preview-before-write', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    const agent = new PersonalAgentController(repo);
    // Fixed local Monday 2026-04-06 08:30
    const mondayMorning = new Date(2026, 3, 6, 8, 30, 0);

    // Period-only ("1교시") must NOT invent arbitrary clock times
    const periodRes = await agent.tryHandlePersonalTurn({
      conversationId: 'sched-1',
      query: '월요일 1교시 전자회로 시간표 등록해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(periodRes?.pendingPersonalMutation).toBeUndefined();
    expect(periodRes?.coreAnswer).toContain('HH:MM');

    // Explicit time -> preview first -> nothing saved yet
    const ttPrev = await agent.tryHandlePersonalTurn({
      conversationId: 'sched-1',
      query: '월요일 09:00~10:30 전자회로 공학관 301호 시간표 등록해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(ttPrev?.pendingPersonalMutation?.scheduleMutation?.domain).toBe('timetable');
    expect((await repo.loadSnapshot()).timetable).toHaveLength(0);

    await agent.confirmPendingMutation('sched-1', 'undergraduate');
    expect((await repo.loadSnapshot()).timetable).toHaveLength(1);

    // Read today's & next class
    const todayAns = await agent.tryHandlePersonalTurn({
      conversationId: 'sched-1',
      query: '오늘 시간표 알려줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(todayAns?.coreAnswer).toContain('전자회로');
    expect(todayAns?.coreAnswer).toContain('09:00~10:30');

    const nextAns = await agent.tryHandlePersonalTurn({
      conversationId: 'sched-1',
      query: '다음 수업 뭐야?',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(nextAns?.coreAnswer).toContain('전자회로');
    expect(nextAns?.coreAnswer).toContain('공학관 301호');

    // Task with relative date ("내일" -> 2026-04-07) requires confirmation with date warning
    const taskPrev = await agent.tryHandlePersonalTurn({
      conversationId: 'sched-1',
      query: '내일까지 운영체제 과제 등록해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(taskPrev?.pendingPersonalMutation?.scheduleMutation?.taskItem?.dueDate).toBe('2026-04-07');
    expect(taskPrev?.pendingPersonalMutation?.warnings[0]).toContain('2026-04-07');
    await agent.confirmPendingMutation('sched-1', 'undergraduate');
    expect((await repo.loadSnapshot()).tasks).toHaveLength(1);

    // Complete task via NL + confirm
    const compPrev = await agent.tryHandlePersonalTurn({
      conversationId: 'sched-1',
      query: '운영체제 과제 완료 처리해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(compPrev?.pendingPersonalMutation?.action).toBe('complete');
    await agent.confirmPendingMutation('sched-1', 'undergraduate');
    expect((await repo.loadSnapshot()).tasks[0].completed).toBe(true);

    // Sanity check parser directly
    const parsedDel = parseNaturalLanguageScheduleCommand('전자회로 시간표 삭제해줘', mondayMorning);
    expect(parsedDel.domain).toBe('timetable');
    expect(parsedDel.action).toBe('delete');
  });

  it('5. P1 Deterministic Retake Strategy Optimizer picks <= 6 credit optimal subset & compares credit waiver', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    await repo.addCourses([
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '일반물리',
        credits: 3,
        grade: 'F',
        courseCategory: '교양필수',
        gradeStatus: 'confirmed',
      },
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'D',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '회로이론',
        credits: 3,
        grade: 'C+',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
      {
        academicYear: 2025,
        semester: '2학기',
        courseName: '자료구조',
        credits: 3,
        grade: 'A+',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
    ]);
    const snap = await repo.loadSnapshot();
    const report = computeDeterministicRetakeStrategy(snap.courses, snap.profile);

    expect(report.hasEnoughData).toBe(true);
    expect(report.bestSemesterCombination).not.toBeNull();
    // Should pick F (0.0) + D (1.0) = 6 credits for max ΔGPA under <= 6 credit limit
    const pickedNames = report.bestSemesterCombination!.selectedCourses.map((c) => c.courseName);
    expect(report.bestSemesterCombination!.totalCredits).toBeLessThanOrEqual(6);
    expect(pickedNames).toContain('일반물리');
    expect(pickedNames).toContain('전자회로');
    expect(report.bestSemesterCombination!.deltaGpa).toBeGreaterThan(1.5);
    expect(report.bestSemesterCombination!.waiverComparison.waiverEarnedCreditsDelta).toBe(-3); // D was earned, F wasn't

    // End-to-end conversational query
    const agent = new PersonalAgentController(repo);
    const ans = await agent.tryHandlePersonalTurn({
      conversationId: 'opt-1',
      query: '내 재수강 전략 추천해줘',
      scope: 'undergraduate',
    });
    expect(ans?.coreAnswer).toContain('일반물리');
    expect(ans?.coreAnswer).toContain('학점포기');
    expect(ans?.agentMeta?.interactiveCard?.kind).toBe('gpa_analysis');
  });

  it('6. P1 Grounded Exam Study Planner builds schedule from stored tasks without fabricating syllabus topics', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    const now = new Date(2026, 3, 6, 9, 0, 0);
    await repo.addTask({
      title: '전자회로 중간고사',
      kind: 'exam',
      courseName: '전자회로',
      dueDate: '2026-04-20',
      priority: 'high',
      completed: false,
    });
    await repo.addTask({
      title: '운영체제 중간고사',
      kind: 'exam',
      courseName: '운영체제',
      dueDate: '2026-04-18',
      priority: 'high',
      completed: false,
    });

    const snap = await repo.loadSnapshot();
    const plan = buildGroundedExamStudyPlan({ tasks: snap.tasks, dailyHours: 3, now });
    expect(plan.items).toHaveLength(2);
    // Earliest dueDate first
    expect(plan.items[0].title).toContain('2026-04-18');
    expect(plan.missingScopeNotice).toBe(true);
    expect(plan.items[0].detail).toContain('임의 단원을 생성하지 않았습니다');

    const agent = new PersonalAgentController(repo);
    const ans = await agent.tryHandlePersonalTurn({
      conversationId: 'study-1',
      query: '하루 3시간 기준 시험 공부 계획 세워줘',
      scope: 'undergraduate',
      now,
    });
    expect(ans?.agentMeta?.interactiveCard?.kind).toBe('action_plan');
    expect(ans?.agentMeta?.interactiveCard?.actionItems).toHaveLength(2);
  });
});
