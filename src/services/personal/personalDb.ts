import type {
  NoticeSubmissionState,
  PersonalAcademicProfile,
  PersonalAcademicSnapshot,
  PersonalChangeLogEntry,
  PersonalCourseRecord,
  PersonalTaskItem,
  SemesterTerm,
  TimetableEntry,
} from '../../types/personal';

export const PERSONAL_DB_NAME = 'danit_personal_academic_v1';
export const PERSONAL_DB_VERSION = 1;
const STORE_NAME = 'snapshot_store';
const SNAPSHOT_KEY = 'primary';

export function createEmptySnapshot(): PersonalAcademicSnapshot {
  return {
    schemaVersion: '1.0.0',
    profile: {
      targetGpa: null,
      graduationTargetCredits: null,
      majorTargetCredits: null,
      geTargetCredits: null,
      activeAcademicYear: null,
      activeSemester: null,
      updatedAt: Date.now(),
    },
    courses: [],
    timetable: [],
    tasks: [],
    noticeStates: {},
    auditLog: [],
  };
}

/**
 * Ensures retakeOf referential integrity: removes self-references or dangling IDs
 * that do not exist in the course list.
 */
export function sanitizeRetakeReferences(courses: PersonalCourseRecord[]): {
  courses: PersonalCourseRecord[];
  strippedCount: number;
} {
  const validIds = new Set(courses.map((c) => c.id));
  let strippedCount = 0;
  const sanitized = courses.map((c) => {
    if (c.retakeOf && (c.retakeOf === c.id || !validIds.has(c.retakeOf))) {
      strippedCount += 1;
      const copy = { ...c };
      delete copy.retakeOf;
      return copy;
    }
    return c;
  });
  return { courses: sanitized, strippedCount };
}

export interface PersonalStorageBackend {
  read(): Promise<PersonalAcademicSnapshot | null>;
  write(snapshot: PersonalAcademicSnapshot): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Pure native browser IndexedDB storage backend (zero external DB dependencies).
 */
export class IndexedDbStorageBackend implements PersonalStorageBackend {
  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('INDEXEDDB_UNAVAILABLE'));
        return;
      }
      const req = indexedDB.open(PERSONAL_DB_NAME, PERSONAL_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('INDEXEDDB_OPEN_FAILED'));
    });
  }

  public async read(): Promise<PersonalAcademicSnapshot | null> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve((req.result as PersonalAcademicSnapshot | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('INDEXEDDB_READ_FAILED'));
    });
  }

  public async write(snapshot: PersonalAcademicSnapshot): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(snapshot, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('INDEXEDDB_WRITE_FAILED'));
    });
  }

  public async clear(): Promise<void> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('INDEXEDDB_CLEAR_FAILED'));
    });
  }
}

/**
 * Deterministic in-memory storage backend for unit tests & non-IndexedDB environments.
 */
export class MemoryStorageBackend implements PersonalStorageBackend {
  private data: PersonalAcademicSnapshot | null = null;

  public async read(): Promise<PersonalAcademicSnapshot | null> {
    return this.data ? JSON.parse(JSON.stringify(this.data)) : null;
  }

  public async write(snapshot: PersonalAcademicSnapshot): Promise<void> {
    this.data = JSON.parse(JSON.stringify(snapshot));
  }

  public async clear(): Promise<void> {
    this.data = null;
  }
}

export function normalizeCourseKey(
  academicYear: number,
  semester: SemesterTerm,
  courseName: string
): string {
  return `${academicYear}::${semester}::${courseName.trim().toLowerCase().replace(/\s+/g, '')}`;
}

export class PersonalAcademicRepository {
  private backend: PersonalStorageBackend;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(backend?: PersonalStorageBackend) {
    this.backend =
      backend ??
      (typeof indexedDB !== 'undefined'
        ? new IndexedDbStorageBackend()
        : new MemoryStorageBackend());
  }

  /**
   * Serializes read-modify-write mutations so concurrent IndexedDB operations
   * never overwrite each other and lose data.
   */
  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  public async loadSnapshot(): Promise<PersonalAcademicSnapshot> {
    try {
      const stored = await this.backend.read();
      if (!stored || stored.schemaVersion !== '1.0.0') {
        return createEmptySnapshot();
      }
      return stored;
    } catch {
      return createEmptySnapshot();
    }
  }

  private appendLog(
    snap: PersonalAcademicSnapshot,
    action: PersonalChangeLogEntry['action'],
    entityType: PersonalChangeLogEntry['entityType'],
    summary: string
  ): PersonalChangeLogEntry[] {
    const entry: PersonalChangeLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      action,
      entityType,
      summary,
    };
    return [entry, ...snap.auditLog].slice(0, 50);
  }

  public async addCourses(
    inputs: Array<Omit<PersonalCourseRecord, 'id' | 'createdAt' | 'updatedAt'>>,
    options: { skipDuplicates?: boolean } = { skipDuplicates: true }
  ): Promise<{
    added: PersonalCourseRecord[];
    skippedDuplicates: Array<{ courseName: string; academicYear: number; semester: SemesterTerm }>;
    snapshot: PersonalAcademicSnapshot;
  }> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const existingKeys = new Set(
        snap.courses.map((c) => normalizeCourseKey(c.academicYear, c.semester, c.courseName))
      );

      const now = Date.now();
      const added: PersonalCourseRecord[] = [];
      const skippedDuplicates: Array<{
        courseName: string;
        academicYear: number;
        semester: SemesterTerm;
      }> = [];

      for (let i = 0; i < inputs.length; i++) {
        const item = inputs[i];
        const key = normalizeCourseKey(item.academicYear, item.semester, item.courseName);
        if (options.skipDuplicates !== false && existingKeys.has(key)) {
          skippedDuplicates.push({
            courseName: item.courseName,
            academicYear: item.academicYear,
            semester: item.semester,
          });
          continue;
        }

        // AUDIT FIX: Never auto-assign retakeOf solely from matching courseName!
        // Retake linkage is only applied when explicitly confirmed by the user (`item.retakeOf`).
        const rec: PersonalCourseRecord = {
          ...item,
          id: `course-${now}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          retakeOf: item.retakeOf,
          createdAt: now,
          updatedAt: now,
        };
        added.push(rec);
        existingKeys.add(key);
      }

      const { courses: sanitizedCourses } = sanitizeRetakeReferences([...snap.courses, ...added]);
      const next: PersonalAcademicSnapshot = {
        ...snap,
        courses: sanitizedCourses,
        auditLog:
          added.length > 0
            ? this.appendLog(snap, 'add', 'course', `과목 ${added.length}건 등록`)
            : snap.auditLog,
      };

      if (added.length > 0) {
        await this.backend.write(next);
      }
      return { added, skippedDuplicates, snapshot: next };
    });
  }

  public async updateCourse(
    id: string,
    patch: Partial<
      Pick<
        PersonalCourseRecord,
        | 'academicYear'
        | 'semester'
        | 'courseCode'
        | 'courseName'
        | 'credits'
        | 'grade'
        | 'courseCategory'
        | 'gradeStatus'
        | 'retakeOf'
      >
    >
  ): Promise<{ updated: PersonalCourseRecord | null; snapshot: PersonalAcademicSnapshot }> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      let updated: PersonalCourseRecord | null = null;
      const courses = snap.courses.map((c) => {
        if (c.id !== id) return c;
        updated = { ...c, ...patch, updatedAt: Date.now() };
        return updated;
      });

      if (!updated) return { updated: null, snapshot: snap };

      const { courses: sanitizedCourses } = sanitizeRetakeReferences(courses);
      const next: PersonalAcademicSnapshot = {
        ...snap,
        courses: sanitizedCourses,
        auditLog: this.appendLog(
          snap,
          'update',
          'course',
          `'${(updated as PersonalCourseRecord).courseName}' 수정`
        ),
      };
      await this.backend.write(next);
      return { updated, snapshot: next };
    });
  }

  public async deleteCourse(
    id: string
  ): Promise<{ deleted: boolean; snapshot: PersonalAcademicSnapshot }> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const target = snap.courses.find((c) => c.id === id);
      if (!target) return { deleted: false, snapshot: snap };

      const { courses: sanitizedCourses } = sanitizeRetakeReferences(
        snap.courses.filter((c) => c.id !== id)
      );
      const next: PersonalAcademicSnapshot = {
        ...snap,
        courses: sanitizedCourses,
        auditLog: this.appendLog(snap, 'delete', 'course', `'${target.courseName}' 삭제`),
      };
      await this.backend.write(next);
      return { deleted: true, snapshot: next };
    });
  }

  public async updateProfile(
    patch: Partial<Omit<PersonalAcademicProfile, 'updatedAt'>>
  ): Promise<PersonalAcademicSnapshot> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const next: PersonalAcademicSnapshot = {
        ...snap,
        profile: { ...snap.profile, ...patch, updatedAt: Date.now() },
        auditLog: this.appendLog(snap, 'update', 'profile', '학사 목표 프로필 업데이트'),
      };
      await this.backend.write(next);
      return next;
    });
  }

  public async setNoticeState(
    noticeId: string,
    state: NoticeSubmissionState
  ): Promise<PersonalAcademicSnapshot> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const next: PersonalAcademicSnapshot = {
        ...snap,
        noticeStates: { ...(snap.noticeStates ?? {}), [noticeId]: state },
        auditLog: this.appendLog(snap, 'update', 'profile', `공지 상태 변경 (${noticeId}: ${state})`),
      };
      await this.backend.write(next);
      return next;
    });
  }

  public async addTimetableEntry(
    entry: Omit<TimetableEntry, 'id'>
  ): Promise<{ added: TimetableEntry; snapshot: PersonalAcademicSnapshot }> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const added: TimetableEntry = {
        ...entry,
        id: `tt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      const next: PersonalAcademicSnapshot = {
        ...snap,
        timetable: [...snap.timetable, added],
        auditLog: this.appendLog(snap, 'add', 'timetable', `시간표 '${added.courseName}' 추가`),
      };
      await this.backend.write(next);
      return { added, snapshot: next };
    });
  }

  public async updateTimetableEntry(
    id: string,
    patch: Partial<Pick<TimetableEntry, 'dayOfWeek' | 'startTime' | 'endTime' | 'room' | 'academicYear' | 'semester'>>
  ): Promise<{ updated: TimetableEntry | null; snapshot: PersonalAcademicSnapshot }> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      let updated: TimetableEntry | null = null;
      const timetable = snap.timetable.map((t) => {
        if (t.id !== id) return t;
        updated = { ...t, ...patch };
        return updated;
      });
      if (!updated) return { updated: null, snapshot: snap };
      const next: PersonalAcademicSnapshot = {
        ...snap,
        timetable,
        auditLog: this.appendLog(
          snap,
          'update',
          'timetable',
          `시간표 '${(updated as TimetableEntry).courseName}' 수정`
        ),
      };
      await this.backend.write(next);
      return { updated, snapshot: next };
    });
  }

  public async deleteTimetableEntry(id: string): Promise<PersonalAcademicSnapshot> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const next: PersonalAcademicSnapshot = {
        ...snap,
        timetable: snap.timetable.filter((t) => t.id !== id),
        auditLog: this.appendLog(snap, 'delete', 'timetable', '시간표 항목 삭제'),
      };
      await this.backend.write(next);
      return next;
    });
  }

  public async addTask(
    task: Omit<PersonalTaskItem, 'id' | 'createdAt'>
  ): Promise<{ added: PersonalTaskItem; snapshot: PersonalAcademicSnapshot }> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const added: PersonalTaskItem = {
        ...task,
        id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
      };
      const next: PersonalAcademicSnapshot = {
        ...snap,
        tasks: [added, ...snap.tasks],
        auditLog: this.appendLog(snap, 'add', 'task', `일정 '${added.title}' 등록`),
      };
      await this.backend.write(next);
      return { added, snapshot: next };
    });
  }

  public async updateTask(
    id: string,
    patch: Partial<Pick<PersonalTaskItem, 'title' | 'dueDate' | 'dueTime' | 'priority' | 'completed'>>
  ): Promise<{ updated: PersonalTaskItem | null; snapshot: PersonalAcademicSnapshot }> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      let updated: PersonalTaskItem | null = null;
      const tasks = snap.tasks.map((t) => {
        if (t.id !== id) return t;
        updated = { ...t, ...patch };
        return updated;
      });
      if (!updated) return { updated: null, snapshot: snap };
      const next: PersonalAcademicSnapshot = {
        ...snap,
        tasks,
        auditLog: this.appendLog(
          snap,
          'update',
          'task',
          `일정 '${(updated as PersonalTaskItem).title}' 수정`
        ),
      };
      await this.backend.write(next);
      return { updated, snapshot: next };
    });
  }

  public async toggleTask(id: string): Promise<PersonalAcademicSnapshot> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const next: PersonalAcademicSnapshot = {
        ...snap,
        tasks: snap.tasks.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
      };
      await this.backend.write(next);
      return next;
    });
  }

  public async deleteTask(id: string): Promise<PersonalAcademicSnapshot> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const next: PersonalAcademicSnapshot = {
        ...snap,
        tasks: snap.tasks.filter((t) => t.id !== id),
        auditLog: this.appendLog(snap, 'delete', 'task', '일정 삭제'),
      };
      await this.backend.write(next);
      return next;
    });
  }

  public async clearGradesOnly(): Promise<PersonalAcademicSnapshot> {
    return this.enqueueWrite(async () => {
      const snap = await this.loadSnapshot();
      const next: PersonalAcademicSnapshot = {
        ...snap,
        courses: [],
        auditLog: this.appendLog(snap, 'clear', 'course', '성적 데이터 전체 삭제'),
      };
      await this.backend.write(next);
      return next;
    });
  }

  public async clearAllPersonalData(): Promise<PersonalAcademicSnapshot> {
    return this.enqueueWrite(async () => {
      await this.backend.clear();
      return createEmptySnapshot();
    });
  }

  public async restoreSnapshot(
    incoming: PersonalAcademicSnapshot,
    mode: 'merge' | 'replace' = 'merge'
  ): Promise<PersonalAcademicSnapshot> {
    return this.enqueueWrite(async () => {
      if (mode === 'replace') {
        const { courses: sanitizedCourses, strippedCount } = sanitizeRetakeReferences(incoming.courses);
        const next: PersonalAcademicSnapshot = {
          ...incoming,
          courses: sanitizedCourses,
          auditLog: this.appendLog(
            incoming,
            'restore',
            'all',
            `백업 파일로 전체 복원(덮어쓰기)${strippedCount > 0 ? ` · 유효하지 않은 재수강 참조 ${strippedCount}건 정리` : ''}`
          ),
        };
        await this.backend.write(next);
        return next;
      }

      const current = await this.loadSnapshot();
      const existingKeys = new Set(
        current.courses.map((c) => normalizeCourseKey(c.academicYear, c.semester, c.courseName))
      );
      const newCourses = incoming.courses.filter(
        (c) => !existingKeys.has(normalizeCourseKey(c.academicYear, c.semester, c.courseName))
      );
      const existingTaskIds = new Set(current.tasks.map((t) => t.id));
      const newTasks = incoming.tasks.filter((t) => !existingTaskIds.has(t.id));
      const existingTtIds = new Set(current.timetable.map((t) => t.id));
      const newTt = incoming.timetable.filter((t) => !existingTtIds.has(t.id));

      const { courses: sanitizedCourses, strippedCount } = sanitizeRetakeReferences([
        ...current.courses,
        ...newCourses,
      ]);

      const merged: PersonalAcademicSnapshot = {
        schemaVersion: '1.0.0',
        profile: {
          targetGpa: incoming.profile.targetGpa ?? current.profile.targetGpa,
          graduationTargetCredits:
            incoming.profile.graduationTargetCredits ?? current.profile.graduationTargetCredits,
          majorTargetCredits:
            incoming.profile.majorTargetCredits ?? current.profile.majorTargetCredits,
          geTargetCredits: incoming.profile.geTargetCredits ?? current.profile.geTargetCredits,
          activeAcademicYear:
            incoming.profile.activeAcademicYear ?? current.profile.activeAcademicYear ?? null,
          activeSemester:
            incoming.profile.activeSemester ?? current.profile.activeSemester ?? null,
          updatedAt: Date.now(),
        },
        courses: sanitizedCourses,
        timetable: [...current.timetable, ...newTt],
        tasks: [...current.tasks, ...newTasks],
        auditLog: this.appendLog(
          current,
          'restore',
          'all',
          `백업 병합 복원 (과목 +${newCourses.length}건${strippedCount > 0 ? `, 무효 재수강 참조 ${strippedCount}건 정리` : ''})`
        ),
      };
      await this.backend.write(merged);
      return merged;
    });
  }
}

export function findPotentialRetakeCandidates(
  courseName: string,
  academicYear: number,
  semester: SemesterTerm,
  existingCourses: PersonalCourseRecord[]
): PersonalCourseRecord[] {
  const norm = courseName.trim().toLowerCase().replace(/\s+/g, '');
  return existingCourses.filter(
    (c) =>
      c.courseName.trim().toLowerCase().replace(/\s+/g, '') === norm &&
      (c.academicYear < academicYear ||
        (c.academicYear === academicYear && c.semester !== semester))
  );
}

export const defaultPersonalRepo = new PersonalAcademicRepository();
