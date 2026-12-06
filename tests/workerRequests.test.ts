import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestFromWorker, rejectWorkerRequests } from '../src/services/workerRequests';
describe('Worker requests settle after timeout, cancellation or worker failure', () => {
  afterEach(() => vi.useRealTimers());
  it('times out a silent worker and removes pending work', async () => {
    vi.useFakeTimers();
    const pending=new Map();
    const result=requestFromWorker({postMessage:()=>{}}, pending, {requestId:'x'}, 50);
    const rejected=expect(result).rejects.toThrow(/시간/);
    await vi.advanceTimersByTimeAsync(50);
    await rejected;
    expect(pending.size).toBe(0);
  });
  it('rejects all pending requests on a worker error', async () => {
    const pending=new Map();
    const result=requestFromWorker({postMessage:()=>{}},pending,{requestId:'x'},1000);
    const rejected=expect(result).rejects.toThrow('WORKER_FAILED');
    rejectWorkerRequests(pending,new Error('WORKER_FAILED'));
    await rejected;
    expect(pending.size).toBe(0);
  });
});
