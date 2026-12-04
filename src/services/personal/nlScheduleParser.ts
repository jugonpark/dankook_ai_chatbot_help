import type {
  DayOfWeekKo,
  PersonalTaskKind,
  PersonalTaskPriority,
  SemesterTerm,
} from '../../types/personal';

export interface ParsedScheduleCommand {
  domain: 'timetable' | 'task' | 'none';
  action: 'add' | 'delete' | 'complete' | 'read_today' | 'read_next' | 'read_all' | 'none';
  // Timetable fields
  courseName?: string;
  dayOfWeek?: DayOfWeekKo;
  startTime?: string;
  endTime?: string;
  room?: string;
  academicYear?: number;
  semester?: SemesterTerm;
  missingExplicitTime?: boolean;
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

function resolveDateFromText(text: string, now: Date): { iso?: string; relativeLabel?: string } {
  const isoMatch = text.match(/(20\d{2})[-./](\d{1,2})[-./](\d{1,2})/);
  if (isoMatch) {
    return { iso: `${isoMatch[1]}-${pad2(Number(isoMatch[2]))}-${pad2(Number(isoMatch[3]))}` };
  }
  const mdMatch = text.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (mdMatch) {
    return { iso: `${now.getFullYear()}-${pad2(Number(mdMatch[1]))}-${pad2(Number(mdMatch[2]))}` };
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
 * - Never converts unverified period numbers (e.g. "1교시") into arbitrary clock times;
 *   sets `missingExplicitTime: true` so the assistant asks for explicit HH:MM times.
 * - Resolves relative dates ("오늘", "내일", "모레") using the user's real local clock.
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

  // === 2. TIMETABLE ADD / DELETE ===
  if (/시간표/.test(q) || (/수업/.test(q) && /등록|추가|삭제|지워/.test(q) && /[월화수목금토]요일?/.test(q))) {
    if (/삭제|지워|제거/.test(q)) {
      const name = q
        .replace(/[월화수목금토]요일?/g, '')
        .replace(/시간표|수업|삭제.*|지워.*|제거.*|내\s+/g, '')
        .trim();
      return { domain: 'timetable', action: 'delete', courseName: name || undefined };
    }

    if (/등록|추가|넣어|저장/.test(q)) {
      const dayMatch = q.match(/([월화수목금토])(?:요일)?/);
      const timeRange = q.match(/(\d{1,2}):(\d{2})\s*[~-]\s*(\d{1,2}):(\d{2})/);
      const hasPeriodOnly = /\d\s*교시/.test(q) && !timeRange;

      if (!timeRange || hasPeriodOnly) {
        return {
          domain: 'timetable',
          action: 'add',
          dayOfWeek: dayMatch ? (dayMatch[1] as DayOfWeekKo) : undefined,
          missingExplicitTime: true,
        };
      }

      const startTime = `${pad2(Number(timeRange[1]))}:${timeRange[2]}`;
      const endTime = `${pad2(Number(timeRange[3]))}:${timeRange[4]}`;
      const roomMatch = q.match(/([가-힣]+관\s*\d{2,4}호?|\d{3,4}호)/);
      const room = roomMatch?.[1];

      const cleanedName = q
        .replace(/20\d{2}\s*년?\s*[12]학기/g, '')
        .replace(/[월화수목금토]요일?/g, '')
        .replace(timeRange[0], '')
        .replace(room ?? '', '')
        .replace(/(?:시간표(?:에)?|수업(?:을)?)\s*(?:등록|추가|넣어|저장).*$/g, '')
        .replace(/(?:등록|추가|넣어|저장).*$/g, '')
        .trim();

      return {
        domain: 'timetable',
        action: 'add',
        academicYear: now.getFullYear(),
        semester: now.getMonth() + 1 <= 7 ? '1학기' : '2학기',
        dayOfWeek: dayMatch ? (dayMatch[1] as DayOfWeekKo) : '월',
        startTime,
        endTime,
        room,
        courseName: cleanedName || undefined,
      };
    }
  }

  // === 3. TASK / EXAM READS ===
  if (/(?:내|나의|미완료|다가오는)\s*(?:과제|시험|개인\s*일정)/.test(q) && /보여|알려|목록|조회|뭐\s*있/.test(q)) {
    return { domain: 'task', action: 'read_all' };
  }

  // === 4. TASK / EXAM COMPLETE / DELETE / ADD ===
  if (/과제|시험|중간고사|기말고사|개인\s*일정/.test(q)) {
    if (/완료\s*(?:처리|체크|했어|해\s*줘|해줘)/.test(q)) {
      const title = q
        .replace(/완료.*$/g, '')
        .replace(/(?:내|나의)\s+/g, '')
        .trim();
      return { domain: 'task', action: 'complete', title };
    }
    if (/삭제|지워|제거/.test(q) && /(?:과제|시험|일정)/.test(q)) {
      const title = q
        .replace(/(?:삭제|지워|제거).*$/g, '')
        .replace(/(?:내|나의)\s+/g, '')
        .trim();
      return { domain: 'task', action: 'delete', title };
    }
    if (/등록|추가|저장|넣어/.test(q)) {
      const dateRes = resolveDateFromText(q, now);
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
