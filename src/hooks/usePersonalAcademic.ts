import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computePersonalAcademicSummary } from '../services/personal/academicMetrics';
import type { PersonalAgentController } from '../services/personal/personalAgent';
import {
  createEmptySnapshot,
  defaultPersonalRepo,
} from '../services/personal/personalDb';
import type {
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
  const agentRef = useRef<PersonalAgentController | null>(null);

  const getAgent = useCallback(async (): Promise<PersonalAgentController> => {
    if (!agentRef.current) {
      const mod = await import('../services/personal/personalAgent');
      agentRef.current = new mod.PersonalAgentController(defaultPersonalRepo);
    }
    return agentRef.current;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const snap = await defaultPersonalRepo.loadSnapshot();
      setSnapshot(snap);
      setStorageError(null);
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : '로컬 저장소를 불러오지 못했습니다.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const summary = useMemo(
    () => computePersonalAcademicSummary(snapshot.courses, snapshot.profile),
    [snapshot.courses, snapshot.profile]
  );

  const addCourses = useCallback(
    async (inputs: Array<Omit<PersonalCourseRecord, 'id' | 'createdAt' | 'updatedAt'>>) => {
      const res = await defaultPersonalRepo.addCourses(inputs, { skipDuplicates: true });
      setSnapshot(res.snapshot);
      return res;
    },
    []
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
      const res = await defaultPersonalRepo.updateCourse(id, patch);
      setSnapshot(res.snapshot);
      return res;
    },
    []
  );

  const deleteCourse = useCallback(async (id: string) => {
    const res = await defaultPersonalRepo.deleteCourse(id);
    setSnapshot(res.snapshot);
    return res;
  }, []);

  const updateProfile = useCallback(
    async (patch: Partial<Omit<PersonalAcademicProfile, 'updatedAt'>>) => {
      const next = await defaultPersonalRepo.updateProfile(patch);
      setSnapshot(next);
    },
    []
  );

  const addTimetableEntry = useCallback(async (entry: Omit<TimetableEntry, 'id'>) => {
    const res = await defaultPersonalRepo.addTimetableEntry(entry);
    setSnapshot(res.snapshot);
    return res;
  }, []);

  const deleteTimetableEntry = useCallback(async (id: string) => {
    const next = await defaultPersonalRepo.deleteTimetableEntry(id);
    setSnapshot(next);
  }, []);

  const addTask = useCallback(async (task: Omit<PersonalTaskItem, 'id' | 'createdAt'>) => {
    const res = await defaultPersonalRepo.addTask(task);
    setSnapshot(res.snapshot);
    return res;
  }, []);

  const toggleTask = useCallback(async (id: string) => {
    const next = await defaultPersonalRepo.toggleTask(id);
    setSnapshot(next);
  }, []);

  const deleteTask = useCallback(async (id: string) => {
    const next = await defaultPersonalRepo.deleteTask(id);
    setSnapshot(next);
  }, []);

  const clearGradesOnly = useCallback(async () => {
    const next = await defaultPersonalRepo.clearGradesOnly();
    setSnapshot(next);
  }, []);

  const clearAllPersonalData = useCallback(async () => {
    const next = await defaultPersonalRepo.clearAllPersonalData();
    setSnapshot(next);
  }, []);

  const restoreSnapshot = useCallback(
    async (incoming: PersonalAcademicSnapshot, mode: 'merge' | 'replace') => {
      const next = await defaultPersonalRepo.restoreSnapshot(incoming, mode);
      setSnapshot(next);
    },
    []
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
        const ans = await agent.confirmPendingMutation(
          conversationId,
          scope,
          mutationId
        );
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
      return agentRef.current?.cancelPendingMutation(conversationId, scope, mutationId) ?? null;
    },
    []
  );

  const clearChatMutationSession = useCallback((conversationId: string) => {
    agentRef.current?.clearSession(conversationId);
  }, []);

  return {
    loaded,
    storageError,
    snapshot,
    summary,
    addCourses,
    updateCourse,
    deleteCourse,
    updateProfile,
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
