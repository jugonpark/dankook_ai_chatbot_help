import { describe, expect, it } from 'vitest';
import {
  calculateRequiredGradeFromRawQP,
  computePersonalAcademicSummary,
  getNextClassToday,
} from '../src/services/personal/academicMetrics';
import { previewPersonalBackupRestore } from '../src/services/personal/backupService';
import { parseNaturalLanguageScheduleCommand } from '../src/services/personal/nlScheduleParser';
import { PersonalAgentController } from '../src/services/personal/personalAgent';
import {
  createEmptySnapshot,
  MemoryStorageBackend,
  PersonalAcademicRepository,
  type PersonalStorageBackend,
} from '../src/services/personal/personalDb';
import { computeDeterministicRetakeStrategy } from '../src/services/personal/retakeStrategy';
import type { PersonalAcademicSnapshot, PersonalCourseRecord } from '../src/types/personal';

class DelayedMemoryBackend extends MemoryStorageBackend {
  public async read(): Promise<PersonalAcademicSnapshot | null> {
    await new Promise((r) => setTimeout(r, 4));
    return super.read();
  }
  public async write(snapshot: PersonalAcademicSnapshot): Promise<void> {
    await new Promise((r) => setTimeout(r, 4));
    return super.write(snapshot);
  }
}

class FailingWriteBackend implements PersonalStorageBackend {
  public async read(): Promise<PersonalAcademicSnapshot | null> {
    return createEmptySnapshot();
  }
  public async write(): Promise<void> {
    throw new Error('INDEXEDDB_QUOTA_EXCEEDED');
  }
  public async clear(): Promise<void> {
    throw new Error('INDEXEDDB_CLEAR_FAILED');
  }
}

describe('DAN:IT Final Repository Audit & Release Fix Tests', () => {
  it('1. Stale mutationId cannot confirm or cancel a newer pending mutation', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    const agent = new PersonalAgentController(repo);

    const first = await agent.tryHandlePersonalTurn({
      conversationId: 'conv-1',
      query: '2026년 1학기 전자회로 3학점 A+ 등록해줘',
      scope: 'undergraduate',
    });
    const staleId = first!.pendingPersonalMutation!.mutationId;

    // User asks a new registration without confirming the first
    const second = await agent.tryHandlePersonalTurn({
      conversationId: 'conv-1',
      query: '2026년 1학기 운영체제 3학점 B+ 등록해줘',
      scope: 'undergraduate',
    });
    const freshId = second!.pendingPersonalMutation!.mutationId;
    expect(freshId).not.toBe(staleId);

    // Clicking the OLD card's confirm or cancel must NOT affect the new pending mutation!
    expect(await agent.confirmPendingMutation('conv-1', 'undergraduate', staleId)).toBeNull();
    expect(agent.cancelPendingMutation('conv-1', 'undergraduate', staleId)).toBeNull();
    expect((await repo.loadSnapshot()).courses).toHaveLength(0);

    // Confirming with the matching freshId succeeds
    const ok = await agent.confirmPendingMutation('conv-1', 'undergraduate', freshId);
    expect(ok).not.toBeNull();
    const courses = (await repo.loadSnapshot()).courses;
    expect(courses).toHaveLength(1);
    expect(courses[0].courseName).toBe('운영체제');
  });

  it('2. Storage write failure rejects cleanly without reporting success', async () => {
    const repo = new PersonalAcademicRepository(new FailingWriteBackend());
    const agent = new PersonalAgentController(repo);

    const prev = await agent.tryHandlePersonalTurn({
      conversationId: 'fail-conv',
      query: '2026년 1학기 전자회로 3학점 A+ 등록해줘',
      scope: 'undergraduate',
    });
    await expect(
      agent.confirmPendingMutation('fail-conv', 'undergraduate', prev!.pendingPersonalMutation!.mutationId)
    ).rejects.toThrow('INDEXEDDB_QUOTA_EXCEEDED');
  });

  it('3. Concurrent IndexedDB writes serialize without losing data', async () => {
    const repo = new PersonalAcademicRepository(new DelayedMemoryBackend());

    await Promise.all([
      repo.addCourses([
        {
          academicYear: 2026,
          semester: '1학기',
          courseName: '전자회로',
          credits: 3,
          grade: 'A+',
          courseCategory: '전공필수',
          gradeStatus: 'confirmed',
        },
      ]),
      repo.addTimetableEntry({
        academicYear: 2026,
        semester: '1학기',
        courseName: '전자회로',
        dayOfWeek: '월',
        startTime: '09:00',
        endTime: '10:30',
      }),
      repo.addTask({
        title: '중간고사 준비',
        kind: 'exam',
        dueDate: '2026-04-20',
        priority: 'high',
        completed: false,
      }),
      repo.updateProfile({ activeAcademicYear: 2026, activeSemester: '1학기' }),
    ]);

    const snap = await repo.loadSnapshot();
    expect(snap.courses).toHaveLength(1);
    expect(snap.timetable).toHaveLength(1);
    expect(snap.tasks).toHaveLength(1);
    expect(snap.profile.activeAcademicYear).toBe(2026);
    expect(snap.profile.activeSemester).toBe('1학기');
  });

  it('4. Backup restore cleans dangling and self-referencing retakeOf links', async () => {
    const rawBackup = JSON.stringify({
      schemaVersion: '1.0.0',
      profile: {
        targetGpa: null,
        graduationTargetCredits: null,
        majorTargetCredits: null,
        geTargetCredits: null,
        updatedAt: Date.now(),
      },
      courses: [
        {
          id: 'c-1',
          academicYear: 2026,
          semester: '1학기',
          courseName: '전자회로',
          credits: 3,
          grade: 'A',
          courseCategory: '전공필수',
          gradeStatus: 'confirmed',
          retakeOf: 'non-existent-id',
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'c-2',
          academicYear: 2026,
          semester: '1학기',
          courseName: '자료구조',
          credits: 3,
          grade: 'A',
          courseCategory: '전공필수',
          gradeStatus: 'confirmed',
          retakeOf: 'c-2', // self-reference
          createdAt: 2,
          updatedAt: 2,
        },
      ],
      timetable: [],
      tasks: [],
      auditLog: [],
    });

    const preview = previewPersonalBackupRestore(rawBackup, []);
    expect(preview.valid).toBe(true);
    expect(preview.danglingRetakeLinksCount).toBe(2);
    expect(preview.snapshot!.courses[0].retakeOf).toBeUndefined();
    expect(preview.snapshot!.courses[1].retakeOf).toBeUndefined();

    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    const restored = await repo.restoreSnapshot(preview.snapshot!, 'replace');
    expect(restored.courses.every((c) => c.retakeOf === undefined)).toBe(true);
  });

  it('5. Active-term timetable filter, explicit term preservation, strict validation, disambiguation, and update', async () => {
    const repo = new PersonalAcademicRepository(new MemoryStorageBackend());
    const agent = new PersonalAgentController(repo);
    const mondayMorning = new Date(2026, 3, 6, 8, 30, 0);

    // Reject missing weekday (NEVER default to Monday)
    const noDay = await agent.tryHandlePersonalTurn({
      conversationId: 'tt-audit',
      query: '09:00~10:30 전자회로 시간표 등록해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(noDay?.pendingPersonalMutation).toBeUndefined();
    expect(noDay?.coreAnswer).toContain('요일');

    // Reject invalid clock times & invalid calendar dates
    const badTime = parseNaturalLanguageScheduleCommand('월요일 25:00~26:00 전자회로 시간표 등록해줘', mondayMorning);
    expect(badTime.error).toBeTruthy();
    const reversedTime = parseNaturalLanguageScheduleCommand('월요일 14:00~13:00 전자회로 시간표 등록해줘', mondayMorning);
    expect(reversedTime.error).toBeTruthy();
    const badDate = parseNaturalLanguageScheduleCommand('2026-02-30 전자회로 과제 등록해줘', mondayMorning);
    expect(badDate.error).toBeTruthy();

    // Preserve explicit 2025년 2학기 on timetable add
    const prev2025 = await agent.tryHandlePersonalTurn({
      conversationId: 'tt-audit',
      query: '2025년 2학기 월요일 09:00~10:30 옛날수업 시간표 등록해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(prev2025?.pendingPersonalMutation?.scheduleMutation?.timetableEntry?.academicYear).toBe(2025);
    expect(prev2025?.pendingPersonalMutation?.scheduleMutation?.timetableEntry?.semester).toBe('2학기');
    await agent.confirmPendingMutation('tt-audit', 'undergraduate');

    // Add 2026년 1학기 Monday & Wednesday classes for same course "전자회로"
    await repo.addTimetableEntry({
      academicYear: 2026,
      semester: '1학기',
      courseName: '전자회로',
      dayOfWeek: '월',
      startTime: '10:00',
      endTime: '11:30',
      room: '공학관 301호',
    });
    await repo.addTimetableEntry({
      academicYear: 2026,
      semester: '1학기',
      courseName: '전자회로',
      dayOfWeek: '수',
      startTime: '10:00',
      endTime: '11:30',
      room: '공학관 301호',
    });

    // Set active term = 2026-1학기 -> "오늘 시간표" & getNextClassToday must exclude 2025-2학기!
    await repo.updateProfile({ activeAcademicYear: 2026, activeSemester: '1학기' });
    const todayAns = await agent.tryHandlePersonalTurn({
      conversationId: 'tt-audit',
      query: '오늘 시간표 알려줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(todayAns?.coreAnswer).toContain('전자회로');
    expect(todayAns?.coreAnswer).not.toContain('옛날수업');

    const snap = await repo.loadSnapshot();
    const nextClass = getNextClassToday(snap.timetable, mondayMorning, snap.profile);
    expect(nextClass?.courseName).toBe('전자회로');

    // Ambiguous delete ("전자회로" exists on 월 & 수) -> asks user to disambiguate, no pending mutation
    const ambigDel = await agent.tryHandlePersonalTurn({
      conversationId: 'tt-audit',
      query: '전자회로 시간표 삭제해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(ambigDel?.pendingPersonalMutation).toBeUndefined();
    expect(ambigDel?.coreAnswer).toContain('2건');

    // Specific delete ("수요일 전자회로") succeeds cleanly
    const specDel = await agent.tryHandlePersonalTurn({
      conversationId: 'tt-audit',
      query: '수요일 전자회로 시간표 삭제해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(specDel?.pendingPersonalMutation?.action).toBe('delete');
    await agent.confirmPendingMutation('tt-audit', 'undergraduate');
    expect((await repo.loadSnapshot()).timetable.filter((t) => t.courseName === '전자회로')).toHaveLength(1);

    // Conversational timetable update (change room to 공학관 402호)
    const updTt = await agent.tryHandlePersonalTurn({
      conversationId: 'tt-audit',
      query: '전자회로 시간표 강의실 공학관 402호로 수정해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(updTt?.pendingPersonalMutation?.action).toBe('update');
    await agent.confirmPendingMutation('tt-audit', 'undergraduate');
    expect((await repo.loadSnapshot()).timetable.find((t) => t.courseName === '전자회로')?.room).toBe('공학관 402호');

    // Conversational task update (change dueDate)
    await repo.addTask({
      title: '운영체제 과제',
      kind: 'assignment',
      dueDate: '2026-04-20',
      priority: 'medium',
      completed: false,
    });
    const updTask = await agent.tryHandlePersonalTurn({
      conversationId: 'tt-audit',
      query: '운영체제 과제 마감일 2026-04-25로 수정해줘',
      scope: 'undergraduate',
      now: mondayMorning,
    });
    expect(updTask?.pendingPersonalMutation?.action).toBe('update');
    await agent.confirmPendingMutation('tt-audit', 'undergraduate');
    expect((await repo.loadSnapshot()).tasks[0].dueDate).toBe('2026-04-25');
  });

  it('6. P1 DP Retake Strategy handles 15+ candidates, raw QP, F courses, and gpaCredits === 0', () => {
    const emptyProfile = createEmptySnapshot().profile;

    // Edge case A: gpaCredits === 0 (only P/NP courses)
    const onlyPass: PersonalCourseRecord[] = [
      {
        id: 'p1',
        academicYear: 2026,
        semester: '1학기',
        courseName: '사회봉사',
        credits: 2,
        grade: 'P',
        courseCategory: '교양선택',
        gradeStatus: 'confirmed',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const zeroReport = computeDeterministicRetakeStrategy(onlyPass, emptyProfile);
    expect(zeroReport.hasEnoughData).toBe(false);
    expect(zeroReport.bestSemesterCombination).toBeNull();

    // Edge case B: 15 candidates where the 14th & 15th are F (3cr each) -> DP MUST find them!
    const manyCourses: PersonalCourseRecord[] = [];
    for (let i = 1; i <= 13; i++) {
      manyCourses.push({
        id: `c-${i}`,
        academicYear: 2025,
        semester: '1학기',
        courseName: `과목${i}`,
        credits: 3,
        grade: 'C+',
        courseCategory: '전공선택',
        gradeStatus: 'confirmed',
        createdAt: i,
        updatedAt: i,
      });
    }
    manyCourses.push(
      {
        id: 'c-14',
        academicYear: 2025,
        semester: '2학기',
        courseName: '핵심F1',
        credits: 3,
        grade: 'F',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        createdAt: 14,
        updatedAt: 14,
      },
      {
        id: 'c-15',
        academicYear: 2025,
        semester: '2학기',
        courseName: '핵심F2',
        credits: 3,
        grade: 'F',
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        createdAt: 15,
        updatedAt: 15,
      }
    );

    const dpReport = computeDeterministicRetakeStrategy(manyCourses, emptyProfile);
    expect(dpReport.hasEnoughData).toBe(true);
    expect(dpReport.individualImpacts).toHaveLength(15);
    const bestNames = dpReport.bestSemesterCombination!.selectedCourses.map((c) => c.courseName);
    expect(dpReport.bestSemesterCombination!.totalCredits).toBe(6);
    expect(bestNames).toContain('핵심F1');
    expect(bestNames).toContain('핵심F2');
    expect(dpReport.bestSemesterCombination!.earnedCreditsChange).toBe(6);
    // Waiving two F courses removes 0 earned credits
    expect(dpReport.bestSemesterCombination!.waiverComparison.waiverEarnedCreditsDelta).toBe(0);

    // Edge case C: Raw QP vs rounded GPA check
    const rawCourses: PersonalCourseRecord[] = [
      {
        id: 'r1',
        academicYear: 2026,
        semester: '1학기',
        courseName: '과목A',
        credits: 3,
        grade: 'A+', // 13.5
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'r2',
        academicYear: 2026,
        semester: '1학기',
        courseName: '과목B',
        credits: 3,
        grade: 'B', // 9.0
        courseCategory: '전공필수',
        gradeStatus: 'confirmed',
        createdAt: 2,
        updatedAt: 2,
      },
      {
        id: 'r3',
        academicYear: 2026,
        semester: '1학기',
        courseName: '과목C',
        credits: 1,
        grade: 'C+', // 2.5 -> raw QP = 25.0 / 7 = 3.571428...
        courseCategory: '교양선택',
        gradeStatus: 'confirmed',
        createdAt: 3,
        updatedAt: 3,
      },
    ];
    const sum = computePersonalAcademicSummary(rawCourses, emptyProfile);
    expect(sum.rawTotalQualityPoints).toBe(25);
    const req = calculateRequiredGradeFromRawQP(sum.rawTotalQualityPoints, sum.gpaCredits, 4.0, 3);
    // Needed = 4.0 * 10 - 25 = 15.0 / 3 = 5.00 > 4.50 -> exact unrounded check
    expect(req.requiredGpa).toBe(5);
    expect(req.achievable).toBe(false);
  });
});
