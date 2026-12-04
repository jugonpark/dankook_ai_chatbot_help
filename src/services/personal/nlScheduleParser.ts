import type {
  DayOfWeekKo,
  PersonalTaskKind,
  PersonalTaskPriority,
  SemesterTerm,
} from '../../types/personal';

export interface ParsedScheduleCommand {
  domain: 'timetable' | 'task' | 'none';
  action: 'add' | 'update' | 'delete' | 'complete' | 'read_today' | 'read_next' | 'read_all' | 'none';
  // Timetable fields
  courseName?: string;
  dayOfWeek?: DayOfWeekKo;
  startTime?: string;
  endTime?: string;
  room?: string;
  academicYear?: number;
  semester?: SemesterTerm;
  missingExplicitTime?: boolean;
  missingDayOfWeek?: boolean;
  // Task/Exam fields
  title?: string;
  kind?: PersonalTaskKind;
  dueDate?: string; // YYYY-MM-DD resolved against real local today
  priority?: PersonalTaskPriority;
  relativeDateUsed?: string;
  error?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2040 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

export function isValidTimeRange(
  sh: number,
  sm: number,
  eh: number,
  em: number
): { valid: boolean; startTime?: string; endTime?: string; error?: string } {
  if (sh < 0 || sh > 23 || sm < 0 || sm > 59 || eh < 0 || eh > 23 || em < 0 || em > 59) {
    return { valid: false, error: '유효하지 않은 시각입니다 (00:00~23:59 범위로 입력해 주세요).' };
  }
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  if (startMin >= endMin) {
    return { valid: false, error: '종료 시각은 시작 시각보다 늦어야 합니다.' };
  }
  return {
    valid: true,
    startTime: `${pad2(sh)}:${pad2(sm)}`,
    endTime: `${pad2(eh)}:${pad2(em)}`,
  };
}

function extractExplicitTerm(text: string): { academicYear?: number; semester?: SemesterTerm } {
  const yMatch = text.match(/(20\d{2})\s*년?/);
  const academicYear = yMatch ? Number(yMatch[1]) : undefined;
  let semester: SemesterTerm | undefined;
  if (/여름\s*계절(?:학기)?/.test(text)) semester = '여름계절학기';
  else if (/겨울\s*계절(?:학기)?/.test(text)) semester = '겨울계절학기';
  else if (/1\s*학기/.test(text)) semester = '1학기';
  else if (/2\s*학기/.test(text)) semester = '2학기';
  return { academicYear, semester };
}

function resolveDateFromText(
  text: string,
  now: Date
): { iso?: string; relativeLabel?: string; error?: string } {
  const isoMatch = text.match(/(20\d{2})[-./](\d{1,2})[-./](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { error: `유효하지 않은 날짜(${isoMatch[0]})입니다. 올바른 연-월-일을 입력해 주세요.` };
    }
    return { iso: `${y}-${pad2(m)}-${pad2(d)}` };
  }
  const mdMatch = text.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (mdMatch) {
    const y = now.getFullYear();
    const m = Number(mdMatch[1]);
    const d = Number(mdMatch[2]);
    if (!isValidCalendarDate(y, m, d)) {
      return { error: `유효하지 않은 날짜(${mdMatch[0]})입니다. 올바른 월/일을 입력해 주세요.` };
    }
    return { iso: `${y}-${pad2(m)}-${pad2(d)}` };
  }
  if (/오늘/.test(text)) {
    return { iso: formatLocalIsoDate(now), relativeLabel: '오늘' };
  }
  if (/내일/.test(text)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return { iso: formatLocalIsoDate(d), relativeLabel: '내일' };
  }
  if (/모레/.test(text)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 2);
    return { iso: formatLocalIsoDate(d), relativeLabel: '모레' };
  }
  return {};
}

/**
 * Parses natural-language Timetable & Task/Exam commands.
 * - Never converts unverified period numbers (e.g. "1교시") into arbitrary clock times.
 * - Never defaults missing dayOfWeek to Monday.
 * - Rejects impossible calendar dates (e.g. 2026-02-30) and invalid clock ranges (e.g. 25:00, 14:00~13:00).
 * - Preserves explicit academicYear & semester when user specifies them.
 * - Supports add, update, delete, complete, and read intents.
 */
export function parseNaturalLanguageScheduleCommand(
  rawQuery: string,
  now = new Date()
): ParsedScheduleCommand {
  const q = rawQuery.trim();

  // === 1. TIMETABLE READS ===
  if (/오늘\s*(?:시간표|수업)|오늘\s*무슨\s*수업/.test(q)) {
    return { domain: 'timetable', action: 'read_today' };
  }
  if (/다음\s*수업/.test(q)) {
    return { domain: 'timetable', action: 'read_next' };
  }
  if (/(?:내|나의|MY\s*단잇)\s*시간표\s*(?:보여|알려|조회)/.test(q)) {
    return { domain: 'timetable', action: 'read_all' };
  }

  // === 2. TIMETABLE ADD / UPDATE / DELETE ===
  if (
    /시간표/.test(q) ||
    (/수업/.test(q) && /등록|추가|수정|변경|바꿔|삭제|지워/.test(q) && /[월화수목금토]요일?/.test(q))
  ) {
    const dayMatch = q.match(/([월화수목금토])(?:요일)?/);
    const explicitDay = dayMatch ? (dayMatch[1] as DayOfWeekKo) : undefined;
    const term = extractExplicitTerm(q);

    if (/삭제|지워|제거/.test(q)) {
      const name = q
        .replace(/20\d{2}\s*년?/g, '')
        .replace(/(?:여름|겨울)?\s*계절학기|[12]\s*학기/g, '')
        .replace(/[월화수목금토]요일?/g, '')
        .replace(/시간표|수업|삭제.*|지워.*|제거.*|내\s+/g, '')
        .trim();
      return {
        domain: 'timetable',
        action: 'delete',
        dayOfWeek: explicitDay,
        academicYear: term.academicYear,
        semester: term.semester,
        courseName: name || undefined,
      };
    }

    if (/수정|변경|바꿔/.test(q)) {
      const timeRange = q.match(/(\d{1,2}):(\d{2})\s*[~-]\s*(\d{1,2}):(\d{2})/);
      let startTime: string | undefined;
      let endTime: string | undefined;
      if (timeRange) {
        const tv = isValidTimeRange(
          Number(timeRange[1]),
          Number(timeRange[2]),
          Number(timeRange[3]),
          Number(timeRange[4])
        );
        if (!tv.valid) {
          return { domain: 'timetable', action: 'update', error: tv.error };
        }
        startTime = tv.startTime;
        endTime = tv.endTime;
      }
      const roomMatch = q.match(/([가-힣]+관\s*\d{2,4}호?|\d{3,4}호)/);
      const room = roomMatch?.[1];
      const cleanedName = q
        .replace(/20\d{2}\s*년?/g, '')
        .replace(/(?:여름|겨울)?\s*계절학기|[12]\s*학기/g, '')
        .replace(/[월화수목금토]요일?/g, '')
        .replace(timeRange ? timeRange[0] : '', '')
        .replace(room ?? '', '')
        .replace(/강의실(?:을|를)?/g, '')
        .replace(/(?:으로|로)\s*(?:수정|변경|바꿔).*$/g, '')
        .replace(/(?:시간표|수업)\s*(?:수정|변경|바꿔).*$/g, '')
        .replace(/시간표|수업/g, '')
        .trim();

      return {
        domain: 'timetable',
        action: 'update',
        courseName: cleanedName || undefined,
        dayOfWeek: explicitDay,
        startTime,
        endTime,
        room,
        academicYear: term.academicYear,
        semester: term.semester,
      };
    }

    if (/등록|추가|넣어|저장/.test(q)) {
      const timeRange = q.match(/(\d{1,2}):(\d{2})\s*[~-]\s*(\d{1,2}):(\d{2})/);
      const hasPeriodOnly = /\d\s*교시/.test(q) && !timeRange;

      if (!timeRange || hasPeriodOnly) {
        return {
          domain: 'timetable',
          action: 'add',
          dayOfWeek: explicitDay,
          missingExplicitTime: true,
        };
      }

      const tv = isValidTimeRange(
        Number(timeRange[1]),
        Number(timeRange[2]),
        Number(timeRange[3]),
        Number(timeRange[4])
      );
      if (!tv.valid) {
        return { domain: 'timetable', action: 'add', error: tv.error };
      }

      if (!explicitDay) {
        return {
          domain: 'timetable',
          action: 'add',
          startTime: tv.startTime,
          endTime: tv.endTime,
          missingDayOfWeek: true,
        };
      }

      const roomMatch = q.match(/([가-힣]+관\s*\d{2,4}호?|\d{3,4}호)/);
      const room = roomMatch?.[1];

      const cleanedName = q
        .replace(/20\d{2}\s*년?/g, '')
        .replace(/(?:여름|겨울)?\s*계절학기|[12]\s*학기/g, '')
        .replace(/[월화수목금토]요일?/g, '')
        .replace(timeRange[0], '')
        .replace(room ?? '', '')
        .replace(/(?:시간표(?:에)?|수업(?:을)?)\s*(?:등록|추가|넣어|저장).*$/g, '')
        .replace(/(?:등록|추가|넣어|저장).*$/g, '')
        .trim();

      return {
        domain: 'timetable',
        action: 'add',
        academicYear: term.academicYear ?? now.getFullYear(),
        semester: term.semester ?? (now.getMonth() + 1 <= 7 ? '1학기' : '2학기'),
        dayOfWeek: explicitDay,
        startTime: tv.startTime,
        endTime: tv.endTime,
        room,
        courseName: cleanedName || undefined,
      };
    }
  }

  // === 3. TASK / EXAM READS ===
  if (
    /(?:내|나의|미완료|다가오는)\s*(?:과제|시험|개인\s*일정)/.test(q) &&
    /보여|알려|목록|조회|뭐\s*있/.test(q)
  ) {
    return { domain: 'task', action: 'read_all' };
  }

  // === 4. TASK / EXAM COMPLETE / UPDATE / DELETE / ADD ===
  if (/과제|시험|중간고사|기말고사|개인\s*일정/.test(q)) {
    if (/완료\s*(?:처리|체크|했어|해\s*줘|해줘)/.test(q)) {
      const title = q
        .replace(/완료.*$/g, '')
        .replace(/(?:내|나의)\s+/g, '')
        .trim();
      return { domain: 'task', action: 'complete', title };
    }
    if (/삭제|지워|제거/.test(q) && /(?:과제|시험|일정)/.test(q)) {
      const dateRes = resolveDateFromText(q, now);
      if (dateRes.error) {
        return { domain: 'task', action: 'delete', error: dateRes.error };
      }
      const title = q
        .replace(/20\d{2}[-./]\d{1,2}[-./]\d{1,2}/g, '')
        .replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, '')
        .replace(/(?:삭제|지워|제거).*$/g, '')
        .replace(/(?:내|나의)\s+/g, '')
        .trim();
      return { domain: 'task', action: 'delete', title, dueDate: dateRes.iso };
    }
    if (/수정|변경|바꿔|미뤄|연기/.test(q)) {
      const dateRes = resolveDateFromText(q, now);
      if (dateRes.error) {
        return { domain: 'task', action: 'update', error: dateRes.error };
      }
      const title = q
        .replace(/20\d{2}[-./]\d{1,2}[-./]\d{1,2}/g, '')
        .replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, '')
        .replace(/(?:오늘|내일|모레)(?:까지|로|으로)?/g, '')
        .replace(/마감일(?:을|를)?/g, '')
        .replace(/(?:으로|로)\s*(?:수정|변경|바꿔|미뤄|연기).*$/g, '')
        .replace(/(?:수정|변경|바꿔|미뤄|연기).*$/g, '')
        .replace(/^(?:내|나의)\s+/g, '')
        .trim();
      return {
        domain: 'task',
        action: 'update',
        title: title || undefined,
        dueDate: dateRes.iso,
        relativeDateUsed: dateRes.relativeLabel,
      };
    }
    if (/등록|추가|저장|넣어/.test(q)) {
      const dateRes = resolveDateFromText(q, now);
      if (dateRes.error) {
        return { domain: 'task', action: 'add', error: dateRes.error };
      }
      const kind: PersonalTaskKind = /시험|중간고사|기말고사/.test(q)
        ? 'exam'
        : /과제|레포트|리포트/.test(q)
          ? 'assignment'
          : 'personal';
      const priority: PersonalTaskPriority = /중요|급해|높음|시험|중간고사|기말고사/.test(q)
        ? 'high'
        : 'medium';

      const title = q
        .replace(/20\d{2}[-./]\d{1,2}[-./]\d{1,2}/g, '')
        .replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, '')
        .replace(/(?:오늘|내일|모레)(?:까지)?/g, '')
        .replace(/(?:일정(?:으로)?|시험(?:으로)?|과제(?:로)?)?\s*(?:등록|추가|저장|넣어).*$/g, '')
        .replace(/^(?:내|나의)\s+/g, '')
        .trim();

      return {
        domain: 'task',
        action: 'add',
        title: title || (kind === 'exam' ? '시험 일정' : '과제'),
        kind,
        dueDate: dateRes.iso,
        relativeDateUsed: dateRes.relativeLabel,
        priority,
      };
    }
  }

  return { domain: 'none', action: 'none' };
}
