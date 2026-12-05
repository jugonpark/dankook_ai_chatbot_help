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
  department: string;
  title: string;
  shortTitle: string;
  deadlineIso: string; // Verified official deadline YYYY-MM-DD
  deadlineLabel: string;
  sourceUrl: string;
  verifiedAt: string;
  submissionPath: string;
  summary: string;
  exclusions: string[];
  caveats: string[];
  supportsSubmissionToggle: boolean;
}

export interface EvaluatedNoticeAction {
  notice: VerifiedDepartmentNotice;
  status: NoticeActionStatus;
  headline: string;
  nextAction: string;
  reason: string;
  dDayLabel: string;
  isExpired: boolean;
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
    department: '전자전기공학과',
    title: '공학인증종료에 따른 공학인증 포기서 제출 안내',
    shortTitle: '공학인증 포기서 제출',
    deadlineIso: '2026-12-11',
    deadlineLabel: '2026.12.11(금)까지',
    sourceUrl:
      'https://cms.dankook.ac.kr/web/eee/-51?_dku_bbs_web_BbsPortlet_action=view_message&_dku_bbs_web_BbsPortlet_bbsMessageId=188910&p_p_id=dku_bbs_web_BbsPortlet&p_p_lifecycle=0',
    verifiedAt: '2026-12-05',
    submissionPath:
      '제2공학관 215호 앞 복도 책상 위 비치된 포기서 작성 후 제출 박스 제출 (휴학·군입대 등 방문 불가 시 12250849a@dankook.ac.kr 메일 문의)',
    summary:
      '전자전기공학과 공학인증 종료(2024.08.31)에 따라 이전에 포기서를 제출하지 않은 일반교육과정 전환 대상 재학생이 제출합니다.',
    exclusions: [
      '이전에 이미 공학인증 포기서를 제출한 학생',
      '융합반도체공학과 / 융합반도체전공 학생',
      '편입생 및 전과생 (원래 일반교육과정)',
      '25학번·26학번 전자전기공학과 학생',
    ],
    caveats: [
      '이전 제출 여부가 기억나지 않으면 중복·누락 방지를 위해 학과사무실(제2공학관 215호)에 먼저 확인하세요.',
    ],
    supportsSubmissionToggle: true,
  },
  {
    id: 'notice-eee-english-exemption',
    department: '전자전기공학과',
    title: '2027년 2월 졸업예정자 공통교양 영어교과 면제 신청 안내',
    shortTitle: '영어교과 면제 신청 (2027.02 졸업예정)',
    deadlineIso: '2026-12-11',
    deadlineLabel: '2026.12.04(금) 10:00 ~ 12.11(금) 23:59',
    sourceUrl: 'https://cms.dankook.ac.kr/web/eee/-51',
    verifiedAt: '2026-12-05',
    submissionPath:
      '단국대 포털 > 웹정보 > 학사정보 > 성적관리 > ① 공인영어 입력 및 조회 → ② 영어교과면제신청 (2026.12.18 이내 반영 예정)',
    summary:
      '2027년 2월 졸업예정자 중 유효기간 내(2년 이내) 공인영어성적 기준(TOEIC 850+, iBT 99+, NEW TEPS 338+, TOEIC Speaking IH+, TEPS Speaking 62+, OPIc IM3+, G-TELP Lv.2 83+) 충족 시 대학영어 1·2 면제를 신청할 수 있습니다.',
    exclusions: [
      '2027년 2월 졸업예정자가 아닌 학생',
      '조기졸업자 및 휴학생',
      '문과대학 영미인문학과, 프리무스국제대학 영어트랙학과, 외국어대학 영어과',
      '이미 해당 영어교과 성적을 취득한 경우 (F 학점은 신청 가능하나 기존 F는 삭제되지 않음)',
    ],
    caveats: [
      '면제 승인 과목은 Pass(P)로만 인정되며 일반 취득학점은 부여되지 않습니다. 부족한 졸업학점은 다른 교과로 대체 이수해야 합니다.',
      '면제 신청 과목은 수강신청하지 않아야 하며, 기수강신청 시 정정기간에 취소 후 신청해야 합니다.',
    ],
    supportsSubmissionToggle: true,
  },
];

function computeDDay(deadlineIso: string, now: Date): { diffDays: number; label: string } {
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const a = new Date(`${todayIso}T00:00:00`).getTime();
  const b = new Date(`${deadlineIso}T00:00:00`).getTime();
  const diffDays = Math.round((b - a) / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return { diffDays, label: 'D-Day' };
  if (diffDays > 0) return { diffDays, label: `D-${diffDays}` };
  return { diffDays, label: `마감 (D+${Math.abs(diffDays)})` };
}

/**
 * Evaluates a verified official notice against the student's profile & submission state.
 * NEVER fabricates missing profile fields (department, admissionYear, expectedGraduationTerm, etc.).
 */
export function evaluateNoticeForStudent(
  notice: VerifiedDepartmentNotice,
  profile: PersonalAcademicProfile,
  submissionState: NoticeSubmissionState = 'unknown',
  now = new Date()
): EvaluatedNoticeAction {
  const { diffDays, label: dDayLabel } = computeDDay(notice.deadlineIso, now);
  const isExpired = diffDays < 0;

  if (submissionState === 'submitted') {
    return {
      notice,
      status: '완료',
      headline: '이미 제출(신청) 완료로 표시됨',
      nextAction:
        notice.id === 'notice-eee-english-exemption'
          ? '2026.12.18(금) 이내 웹정보 > 자가진단시뮬레이션에서 P 반영 여부를 확인하세요 (취득학점 미부여 주의).'
          : '이전에 포기서를 제출했다면 추가 제출이 필요하지 않습니다.',
      reason: '사용자가 제출 완료 상태로 표시했습니다.',
      dDayLabel,
      isExpired,
      canRegisterDeadline: false,
      submissionState,
    };
  }

  if (isExpired) {
    return {
      notice,
      status: '마감',
      headline: `공식 신청·제출 기한(${notice.deadlineLabel}) 마감`,
      nextAction: '공식 마감일이 지났습니다. 예외 처리 가능 여부는 소속 학과 사무실에 직접 문의하세요.',
      reason: `현재 날짜 기준 마감일(${notice.deadlineIso})이 경과했습니다.`,
      dDayLabel,
      isExpired: true,
      canRegisterDeadline: false,
      submissionState,
    };
  }

  // === NOTICE 1: 공학인증 포기서 ===
  if (notice.id === 'notice-eee-abeek-waiver') {
    const dept = (profile.department ?? '').trim();
    if (!dept) {
      return {
        notice,
        status: '확인 필요',
        headline: '학과 정보 미입력 — 전자전기공학과 해당 여부 확인 필요',
        nextAction:
          'MY 단잇 프로필에서 학과·학번·편입 여부를 입력하거나, 전자전기공학과 24학번 이전 재학생이라면 12.11(금)까지 포기서 제출 여부를 확인하세요.',
        reason: '학과가 입력되지 않아 대상 여부를 임의로 단정하지 않았습니다.',
        dDayLabel,
        isExpired: false,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (/융합반도체/.test(dept) || !/전자전기/.test(dept)) {
      return {
        notice,
        status: '해당 없음',
        headline: `${dept} 소속 — 전자전기공학과 공학인증 포기서 제출 대상 아님`,
        nextAction: '추가 제출이 필요하지 않습니다.',
        reason: `공지 대상은 전자전기공학과(24학번 이전)이며, ${dept}은 제외 대상입니다.`,
        dDayLabel,
        isExpired: false,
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
        canRegisterDeadline: false,
        submissionState,
      };
    }

    if (profile.admissionYear === null || profile.admissionYear === undefined) {
      return {
        notice,
        status: '확인 필요',
        headline: '입학연도(학번) 미입력 — 24학번 이전 여부 확인 필요',
        nextAction: '24학번 이전 전자전기공학과 재학생이고 미제출이라면 2026.12.11(금)까지 제출하세요.',
        reason: '입학연도가 입력되지 않아 25·26학번 제외 조건을 자동 판정할 수 없습니다.',
        dDayLabel,
        isExpired: false,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    // Confirmed EEE <= 2024 student: branch on submissionState!
    if (submissionState === 'not_submitted') {
      return {
        notice,
        status: '해야 할 일',
        headline: `${notice.deadlineLabel} 공학인증 포기서 제출 필요 (${dDayLabel})`,
        nextAction:
          profile.isOnLeave === true
            ? '휴학 중 방문이 어렵다면 12250849a@dankook.ac.kr로 학번·성명·연락처·대리서명 동의 여부를 보내 처리하세요.'
            : '제2공학관 215호 앞 복도 책상의 포기서를 작성해 제출 박스에 제출하세요.',
        reason: `전자전기공학과 ${profile.admissionYear}학번 미제출 상태입니다.`,
        dDayLabel,
        isExpired: false,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    // submissionState === 'unknown' ("기억 안 남")
    return {
      notice,
      status: '확인 필요',
      headline: '이전 제출 여부 확인 필요 (기억 안 남)',
      nextAction:
        '학과사무실(제2공학관 215호)에 이전 제출 여부를 먼저 확인한 뒤, 미제출이면 2026.12.11(금)까지 제출하세요.',
      reason: `전자전기공학과 ${profile.admissionYear}학번이며 이전 제출 여부가 미확인 상태입니다.`,
      dDayLabel,
      isExpired: false,
      canRegisterDeadline: true,
      submissionState,
    };
  }

  // === NOTICE 2: 2027년 2월 졸업예정자 영어교과 면제 신청 ===
  if (notice.id === 'notice-eee-english-exemption') {
    const dept = (profile.department ?? '').trim();
    if (/영미인문|영어트랙|영어과/.test(dept)) {
      return {
        notice,
        status: '해당 없음',
        headline: `${dept} — 영어교과 면제 신청 제외 학과`,
        nextAction: '공지 기준 제외 학과이므로 신청 대상이 아닙니다.',
        reason: '영미인문학과·영어트랙학과·영어과는 신청 제외 대상입니다.',
        dDayLabel,
        isExpired: false,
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
          '2027년 2월 졸업예정자이고 공인영어성적(TOEIC 850+ 등)을 보유했다면 12.11(금) 23:59까지 포털에서 신청하세요.',
        reason: '졸업예정 학기가 입력되지 않아 임의로 대상 여부를 확정하지 않았습니다.',
        dDayLabel,
        isExpired: false,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (profile.expectedGraduationTerm !== '2027-02') {
      return {
        notice,
        status: '해당 없음',
        headline: `졸업예정(${profile.expectedGraduationTerm}) — 이번 2027.02 졸업예정자 대상 공지 아님`,
        nextAction: '본인의 졸업예정 학기에 게시되는 영어교과 면제 공지를 확인하세요.',
        reason: '이번 공지는 2027년 2월 졸업예정자 전용입니다.',
        dDayLabel,
        isExpired: false,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    if (profile.hasQualifyingEnglishScore === true) {
      return {
        notice,
        status: '선택 신청',
        headline: `2027.02 졸업예정 · 공인영어 기준 충족 (${dDayLabel})`,
        nextAction:
          '포털 웹정보 > 성적관리에서 ① 공인영어 입력 → ② 영어교과면제신청 진행 (Pass 인정·취득학점 미부여이므로 대체 이수 학점 확인 필수).',
        reason: '2027년 2월 졸업예정자이며 공인영어 기준 충족으로 표시했습니다.',
        dDayLabel,
        isExpired: false,
        canRegisterDeadline: true,
        submissionState,
      };
    }

    if (profile.hasQualifyingEnglishScore === false) {
      return {
        notice,
        status: '해당 없음',
        headline: '공인영어 기준 미충족 — 면제 신청 대상 아님',
        nextAction: '대학영어 교과 이수 또는 유효기간 내 기준 성적 취득 후 차기 공지를 확인하세요.',
        reason: '공인영어 기준(TOEIC 850+ 등) 미충족으로 표시했습니다.',
        dDayLabel,
        isExpired: false,
        canRegisterDeadline: false,
        submissionState,
      };
    }

    return {
      notice,
      status: '확인 필요',
      headline: '2027.02 졸업예정 — 공인영어성적 기준 충족 여부 확인 필요',
      nextAction:
        '유효기간(2년) 내 TOEIC 850+ 등 기준 성적이 있다면 12.11(금) 23:59까지 포털에서 신청하세요 (Pass 인정·취득학점 미부여 주의).',
      reason: '2027년 2월 졸업예정자이나 공인영어성적 보유 여부가 미입력 상태입니다.',
      dDayLabel,
      isExpired: false,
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
    canRegisterDeadline: true,
    submissionState,
  };
}

export function evaluateAllVerifiedNotices(
  profile: PersonalAcademicProfile,
  noticeStates: Record<string, NoticeSubmissionState> = {},
  now = new Date()
): EvaluatedNoticeAction[] {
  return VERIFIED_DEPARTMENT_NOTICES.map((notice) =>
    evaluateNoticeForStudent(notice, profile, noticeStates[notice.id] ?? 'unknown', now)
  );
}
