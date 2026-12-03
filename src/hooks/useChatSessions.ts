import { useCallback, useState } from 'react';
import type { ChatMessage } from '../types/regulation';

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  pinned?: boolean;
  messages: ChatMessage[];
}

const SESSIONS_KEY = 'dku-rule-finder:chat-sessions';
const MAX_SESSIONS = 20;

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSessions(sessions: ChatSession[]): void {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.slice(0, MAX_SESSIONS)));
  } catch {
    // Ignore storage quota errors
  }
}

export function useChatSessions() {
  const [sessions, setSessions] = useState<ChatSession[]>(loadSessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  const startNewChat = useCallback(() => {
    setActiveSessionId(null);
  }, []);

  const selectSession = useCallback((id: string) => {
    setActiveSessionId(id);
  }, []);

  const appendMessages = useCallback(
    (sessionId: string | null, newMsgs: ChatMessage[]): string => {
      const targetId = sessionId ?? `chat-${Date.now()}`;
      setSessions((prev) => {
        const existing = prev.find((s) => s.id === targetId);
        let next: ChatSession[];
        if (existing) {
          const updated: ChatSession = {
            ...existing,
            updatedAt: Date.now(),
            messages: [...existing.messages, ...newMsgs],
          };
          next = [updated, ...prev.filter((s) => s.id !== targetId)];
        } else {
          const firstUserText = newMsgs.find((m) => m.role === 'user')?.text ?? '새 대화';
          const title =
            firstUserText.length > 28 ? `${firstUserText.slice(0, 28)}…` : firstUserText;
          const created: ChatSession = {
            id: targetId,
            title,
            updatedAt: Date.now(),
            messages: newMsgs,
          };
          next = [created, ...prev];
        }
        saveSessions(next);
        return next.slice(0, MAX_SESSIONS);
      });
      setActiveSessionId(targetId);
      return targetId;
    },
    []
  );

  const deleteSession = useCallback(
    (id: string) => {
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        saveSessions(next);
        return next;
      });
      if (activeSessionId === id) {
        setActiveSessionId(null);
      }
    },
    [activeSessionId]
  );

  const togglePinSession = useCallback((id: string) => {
    setSessions((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s));
      saveSessions(next);
      return next;
    });
  }, []);

  const renameSession = useCallback((id: string, newTitle: string) => {
    const clean = newTitle.trim();
    if (!clean) return;
    setSessions((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, title: clean.slice(0, 40) } : s));
      saveSessions(next);
      return next;
    });
  }, []);

  const clearAllSessions = useCallback(() => {
    setSessions([]);
    setActiveSessionId(null);
    saveSessions([]);
  }, []);

  return {
    sessions,
    activeSession,
    activeSessionId,
    startNewChat,
    selectSession,
    appendMessages,
    deleteSession,
    togglePinSession,
    renameSession,
    clearAllSessions,
  };
}
