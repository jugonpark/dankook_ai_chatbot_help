import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computePersonalAcademicSummary } from '../services/personal/academicMetrics';
import { createDemoStudentSnapshot } from '../services/personal/demoData';
import type { PersonalAgentController } from '../services/personal/personalAgent';
import {
  createEmptySnapshot,
  defaultPersonalRepo,
  MemoryStorageBackend,
  PersonalAcademicRepository,
} from '../services/personal/personalDb';
import type {
  NoticeSubmissionState,
  PersonalAcademicProfile,
  PersonalAcademicSnapshot,
  PersonalCourseRecord,
  PersonalTaskItem,
  TimetableEntry,
} from '../types/personal';
import type { AudienceScope, StructuredAnswer } from '../types/regulation';

export function usePersonalAcademic() {
  const [snapshot, setSnapshot] = useState<PersonalAcademicSnapshot>(createEmptySnapshot);
  const [loaded, setLoaded] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);

  const realAgentRef = useRef<PersonalAgentController | null>(null);
  const demoRepoRef = useRef<PersonalAcademicRepository | null>(null);
  const demoAgentRef = useRef<PersonalAgentController | null>(null);

  const getActiveRepo = useCallback((): PersonalAcademicRepository => {
    if (isDemoMode && demoRepoRef.current) {
      return demoRepoRef.current;
    }
    return defaultPersonalRepo;
  }, [isDemoMode]);

  const getAgent = useCallback(async (): Promise<PersonalAgentController> => {
    const mod = await import('../services/personal/personalAgent');
    if (isDemoMode && demoRepoRef.current) {
      if (!demoAgentRef.current) {
        demoAgentRef.current = new mod.PersonalAgentController(demoRepoRef.current);
      }
      return demoAgentRef.current;
    }
    if (!realAgentRef.current) {
      realAgentRef.current = new mod.PersonalAgentController(defaultPersonalRepo);
    }
    return realAgentRef.current;
  }, [isDemoMode]);

  const refresh = useCallback(async () => {
    try {
      const snap = await getActiveRepo().loadSnapshot();
      setSnapshot(snap);
      setStorageError(null);
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : '로컬 저장소를 불러오지 못했습니다.');
    } finally {
      setLoaded(true);
    }
  }, [getActiveRepo]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enterDemoMode = useCallback(async () => {
    const memBackend = new MemoryStorageBackend();
    const demoSnap = createDemoStudentSnapshot();
    await memBackend.write(demoSnap);
    demoRepoRef.current = new PersonalAcademicRepository(memBackend);
    demoAgentRef.current = null;
    setIsDemoMode(true);
    setSnapshot(demoSnap);
    setStorageError(null);
  }, []);

  const exitDemoMode = useCallback(async () => {
    demoRepoRef.current = null;
    demoAgentRef.current = null;
    setIsDemoMode(false);
    try {
      const realSnap = await defaultPersonalRepo.loadSnapshot();
      setSnapshot(realSnap);
      setStorageError(null);
    } catch (err) {
      setSnapshot(createEmptySnapshot());
      setStorageError(err instanceof Error ? err.message : '로컬 저장소를 불러오지 못했습니다.');
    }
  }, []);

  const summary = useMemo(
    () => computePersonalAcademicSummary(snapshot.courses, snapshot.profile),
    [snapshot.courses, snapshot.profile]
  );

  const addCourses = useCallback(
    async (inputs: Array<Omit<PersonalCourseRecord, 'id' | 'createdAt' | 'updatedAt'>>) => {
      const res = await getActiveRepo().addCourses(inputs, { skipDuplicates: true });
      setSnapshot(res.snapshot);
      return res;
    },
    [getActiveRepo]
  );

  const updateCourse = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<
          PersonalCourseRecord,
          'academicYear' | 'semester' | 'courseName' | 'credits' | 'grade' | 'courseCategory' | 'gradeStatus'
        >
      >
    ) => {
      const res = await getActiveRepo().updateCourse(id, patch);
      setSnapshot(res.snapshot);
      return res;
    },
    [getActiveRepo]
  );

  const deleteCourse = useCallback(
    async (id: string) => {
      const res = await getActiveRepo().deleteCourse(id);
      setSnapshot(res.snapshot);
      return res;
    },
    [getActiveRepo]
  );

  const updateProfile = useCallback(
    async (patch: Partial<Omit<PersonalAcademicProfile, 'updatedAt'>>) => {
      const next = await getActiveRepo().updateProfile(patch);
      setSnapshot(next);
    },
    [getActiveRepo]
  );

  const setNoticeState = useCallback(
    async (noticeId: string, state: NoticeSubmissionState) => {
      const next = await getActiveRepo().setNoticeState(noticeId, state);
      setSnapshot(next);
    },
    [getActiveRepo]
  );

  const addTimetableEntry = useCallback(
    async (entry: Omit<TimetableEntry, 'id'>) => {
      const res = await getActiveRepo().addTimetableEntry(entry);
      setSnapshot(res.snapshot);
      return res;
    },
    [getActiveRepo]
  );

  const deleteTimetableEntry = useCallback(
    async (id: string) => {
      const next = await getActiveRepo().deleteTimetableEntry(id);
      setSnapshot(next);
    },
    [getActiveRepo]
  );

  const addTask = useCallback(
    async (task: Omit<PersonalTaskItem, 'id' | 'createdAt'>) => {
      const res = await getActiveRepo().addTask(task);
      setSnapshot(res.snapshot);
      return res;
    },
    [getActiveRepo]
  );

  const toggleTask = useCallback(
    async (id: string) => {
      const next = await getActiveRepo().toggleTask(id);
      setSnapshot(next);
    },
    [getActiveRepo]
  );

  const deleteTask = useCallback(
    async (id: string) => {
      const next = await getActiveRepo().deleteTask(id);
      setSnapshot(next);
    },
    [getActiveRepo]
  );

  const clearGradesOnly = useCallback(async () => {
    const next = await getActiveRepo().clearGradesOnly();
    setSnapshot(next);
  }, [getActiveRepo]);

  const clearAllPersonalData = useCallback(async () => {
    const next = await getActiveRepo().clearAllPersonalData();
    setSnapshot(next);
  }, [getActiveRepo]);

  const restoreSnapshot = useCallback(
    async (incoming: PersonalAcademicSnapshot, mode: 'merge' | 'replace') => {
      const next = await getActiveRepo().restoreSnapshot(incoming, mode);
      setSnapshot(next);
    },
    [getActiveRepo]
  );

  const tryHandlePersonalChatTurn = useCallback(
    async (
      conversationId: string,
      query: string,
      scope: AudienceScope
    ): Promise<StructuredAnswer | null> => {
      const agent = await getAgent();
      const ans = await agent.tryHandlePersonalTurn({ conversationId, query, scope });
      if (ans) {
        await refresh();
      }
      return ans;
    },
    [getAgent, refresh]
  );

  const confirmChatMutation = useCallback(
    async (
      conversationId: string,
      scope: AudienceScope,
      mutationId?: string
    ): Promise<StructuredAnswer | null> => {
      try {
        const agent = await getAgent();
        const ans = await agent.confirmPendingMutation(conversationId, scope, mutationId);
        if (ans) {
          await refresh();
        }
        return ans;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '로컬 저장소 쓰기에 실패했습니다.';
        setStorageError(msg);
        throw err;
      }
    },
    [getAgent, refresh]
  );

  const cancelChatMutation = useCallback(
    (
      conversationId: string,
      scope: AudienceScope,
      mutationId?: string
    ): StructuredAnswer | null => {
      const activeAgent = isDemoMode ? demoAgentRef.current : realAgentRef.current;
      return activeAgent?.cancelPendingMutation(conversationId, scope, mutationId) ?? null;
    },
    [isDemoMode]
  );

  const clearChatMutationSession = useCallback(
    (conversationId: string) => {
      realAgentRef.current?.clearSession(conversationId);
      demoAgentRef.current?.clearSession(conversationId);
    },
    []
  );

  return {
    loaded,
    storageError,
    isDemoMode,
    snapshot,
    summary,
    enterDemoMode,
    exitDemoMode,
    addCourses,
    updateCourse,
    deleteCourse,
    updateProfile,
    setNoticeState,
    addTimetableEntry,
    deleteTimetableEntry,
    addTask,
    toggleTask,
    deleteTask,
    clearGradesOnly,
    clearAllPersonalData,
    restoreSnapshot,
    tryHandlePersonalChatTurn,
    confirmChatMutation,
    cancelChatMutation,
    clearChatMutationSession,
  };
}
