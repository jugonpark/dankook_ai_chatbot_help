export interface PendingWorkerRequest<T> {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

export function requestFromWorker<T, M extends { requestId: string }>(
  worker: Pick<Worker, 'postMessage'>,
  pending: Map<string, PendingWorkerRequest<T>>,
  message: M,
  timeoutMs: number,
  onTimeout?: () => void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const finish = () => { clearTimeout(timer); pending.delete(message.requestId); };
    const timer = setTimeout(() => {
      pending.get(message.requestId)?.reject(new Error('처리 시간이 초과되었습니다. 다시 시도해 주세요.'));
      onTimeout?.();
    }, timeoutMs);
    pending.set(message.requestId, {
      resolve: value => { finish(); resolve(value); },
      reject: error => { finish(); reject(error); },
    });
    try { worker.postMessage(message); }
    catch (error) { pending.get(message.requestId)?.reject(error instanceof Error ? error : new Error(String(error))); }
  });
}

export function rejectWorkerRequests<T>(pending: Map<string, PendingWorkerRequest<T>>, error: Error): void {
  for (const request of [...pending.values()]) request.reject(error);
  pending.clear();
}

/** Cancelling work preserves completed memory; resetting deliberately removes it. */
export function cancelConversationRequests<T>(
  worker: Pick<Worker, 'postMessage'> | null,
  pending: Map<string, PendingWorkerRequest<T>>,
  sessions: Map<string, string | undefined>,
  conversationId: string,
  reset = false,
  history?: import('../types/conversation').ConversationHistoryMessage[]
): void {
  for (const [id, session] of sessions) {
    if (session === conversationId) {
      pending.get(id)?.reject(new Error('검색이 취소되었습니다.'));
      sessions.delete(id);
    }
  }
  worker?.postMessage({type:reset ? 'RESET_CONVERSATION' : 'CANCEL_PENDING_TURN', conversationId, history});
}
