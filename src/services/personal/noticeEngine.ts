import type { NoticeSubmissionState, PersonalAcademicProfile } from '../../types/personal';

export type NoticeActionStatus =
  | '해야 할 일'
  | '확인 필요'
  | '완료'
  | '해당 없음'
  | '선택 신청'
  | '마감';

export interface VerifiedDepartmentNotice {
  id: string;
  campusScope: 'jukjeon' | 'both';
  department: string;
  title: string;
  shortTitle: string;
  startKstIso: string; // YYYY-MM-DDTHH:MM+09:00
  endKstIso: string; // YYYY-MM-DDTHH:MM+09:00
  deadlineIso: string; // YYYY-MM-DD (Asia/Seoul)
  deadlineLabel: string;
  sourceUrl: string;
  sourceUrlScope: 'direct_post' | 'board_list';
  verifiedAt: string;
  submissionPath: string;
  summary: string;
  exclusions: string[];
  caveats: string[];
  supportsSubmissionToggle: boolean;
}

export type NoticeWindowStatus = 'open' | 'expired' | 'not_started';

export function getNoticeWindowStatus(notice: VerifiedDepartmentNotice, now = Date.now()): NoticeWindowStatus {
  if (now < Date.parse(notice.startKstIso)) return 'not_started';
  return now > Date.parse(notice.endKstIso) ? 'expired' : 'open';
}

/** Policy-only evidence excludes semester-specific eligibility, deadlines and submission steps. */
export function buildNoticeEvidence(notice: VerifiedDepartmentNotice, policyOnly = false, now = Date.now()) {
  const status = getNoticeWindowStatus(notice, now);
  const onlyPolicy = policyOnly || status !== 'open';
  const periodStatus = status === 'expired' ? '신청이 마감된 과거 공지' : status === 'not_started' ? '신청 시작 전 공지' : '학점 처리 원칙만 선별한 공지';
  const policy = notice.caveats.find(c => /취득학점.*부여되지|Pass.*학점/i.test(c)) ?? '';
  return onlyPolicy
    ? {
        policyOnly: true,
        text: `${periodStatus}${policy ? `에서 확인된 학점 처리 원칙: ${policy}` : '입니다.'} 최신 신청 일정·자격·신청 경로는 확인되지 않았습니다.`,
        conditions: [] as string[],
        exceptions: ['과거 공지의 학점 처리 원칙이며 최신 신청 일정과 자격은 별도 확인이 필요합니다.'],
        revisionLabel: `${periodStatus}의 학점 원칙 / 검수 ${notice.verifiedAt}`,
      }
    : {
        policyOnly: false,
        text: `${notice.title}. ${notice.summary} 제출경로: ${notice.submissionPath}. 기간: ${notice.deadlineLabel}. 주의: ${notice.caveats.join(' ')} 제외: ${notice.exclusions.join(' ')}`,
        conditions: [`기간: ${notice.deadlineLabel}`, `경로: ${notice.submissionPath}`],
        exceptions: notice.exclusions,
        revisionLabel: `검수 ${notice.verifiedAt} / 마감 ${notice.deadlineIso}`,
      };
}

export interface EvaluatedNoticeAction {
  notice: VerifiedDepartmentNotice;
  status: NoticeActionStatus;
  headline: string;
  nextAction: string;
  reason: string;
  dDayLabel: string;
  isExpired: boolean;
  isBeforeStart: boolean;
  canRegisterDeadline: boolean;
  submissionState: NoticeSubmissionState;
}

/**
 * Directly verified official department notices (MVP: 2 EEE notices).
 * Explicitly NOT live automatic crawling of all university notices.
 */
export const VERIFIED_DEPARTMENT_NOTICES: VerifiedDepartmentNotice[] = [
  {
    id: 'notice-eee-abeek-waiver',
    campusScope: 'jukjeon',
    department: '전자전기공학과',
    title: '공학인증종료에 따른 공학인증 포기서 제출 안내',
    shortTitle: '공학인증 포기서 제출',
    startKstIso: '2026-11-19T00:00:00+09:00',
    endKstIso: '2026-12-11T23:59:59+09:00',
    deadlineIso: '2026-12-11',
    deadlineLabel: '2026.11.19(목) ~ 12.11(금)',
    sourceUrl:
      'https://cms.dankook.ac.kr/web/eee/-51?_dku_bbs_web_BbsPortlet_action=view_message&_dku_bbs_web_BbsPortlet_bbsMessageId=188910&p_p_id=dku_bbs_web_BbsPortlet&p_p_lifecycle=0',
    sourceUrlScope: 'direct_post',
    verifiedAt: '2026-12-05',
    submissionPath:
      '죽전캠퍼스 제2공학관 215호 앞 복도 책상 양식 작성 후 작성 예시 종이 뒤에 두고 더블클립으로 고정해 제출 박스 제출 (방문 불가한 군입대·휴학생만 12250849a@dankook.ac.kr 메일 제출 가능; 방문 가능 시 메일 미처리)',
    summary:
      '전자전기공학과 공학인증 종료(2024.08.31)에 따라 이전에 포기서를 제출하지 않은 일반교육과정 전환 대상 재학생이 제출합니다.',
    exclusions: [
      '이전에 이미 공학인증 포기서를 제출한 학생',
      '융합반도체공학과 / 융합반도체전공 학생',
      '편입생 및 전과생 (원래 일반교육과정)',
      '25학번·26학번 전자전기공학과 학생',
    ],
    caveats: [
      '제출 여부 확인을 위한 전화 문의(031-8005-3601)는 받지 않습니다.',
      '이전 제출 여부가 기억나지 않으면 다시 작성해 박스에 재제출하면 학과사무실에서 일괄 확인 후 처리합니다.',
    ],
    supportsSubmissionToggle: true,
  },
  {
    id: 'notice-eee-english-exemption',
    campusScope: 'both',
    department: '전자전기공학과',
    title: '2027년 2월 졸업예정자 공통교양 영어교과 면제 신청 안내',
    shortTitle: '영어교과 면제 신청 (2027.02 졸업예정)',
    startKstIso: '2026-12-04T10:00:00+09:00',
    endKstIso: '2026-12-11T23:59:59+09:00',
    deadlineIso: '2026-12-11',
    deadlineLabel: '2026.12.04(금) 10:00 ~ 12.11(금) 23:59 (KST)',
    sourceUrl: 'https://cms.dankook.ac.kr/web/eee/-51',
    sourceUrlScope: 'board_list',
    verifiedAt: '2026-12-05',
    submissionPath:
      '① 웹정보 > 학사정보 > 성적관리 > 공인영어 입력 및 조회 → ② 성적인정서·성적표 원본 소속대학 교학행정팀 승인 → ③ 영어교과면제신청 (2026.12.18 이내 반영 예정)',
    summary:
      '2027년 2월 졸업예정자 중 유효기간(응시일 2년 이내) 공인영어성적 기준(TOEIC 850+, iBT 99+, NEW TEPS 338+, TOEIC Speaking IH+, TEPS Speaking 62+, OPIc IM3+, G-TELP Lv.2 83+) 충족 시 대학영어 1·2 면제를 신청할 수 있습니다.',
    exclusions: [
      '2027년 2월 졸업예정자가 아닌 학생',
      '조기졸업자 및 휴학생',
      '문과대학 영미인문학과, 프리무스국제대학 영어트랙학과, 외국어대학 영어과',
      '이미 해당 영어교과 성적을 취득한 경우 (F 학점은 신청 가능하나 기존 F는 삭제되지 않음)',
    ],
    caveats: [
      '면제 승인 과목은 Pass(P)로만 인정되며 일반 취득학점은 부여되지 않습니다. 부족한 졸업학점은 다른 교과로 대체 이수해야 합니다.',
      '면제 신청 과목은 수강신청하지 않아야 하며, 기수강신청 시 정정기간에 취소 후 신청해야 합니다.',
      '개별 게시글 직접 URL이 미확인되어 전자전기공학과 공지사항 게시판(-51)으로 연결합니다.',
    ],
    supportsSubmissionToggle: true,
  },
];

/** Extracts Asia/Seoul (KST) YYYY-MM-DD date string regardless of browser local timezone */
export function getKstDateString(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? String(now.getFullYear());
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function computeKstWindow(
  notice: VerifiedDepartmentNotice,
  now: Date
): { isBeforeStart: boolean; isExpired: boolean; dDayLabel: string } {
  const nowMs = now.getTime();
  const startMs = Date.parse(notice.startKstIso);
  const endMs = Date.parse(notice.endKstIso);
  const isBeforeStart = nowMs < startMs;
  const isExpired = nowMs > endMs;

  const todayKst = getKstDateString(now);
  const a = Date.parse(`${todayKst}T00:00:00+09:00`);
  const b = Date.parse(`${notice.deadlineIso}T00:00:00+09:00`);
  const diffDays = Math.round((b - a) / (1000 * 60 * 60 * 24));

  let dDayLabel: string;
  if (isExpired) {
    dDayLabel = diffDays < 0 ? `마감 (D+${Math.abs(diffDays)})` : '마감';
  } else if (diffDays === 0) {
    dDayLabel = 'D-Day (KST)';
  } else if (diffDays > 0) {
    dDayLabel = `D-${diffDays}`;
  } else {
    dDayLabel = '마감';
  }

  return { isBeforeStart, isExpired, dDayLabel };
}

/**
 * Evaluates a verified official notice against the student's tri-state profile & submission state.
 * - Uses Asia/Seoul (KST) start & end timestamps.
 * - NEVER fabricates missing profile fields (campus, department, admissionYear, transfer/changeMajor, englishCourseStatus).
 * - Distinguishes 신청/제출 완료 ('submitted') vs 승인·반영 완료 ('approved').
 */
export function evaluateNoticeForStudent(
  notice: VerifiedDepartmentNotice,
  profile: PersonalAcademicProfile,
  submissionState: NoticeSubmissionState = 'unknown',
  now = new Date()
): EvaluatedNoticeAction {
  const { isBeforeStart, isExpired, dDayLabel } = computeKstWindow(notice, now);

  if (submissionState === 'approved') {
    return {
      notice,
      status: '완료',
      headline: '승인 · 반영 완료로 표시됨',
      nextAction:
        notice.id === 'notice-eee-english-exemption'
          ? '웹정보 > 자가진단시뮬레이션에서 P 반영 및 대체 이수 학점 계획을 최종 확인하세요.'
          : '공학인증 포기서 처리가 완료되었습니다.',
      reason: '사용자가 최종 승인·반영 완료로 표시했습니다.',
      dDayLabel,
      isExpired,
      isBeforeStart,
      canRegisterDeadline: false,
      submissionState,
    };
  }

  if (submissionState === 'submitted') {
    if (notice.id === 'notice-eee-english-exemption') {
      return {
        notice,
        status: '확인 필요',
        headline: '신청 접수 완료 — 승인·P 반영 여부 확인 필요',
        nextAction:
          '2026.12.18(금) 이내 웹정보 > 자가진단시뮬레이션에서 P 승인 반영을 확인하세요 (제출과 승인 완료는 별개이며 취득학점은 부여되지 않습니다).',
        reason: '신청은 완료했으나 최종 승인·성적 반영 확인 단계가 남아 있습니다.',
        dDayLabel,
        isExpired,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }
    return {
      notice,
      status: '완료',
      headline: '이미 포기서 제출 완료로 표시됨',
      nextAction: '이전에 포기서를 제출했다면 추가 제출이 불필요합니다.',
      reason: '사용자가 제출 완료 상태로 표시했습니다.',
      dDayLabel,
      isExpired,
      isBeforeStart,
      canRegisterDeadline: false,
      submissionState,
    };
  }

  if (isExpired) {
    return {
      notice,
      status: '마감',
      headline: `공식 기한(${notice.deadlineLabel}) 마감`,
      nextAction: '공식 마감 시각(KST)이 지났습니다. 예외 처리 가능 여부는 소속 학과·교학행정팀 공지를 확인하세요.',
      reason: `Asia/Seoul 기준 마감 시각(${notice.endKstIso})이 경과했습니다.`,
      dDayLabel,
      isExpired: true,
      isBeforeStart: false,
      canRegisterDeadline: false,
      submissionState,
    };
  }

  // === NOTICE 1: 공학인증 포기서 (죽전캠퍼스 전자전기공학과) ===
  if (notice.id === 'notice-eee-abeek-waiver') {
    if (profile.campus === 'cheonan') {
      return {
        notice,
        status: '해당 없음',
        headline: '천안캠퍼스 — 죽전 전자전기공학과 공지 대상 아님',
        nextAction: '본인 소속 캠퍼스·학과 공지사항을 확인하세요.',
        reason: '이 공지는 죽전캠퍼스 전자전기공학과(제2공학관 215호) 대상입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    const dept = (profile.department ?? '').trim();
    if (!dept) {
      return {
        notice,
        status: '확인 필요',
        headline: '학과 정보 미입력 — 전자전기공학과 해당 여부 확인 필요',
        nextAction:
          'MY 단잇 학적 프로필에서 캠퍼스·학과·입학연도·편입/전과 여부를 입력하면 정확한 제출 필요 여부를 판정해 드립니다.',
        reason: '학과가 미입력 상태이므로 대상 여부를 임의로 가정하지 않았습니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (/융합반도체/.test(dept) || !/전자전기/.test(dept)) {
      return {
        notice,
        status: '해당 없음',
        headline: `${dept} 소속 — 공학인증 포기서 제출 대상 아님`,
        nextAction: '추가 제출이 필요하지 않습니다.',
        reason: `공지 대상은 죽전 전자전기공학과(24학번 이전)이며, ${dept}은 제외 대상입니다.`,
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    if (profile.isTransferOrChangeMajor === true) {
      return {
        notice,
        status: '해당 없음',
        headline: '편입·전과생 — 일반교육과정 적용으로 제출 불필요',
        nextAction: '추가 제출이 필요하지 않습니다.',
        reason: '공지 기준 편입생·전과생은 원래 일반교육과정으로 포기서 제출 제외 대상입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    if (profile.admissionYear !== null && profile.admissionYear !== undefined && profile.admissionYear >= 2025) {
      return {
        notice,
        status: '해당 없음',
        headline: `${profile.admissionYear}학번 — 공학인증 종료 이후 입학으로 제출 불필요`,
        nextAction: '추가 제출이 필요하지 않습니다.',
        reason: '25학번·26학번 전자전기공학과 학생은 포기서 제출 불필요 대상입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    // Strict tri-state checks: never confirm '해야 할 일' if admissionYear OR isTransferOrChangeMajor is missing!
    if (profile.admissionYear === null || profile.admissionYear === undefined) {
      return {
        notice,
        status: '확인 필요',
        headline: '입학연도(학번) 미입력 — 24학번 이전 여부 확인 필요',
        nextAction: 'MY 단잇에서 입학연도를 입력해 주세요. 24학번 이전이고 미제출이라면 12.11(금)까지 제출 대상입니다.',
        reason: '입학연도가 미입력되어 25·26학번 제외 조건을 자동 판정할 수 없습니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (profile.isTransferOrChangeMajor === null || profile.isTransferOrChangeMajor === undefined) {
      return {
        notice,
        status: '확인 필요',
        headline: '편입·전과 여부 미입력 — 제외 대상 해당 여부 확인 필요',
        nextAction:
          '편입·전과생은 제출 불필요 대상입니다. MY 단잇 학적 프로필에서 편입·전과 여부(예/아니요)를 선택해 주세요.',
        reason: '편입·전과 여부가 미입력 상태이므로 제출 대상을 임의로 확정하지 않았습니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (isBeforeStart) {
      return {
        notice,
        status: '확인 필요',
        headline: `제출 기간 시작 전 (${notice.deadlineLabel})`,
        nextAction: '제출 시작일(2026.11.19) 이후 제2공학관 215호 앞 제출 박스에 제출하세요.',
        reason: '아직 공식 제출 시작 시각 전입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart: true,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    // Confirmed EEE <= 2024 non-transfer student -> branch on submissionState!
    if (submissionState === 'not_submitted') {
      return {
        notice,
        status: '해야 할 일',
        headline: `${notice.deadlineLabel} 공학인증 포기서 제출 필요 (${dDayLabel})`,
        nextAction:
          profile.isOnLeave === true
            ? '휴학·군입대 등 방문이 어려운 경우에만 12250849a@dankook.ac.kr로 학번·성명·연락처·대리서명 동의 여부를 보내 처리하세요.'
            : '제2공학관 215호 앞 복도 책상에서 포기서를 작성해 예시 종이 뒤에 더블클립으로 고정한 뒤 제출 박스에 넣으세요 (방문 가능 시 메일 제출 미처리).',
        reason: `죽전 전자전기공학과 ${profile.admissionYear}학번(비편입·비전과) 미제출 상태입니다.`,
        dDayLabel,
        isExpired: false,
        isBeforeStart: false,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    // submissionState === 'unknown' ("기억 안 남") -> OFFICIAL re-submission rule (NO phone confirmation!)
    return {
      notice,
      status: '확인 필요',
      headline: '이전 제출 여부 불확실 — 전화 확인 불가 · 재제출 권장',
      nextAction:
        '공식 공지상 제출 여부 확인을 위한 전화 문의(031-8005-3601)는 받지 않습니다. 불확실하다면 2026.12.11(금)까지 제2공학관 215호 앞 박스에 다시 제출하시면 학과사무실에서 일괄 확인 후 처리합니다.',
      reason: `전자전기공학과 ${profile.admissionYear}학번이며 이전 제출 여부가 미확인 상태입니다.`,
      dDayLabel,
      isExpired: false,
      isBeforeStart: false,
      canRegisterDeadline: true,
      submissionState,
    };
  }

  // === NOTICE 2: 2027년 2월 졸업예정자 공통교양 영어교과 면제 신청 ===
  if (notice.id === 'notice-eee-english-exemption') {
    const dept = (profile.department ?? '').trim();
    if (/영미인문|영어트랙|영어과/.test(dept)) {
      return {
        notice,
        status: '해당 없음',
        headline: `${dept} — 영어교과 면제 신청 제외 학과`,
        nextAction: '공지 기준 제외 학과이므로 신청 대상이 아닙니다.',
        reason: '문과대학 영미인문학과·프리무스국제대학 영어트랙학과·외국어대학 영어과는 제외 대상입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    if (profile.isEarlyGraduation === true || profile.isOnLeave === true) {
      return {
        notice,
        status: '해당 없음',
        headline: profile.isEarlyGraduation ? '조기졸업자 신청 불가' : '휴학생 신청 불가',
        nextAction: '공지 기준 조기졸업자 및 휴학생은 신청 대상이 아닙니다.',
        reason: '공지 제외 조건(조기졸업자·휴학생 신청 불가)에 해당합니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    if (profile.englishCourseStatus === 'passed') {
      return {
        notice,
        status: '해당 없음',
        headline: '영어교과 기이수(성적 취득) — 면제 신청 불가',
        nextAction: '이미 성적을 취득한 영어교과는 면제 신청 대상이 아닙니다.',
        reason: '공지 기준 기취득 성적이 있는 교과는 면제 신청이 불가합니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    if (!profile.expectedGraduationTerm) {
      return {
        notice,
        status: '확인 필요',
        headline: '졸업예정 시기 미입력 — 2027년 2월 졸업예정자 여부 확인 필요',
        nextAction:
          'MY 단잇 학적 프로필에서 졸업예정 시기와 영어교과 이수 여부를 입력해 주세요. 2027.02 졸업예정자라면 12.11(금) 23:59까지 신청 가능합니다.',
        reason: '졸업예정 시기가 미입력 상태이므로 대상 여부를 임의로 확정하지 않았습니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (profile.expectedGraduationTerm !== '2027-02') {
      return {
        notice,
        status: '해당 없음',
        headline: `졸업예정(${profile.expectedGraduationTerm}) — 이번 2027.02 졸업예정자 공지 대상 아님`,
        nextAction: '본인의 졸업예정 학기에 게시되는 영어교과 면제 공지를 확인하세요.',
        reason: '이번 공지는 2027년 2월 졸업예정자 전용입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    if (profile.englishCourseStatus === null || profile.englishCourseStatus === undefined) {
      return {
        notice,
        status: '확인 필요',
        headline: '영어교과 기존 이수 여부 미입력 — 기취득 여부 확인 필요',
        nextAction:
          '기취득 영어교과는 신청 불가(F 학점은 신청 가능하나 기존 F 유지)입니다. MY 단잇 프로필에서 영어교과 이수 상태를 선택해 주세요.',
        reason: '영어교과 기존 이수 여부가 미입력 상태입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (isBeforeStart) {
      return {
        notice,
        status: '확인 필요',
        headline: `신청 시작 전 (${notice.deadlineLabel})`,
        nextAction: '2026.12.04(금) 10:00(KST) 신청 시작 후 포털 웹정보에서 신청하세요.',
        reason: '아직 공식 신청 시작 시각 전입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart: true,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (profile.hasQualifyingEnglishScore === true) {
      const fWarn =
        profile.englishCourseStatus === 'failed_f'
          ? ' (주의: F 학점 과목은 신청 가능하나 면제 승인 후에도 기존 F 성적은 삭제되지 않습니다.)'
          : '';
      return {
        notice,
        status: '선택 신청',
        headline: `2027.02 졸업예정 · 공인영어 기준 충족 (${dDayLabel})`,
        nextAction: `웹정보 > 성적관리에서 ① 공인영어 입력 → ② 교학행정팀 승인 → ③ 영어교과면제신청 진행. 면제 승인 시 Pass(P)만 인정되며 일반 취득학점은 부여되지 않으므로 부족한 졸업학점은 다른 교과로 대체 이수해야 합니다.${fWarn}`,
        reason: '2027년 2월 졸업예정자이며 유효 공인영어 기준 충족·신청 가능 상태입니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart: false,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (profile.hasQualifyingEnglishScore === false) {
      return {
        notice,
        status: '해당 없음',
        headline: '공인영어 기준 미충족 — 면제 신청 대상 아님',
        nextAction: '대학영어 교과 이수 또는 유효기간(2년) 내 기준 성적 취득 후 차기 공지를 확인하세요.',
        reason: '공인영어 기준(TOEIC 850+ 등) 미충족으로 표시했습니다.',
        dDayLabel,
        isExpired: false,
        isBeforeStart: false,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    return {
      notice,
      status: '확인 필요',
      headline: '2027.02 졸업예정 — 유효 공인영어성적(2년 이내) 기준 충족 여부 확인 필요',
      nextAction:
        '유효기간(2년) 내 TOEIC 850+ 등 기준 성적이 있다면 12.11(금) 23:59(KST)까지 포털에서 신청하세요 (Pass 인정·취득학점 미부여 주의).',
      reason: '2027년 2월 졸업예정자이나 공인영어성적 기준 충족 여부가 미입력 상태입니다.',
      dDayLabel,
      isExpired: false,
      isBeforeStart: false,
      canRegisterDeadline: true,
      submissionState,
    };
  }

  return {
    notice,
    status: '확인 필요',
    headline: notice.shortTitle,
    nextAction: notice.submissionPath,
    reason: '공지 세부 조건을 확인해 주세요.',
    dDayLabel,
    isExpired: false,
    isBeforeStart,
    canRegisterDeadline: true,
    submissionState,
  };
}

const STATUS_PRIORITY: Record<NoticeActionStatus, number> = {
  '해야 할 일': 1,
  '확인 필요': 2,
  '선택 신청': 3,
  완료: 4,
  '해당 없음': 5,
  마감: 6,
};

export function evaluateAllVerifiedNotices(
  profile: PersonalAcademicProfile,
  noticeStates: Record<string, NoticeSubmissionState> = {},
  now = new Date()
): EvaluatedNoticeAction[] {
  return VERIFIED_DEPARTMENT_NOTICES.map((notice) =>
    evaluateNoticeForStudent(notice, profile, noticeStates[notice.id] ?? 'unknown', now)
  ).sort(
    (a, b) =>
      STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] ||
      a.notice.deadlineIso.localeCompare(b.notice.deadlineIso)
  );
}
