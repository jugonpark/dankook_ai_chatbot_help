import { describe, expect, it } from 'vitest';
import {
  buildPersonalTasksIcs,
  computePersonalAcademicSummary,
  detectTimetableConflicts,
} from '../src/services/personal/academicMetrics';
import {
  exportCoursesToCsv,
  previewPersonalBackupRestore,
  serializePersonalBackup,
} from '../src/services/personal/backupService';
import { parseNaturalLanguageCourseCommand } from '../src/services/personal/nlCourseParser';
import { PersonalAgentController } from '../src/services/personal/personalAgent';
import {
  MemoryStorageBackend,
  PersonalAcademicRepository,
} from '../src/services/personal/personalDb';

describe('DAN:IT Personal Academic Manager — 22 Mandatory Scenarios', () => {
  it('1-8: handles NL single/batch add, missing semester, invalid grade/credits, duplicates, cross-semester same name, update/delete, and cancel', async () => {
    const backend = new MemoryStorageBackend();
    const repo = new PersonalAcademicRepository(backend);
    const agent = new PersonalAgentController(repo);

    // 1. Single course registration (preview-first, DB NOT mutated before confirm!)
    const p1 = await agent.tryHandlePersonalTurn({
      conversationId: 'c1',
      query: '2026년 1학기 전자회로 3학점 A+ 전공필수 등록해 줘',
      scope: 'undergraduate',
    });
    expect(p1?.pendingPersonalMutation?.action).toBe('add');
    expect((await repo.loadSnapshot()).courses).toHaveLength(0); // NOT saved yet!

    const c1 = await agent.confirmPendingMutation('c1', 'undergraduate');
    expect(c1?.coreAnswer).toContain('1개 과목을 저장');
    expect((await repo.loadSnapshot()).courses).toHaveLength(1);

    // 2. Multi-course batch registration (comma-separated)
    const p2 = await agent.tryHandlePersonalTurn({
      conversationId: 'c1',
      query: '2026년 1학기 제어공학 3학점 B+ 전공선택, 사회봉사 2학점 P 교양선택 등록해 줘',
      scope: 'undergraduate',
    });
    expect(p2?.pendingPersonalMutation?.courses).toHaveLength(2);
    await agent.confirmPendingMutation('c1', 'undergraduate');
    expect((await repo.loadSnapshot()).courses).toHaveLength(3);

    // 3. Missing semester -> asks cleanly, never invents semester
    const p3 = await agent.tryHandlePersonalTurn({
      conversationId: 'c1',
      query: '자료구조 3학점 A 등록해줘',
      scope: 'undergraduate',
    });
    expect(p3?.pendingPersonalMutation).toBeUndefined();
    expect(p3?.coreAnswer).toContain('연도와 학기');

    // 4. Invalid credits or grade rejected
    const badCredits = parseNaturalLanguageCourseCommand('2026년 1학기 자료구조 20학점 A+ 등록해줘');
    expect(badCredits.errors.length).toBeGreaterThan(0);
    expect(badCredits.courses).toHaveLength(0);

    const badGrade = parseNaturalLanguageCourseCommand('2026년 1학기 자료구조 3학점 Z+ 등록해줘');
    expect(badGrade.errors.length).toBeGreaterThan(0);
    expect(badGrade.courses).toHaveLength(0);

    // 5. Same course duplicate in same semester detected & skipped
    const pDup = await agent.tryHandlePersonalTurn({
      conversationId: 'c1',
      query: '2026년 1학기 전자회로 3학점 A+ 등록해줘',
      scope: 'undergraduate',
    });
    expect(pDup?.pendingPersonalMutation?.duplicates).toHaveLength(1);
    await agent.confirmPendingMutation('c1', 'undergraduate');
    expect((await repo.loadSnapshot()).courses).toHaveLength(3); // still 3!

    // 6. Same course name in a DIFFERENT semester is allowed, and NEVER auto-links retakeOf without explicit user confirmation
    const pDiffSem = await agent.tryHandlePersonalTurn({
      conversationId: 'c1',
      query: '2026년 2학기 제어공학 3학점 A 전공선택 등록해줘',
      scope: 'undergraduate',
    });
    expect(pDiffSem?.pendingPersonalMutation?.duplicates).toHaveLength(0);
    await agent.confirmPendingMutation('c1', 'undergraduate');
    const allAfter = (await repo.loadSnapshot()).courses;
    expect(allAfter).toHaveLength(4);
    expect(allAfter.find((c) => c.semester === '2학기')?.retakeOf).toBeUndefined();

    // 7. Update & Delete via NL with confirmation
    const pUpd = await agent.tryHandlePersonalTurn({
      conversationId: 'c1',
      query: '전자회로 성적 A로 수정해줘',
      scope: 'undergraduate',
    });
    expect(pUpd?.pendingPersonalMutation?.action).toBe('update');
    await agent.confirmPendingMutation('c1', 'undergraduate');
    expect(
      (await repo.loadSnapshot()).courses.find((c) => c.courseName === '전자회로')?.grade
    ).toBe('A');

    // 8. Cancel pending mutation -> DB unchanged
    const pDel = await agent.tryHandlePersonalTurn({
      conversationId: 'c1',
      query: '사회봉사 삭제해줘',
      scope: 'undergraduate',
    });
    expect(pDel?.pendingPersonalMutation?.action).toBe('delete');
    agent.cancelPendingMutation('c1', 'undergraduate');
    expect((await repo.loadSnapshot()).courses).toHaveLength(4);

    // Actual delete confirm
    await agent.tryHandlePersonalTurn({
      conversationId: 'c1',
      query: '사회봉사 삭제해줘',
      scope: 'undergraduate',
    });
    await agent.confirmPendingMutation('c1', 'undergraduate');
    expect((await repo.loadSnapshot()).courses).toHaveLength(3);
  });

  it('9-17: verifies reload persistence, P/NP, F->retake earned credits, waiver, exact cumulative/major GPA, expected separation & target GPA', async () => {
    const backend = new MemoryStorageBackend();
    const repo1 = new PersonalAcademicRepository(backend);

    // Empty state: GPA is null (산정 불가), NOT 0.00!
    const emptySummary = computePersonalAcademicSummary(
      (await repo1.loadSnapshot()).courses,
      (await repo1.loadSnapshot()).profile
    );
    expect(emptySummary.cumulativeGpa).toBeNull();
    expect(emptySummary.graduationProgress.targetCredits).toBeNull();

    // Add realistic courses across 2 semesters:
    // 2025-1: 전자회로 3학점 F (전필), 물리학 3학점 C+ (교필), 사회봉사 2학점 P (교선), 봉사NP 1학점 NP (기타)
    // 2025-2: 전자회로 3학점 A (전필 -> retakes F! earnedCredits +3), 자료구조 3학점 A+ (전선), 경제학 3학점 C (교선, waived!), 예상과목 3학점 A+ (expected!)
    const { added: sem1Added } = await repo1.addCourses([
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'F',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '물리학',
        credits: 3,
        grade: 'C+',
        courseCategory: '교양필수',
        gradeStatus: 'confirmed',
      },
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '사회봉사',
        credits: 2,
        grade: 'P',
        courseCategory: '교양선택',
        gradeStatus: 'confirmed',
      },
      {
        academicYear: 2025,
        semester: '1학기',
        courseName: '비통과과목',
        credits: 1,
        grade: 'NP',
        courseCategory: '기타',
        gradeStatus: 'confirmed',
      },
    ]);

    const origElecId = sem1Added.find((c) => c.courseName === '전자회로')?.id;

    await repo1.addCourses([
      {
        academicYear: 2025,
        semester: '2학기',
        courseName: '전자회로',
        credits: 3,
        grade: 'A',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        retakeOf: origElecId,
      },
      {
        academicYear: 2025,
        semester: '2학기',
        courseName: '자료구조',
        credits: 3,
        grade: 'A+',
        courseCategory: '전공선택',
        gradeStatus: 'confirmed',
      },
      {
        academicYear: 2025,
        semester: '2학기',
        courseName: '경제학',
        credits: 3,
        grade: 'C',
        courseCategory: '교양선택',
        gradeStatus: 'waived',
      },
      {
        academicYear: 2025,
        semester: '2학기',
        courseName: '운영체제',
        credits: 3,
        grade: 'A+',
        courseCategory: '전공선택',
        gradeStatus: 'expected',
      },
    ]);

    await repo1.updateProfile({ targetGpa: 4.0, graduationTargetCredits: 130 });

    // 9 & 10. Simulate page reload / new repository instance reading from same persistent storage
    const repoReloaded = new PersonalAcademicRepository(backend);
    const snap = await repoReloaded.loadSnapshot();
    expect(snap.courses).toHaveLength(8);

    const summary = computePersonalAcademicSummary(snap.courses, snap.profile);

    // 11-16. Exact verified math:
    // Confirmed non-superseded GPA courses: 물리학(3*2.5=7.5), 전자회로 retake(3*4.0=12.0), 자료구조(3*4.5=13.5)
    // Total QP = 33.0 / 9 GPA credits = 3.67!
    // Earned credits = 물리학(3) + 사회봉사P(2) + 전자회로retake(3) + 자료구조(3) = 11 credits (NP=0, waived=0, superseded F=0)!
    // Major GPA = (전자회로 3*4.0 + 자료구조 3*4.5) / 6 = 25.5 / 6 = 4.25!
    // With Expected (운영체제 3*4.5=13.5): (33.0 + 13.5) / 12 = 46.5 / 12 = 3.88!
    expect(summary.gpaCredits).toBe(9);
    expect(summary.earnedCredits).toBe(11);
    expect(summary.passCredits).toBe(2);
    expect(summary.waivedCredits).toBe(3);
    expect(summary.cumulativeGpa).toBe(3.67);
    expect(summary.majorGpa).toBe(4.25);
    expect(summary.cumulativeGpaWithExpected).toBe(3.88);
    expect(summary.retakeCandidates.map((c) => c.courseName)).toEqual(['물리학']);

    // 17. Target GPA calculation from user-set target (130 - 11 = 119 remaining)
    expect(summary.targetGpaAnalysis).not.toBeNull();
    expect(summary.targetGpaAnalysis?.achievable).toBe(true);
  });

  it('18-21: verifies JSON backup/restore, corrupted backup rejection, CSV export, clear all, timetable conflicts, ICS & session isolation', async () => {
    const backend = new MemoryStorageBackend();
    const repo = new PersonalAcademicRepository(backend);
    const agent = new PersonalAgentController(repo);

    await repo.addCourses([
      {
        academicYear: 2026,
        semester: '1학기',
        courseName: '알고리즘',
        credits: 3,
        grade: 'A+',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
      },
    ]);

    // 18. JSON Backup & Restore + CSV export
    const snap = await repo.loadSnapshot();
    const backupJson = serializePersonalBackup(snap);
    const csv = exportCoursesToCsv(snap.courses);
    expect(csv).toContain('알고리즘');

    // 19. Corrupted / invalid backup rejected cleanly
    const badJson = previewPersonalBackupRestore('{not-valid-json', snap.courses);
    expect(badJson.valid).toBe(false);
    const badSchema = previewPersonalBackupRestore(
      JSON.stringify({ schemaVersion: '9.9.9', courses: 'oops' }),
      snap.courses
    );
    expect(badSchema.valid).toBe(false);

    // 20. Clear all personal data, then restore from valid backup
    await repo.clearAllPersonalData();
    expect((await repo.loadSnapshot()).courses).toHaveLength(0);

    const validPreview = previewPersonalBackupRestore(backupJson, []);
    expect(validPreview.valid).toBe(true);
    expect(validPreview.newCoursesCount).toBe(1);
    await repo.restoreSnapshot(validPreview.snapshot!, 'merge');
    expect((await repo.loadSnapshot()).courses).toHaveLength(1);

    // 21. Session isolation & non-personal query bypass (no cross-contamination!)
    await agent.tryHandlePersonalTurn({
      conversationId: 'sess-a',
      query: '2026년 2학기 데이터베이스 3학점 A 등록해줘',
      scope: 'undergraduate',
    });
    expect(agent.getPendingMutation('sess-a')).toBeDefined();
    expect(agent.getPendingMutation('sess-b')).toBeUndefined();

    // Unrelated regulation question in same session clears stale pending mutation and returns null!
    const regPass = await agent.tryHandlePersonalTurn({
      conversationId: 'sess-a',
      query: 'C+ 과목 재수강 가능해?',
      scope: 'undergraduate',
    });
    expect(regPass).toBeNull();
    expect(agent.getPendingMutation('sess-a')).toBeUndefined();

    // P1 Timetable conflict detection & ICS export
    const conflicts = detectTimetableConflicts([
      {
        id: 't1',
        academicYear: 2026,
        semester: '1학기',
        courseName: '알고리즘',
        dayOfWeek: '월',
        startTime: '09:00',
        endTime: '10:30',
      },
      {
        id: 't2',
        academicYear: 2026,
        semester: '1학기',
        courseName: '네트워크',
        dayOfWeek: '월',
        startTime: '10:00',
        endTime: '11:30',
      },
    ]);
    expect(conflicts).toHaveLength(1);

    const ics = buildPersonalTasksIcs([
      {
        id: 'tk1',
        title: '중간고사',
        kind: 'exam',
        courseName: '알고리즘',
        dueDate: '2026-04-20',
        priority: 'high',
        completed: false,
        createdAt: Date.now(),
      },
    ]);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('[알고리즘] 중간고사');
  });
});
