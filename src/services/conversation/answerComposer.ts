import type { QueryUnderstandingResult } from '../../types/conversation';
import type { StructuredAnswer } from '../../types/regulation';
import type { SelectedEvidenceBundle } from '../retrieval/evidenceUnitSelector';
import { UNGROUNDED_MESSAGE } from '../responseBuilder';

export interface ComposedAnswerResult {
  coreAnswer: string;
  conditions: string[];
  exceptions: string[];
  additionalNotes: string[];
  suggestedQuestions: string[];
  isGrounded: boolean;
  audienceLabel?: string;
}

/**
 * Question-Focused Answer Composer (P0 Section 7):
 * Produces direct, conversational, evidence-grounded answers tailored to the user's
 * actual requestedAnswer & requestedFacts using fine-grained EvidenceUnits
 * (paragraphs, table rows, life items, verified notices) — instead of dumping
 * boilerplate article.summary identically for every query.
 */
export function composeQuestionFocusedAnswer(params: {
  understanding: QueryUnderstandingResult;
  evidence: SelectedEvidenceBundle;
  baseAnswer: StructuredAnswer;
}): ComposedAnswerResult {
  const { understanding, evidence, baseAnswer } = params;
  const q = understanding.originalQuery;
  const primaryArt = evidence.selectedPrimaryArticle;
  const topLife = evidence.selectedLifeItems[0]?.item ?? null;
  const topNotice = evidence.selectedNotices[0] ?? null;

  // 0. Verified Department Notice primary path (e.g., English exemption / ABEEK waiver)
  if (evidence.primarySourceType === 'notice' || (topNotice && evidence.primarySourceType === 'mixed')) {
    if (topNotice) {
      if (topNotice.id === 'notice-eee-english-exemption') {
        const asksCreditImpact = /졸업\s*학점|취득\s*학점|채워|학점\s*인정/.test(q);
        const coreAnswer = asksCreditImpact
          ? `아니요, 공통교양 영어교과 면제는 해당 교과목을 'Pass(면제)'로 인정할 뿐 취득학점이 부여되지 않아 부족한 졸업요구학점은 다른 교과목으로 채워야 합니다. (${topNotice.department} 공지 기준, 신청기간: ${topNotice.deadlineLabel})`
          : `${topNotice.summary} 신청 기간은 ${topNotice.deadlineLabel}이며, 영어교과 면제는 'Pass' 처리되어 취득학점은 부여되지 않습니다.`;
        return {
          coreAnswer,
          conditions: [
            `신청 기간: ${topNotice.deadlineLabel}`,
            `신청 경로: ${topNotice.submissionPath}`,
          ],
          exceptions: [...topNotice.exclusions.slice(0, 2), ...topNotice.caveats.slice(0, 2)],
          additionalNotes: [
            `공식 확인 공지: ${topNotice.department}「${topNotice.title}」 (검수일: ${topNotice.verifiedAt})`,
            '개인 학점 현황(취득학점·졸업요구학점)을 MY 단잇에 등록하면 부족 학점 영향까지 함께 계산해 드립니다.',
          ],
          suggestedQuestions: [
            '영어교과 면제 신청 기간과 제출 경로는 어떻게 되나요?',
            '학부 졸업요구학점은 몇 학점인가요?',
          ],
          isGrounded: true,
          audienceLabel: `${topNotice.department} 공식 공지`,
        };
      }

      if (topNotice.id === 'notice-eee-abeek-waiver') {
        return {
          coreAnswer: `${topNotice.summary} 제출 기간은 ${topNotice.deadlineLabel}이며, ${topNotice.submissionPath}로 제출합니다.`,
          conditions: [
            `제출 기간: ${topNotice.deadlineLabel}`,
            `제출 경로: ${topNotice.submissionPath}`,
          ],
          exceptions: [...topNotice.exclusions.slice(0, 3), ...topNotice.caveats.slice(0, 2)],
          additionalNotes: [
            `공식 확인 공지: ${topNotice.department}「${topNotice.title}」 (검수일: ${topNotice.verifiedAt})`,
          ],
          suggestedQuestions: [
            '공학인증 포기서 제출 여부가 기억나지 않으면 어떻게 하나요?',
            '편입생이나 전과생도 공학인증 포기서를 내야 하나요?',
          ],
          isGrounded: true,
          audienceLabel: `${topNotice.department} 공식 공지`,
        };
      }
    }
  }

  // 1. Campus Life / Student Benefit primary path (e.g., Excel/MS 365, general student benefits)
  if (evidence.primarySourceType === 'life' && topLife) {
    // General "나에게 해당하는 학교 혜택을 알려줘"
    const isGeneralBenefits =
      evidence.selectedLifeItems.length >= 2 &&
      /학교\s*혜택|학생\s*혜택|나에게\s*해당/.test(q) &&
      !/엑셀|excel|ms\s*365|오피스|matlab|매트랩|spss/i.test(q);

    if (isGeneralBenefits) {
      const titles = evidence.selectedLifeItems.map((h) => h.item.title);
      const summaryLines = evidence.selectedLifeItems
        .slice(0, 4)
        .map((h) => `${h.item.title}(${h.item.cost ?? '학교 지원'})`);
      return {
        coreAnswer: `단국대학교 재학생이 무료 또는 캠퍼스 라이선스로 이용할 수 있는 대표적인 학교 혜택은 ${summaryLines.join(', ')} 등이 있습니다. 세부 이용 조건과 설치 경로는 아래 혜택 카드에서 바로 확인하실 수 있어요.`,
        conditions: evidence.selectedLifeItems
          .slice(0, 3)
          .map((h) => `${h.item.title}: ${h.item.conditions[0] ?? h.item.summary}`),
        exceptions: [
          '졸업생·수료생·제적생은 대부분 캠퍼스 라이선스 이용이 제한됩니다 (휴학생 포함 여부는 프로그램별 확인 필요).',
        ],
        additionalNotes: [
          `확인된 공식 혜택 ${titles.length}건(디지털정보원 IT4U 등)을 기준으로 안내합니다.`,
        ],
        suggestedQuestions: [
          'Microsoft 365는 휴학생도 사용할 수 있나요?',
          'MATLAB은 어떻게 설치하나요?',
        ],
        isGrounded: true,
        audienceLabel: '학교 혜택 · IT4U 안내',
      };
    }

    // Specific software / benefit eligibility (e.g., "휴학생도 사용할 수 있나?", "학교에서 엑셀 무료로 쓸 수 있어?")
    const asksLeaveEligibility = /휴학생|휴학\s*중/.test(q);
    if (asksLeaveEligibility) {
      const includesLeave =
        topLife.conditions.some((c) => /휴학생/.test(c)) || /휴학생/.test(topLife.summary);
      const excludesLeave = topLife.exceptions.some((e) => /휴학생.*(?:불가|제외)/.test(e));

      const coreAnswer = includesLeave
        ? `네, 휴학생도 ${topLife.title} 이용 대상에 포함됩니다. (${topLife.conditions[0] ?? topLife.summary})`
        : excludesLeave
          ? `아니요, ${topLife.title}은 휴학생 이용이 제한됩니다.`
          : `${topLife.title}의 공식 안내에는 재학생 대상으로 기재되어 있으며, 휴학생 포함 여부는 담당 부서(${topLife.department}) 공지를 확인해야 합니다.`;

      return {
        coreAnswer,
        conditions: topLife.conditions.slice(0, 2),
        exceptions: topLife.exceptions.slice(0, 2),
        additionalNotes: [`출처: ${topLife.department} 공식 안내`],
        suggestedQuestions: [
          `${topLife.title} 설치·신청 방법은 어떻게 되나요?`,
          '졸업 후에도 계속 사용할 수 있나요?',
        ],
        isGrounded: true,
        audienceLabel: `${topLife.department} 안내`,
      };
    }

    // General yes/no or cost question about a specific benefit ("학교에서 엑셀 무료로 쓸 수 있어?")
    const isFree = Boolean(topLife.cost && /무료/.test(topLife.cost));
    const coreAnswer =
      understanding.requestedAnswer === 'yes_no' || understanding.requestedAnswer === 'cost'
        ? `${isFree ? '네, 무료로 이용할 수 있습니다. ' : ''}${topLife.summary}`
        : topLife.summary;

    return {
      coreAnswer,
      conditions: topLife.conditions.slice(0, 2),
      exceptions: topLife.exceptions.slice(0, 2),
      additionalNotes:
        topLife.application_steps.length > 0
          ? [`이용 경로: ${topLife.application_steps[0]}`]
          : [],
      suggestedQuestions: [
        '휴학생도 사용할 수 있나요?',
        `${topLife.title} 설치 방법을 알려주세요`,
      ],
      isGrounded: true,
      audienceLabel: `${topLife.department} 안내`,
    };
  }

  // 2. Regulation-grounded question-focused composition
  if (!primaryArt) {
    return {
      coreAnswer: UNGROUNDED_MESSAGE,
      conditions: [],
      exceptions: [],
      additionalNotes: baseAnswer.additionalNotes,
      suggestedQuestions: baseAnswer.suggestedQuestions,
      isGrounded: false,
    };
  }

  const artText = `${primaryArt.summary} ${primaryArt.display_text} ${primaryArt.conditions.join(' ')} ${primaryArt.exceptions.join(' ')}`;

  // 2A. Excused absence (유고결석 / 공결) — uses matched table_row + life guide evidence!
  if (primaryArt.id === 'DKU-2-1-2-ARTICLE-12-2') {
    const diseaseRow = evidence.evidenceUnits.find(
      (u) => u.kind === 'table_row' && /질병|상해|진단서|영수증/.test(u.text)
    );
    const excusedGuide = evidence.selectedLifeItems.find(
      (l) => l.item.id === 'DKU-LIFE-GUIDE-EXCUSED'
    )?.item;

    // Case: "영수증만 있는데 공결 가능해?" (receipt-only constraint)
    if (understanding.explicitConstraints.some((c) => c.includes('영수증만'))) {
      const coreAnswer = diseaseRow
        ? `아니요, 진료비 영수증만으로는 질병 유고결석(공결) 인정이 어렵습니다. 학칙 시행세칙 제12조의2에 따라 질병 및 상해 치료(2주 이내)는 ① 입원확인서 또는 질병명과 치료·안정 기간이 명시된 진단서(또는 진료확인서)와 ② 진료비 영수증을 함께 제출해야 합니다.`
        : `진료비 영수증만으로는 출석인정이 어렵고, 학칙 시행세칙 제12조의2 별표 기준에 따른 진단서(또는 진료확인서·입원확인서) 등 증빙서류를 갖추어 담당 교·강사의 승인을 받아야 합니다.`;
      return {
        coreAnswer,
        conditions: [
          '질병·상해 치료(2주 이내): ① 입원확인서 또는 질병명·치료/안정 기간이 명시된 진단서(또는 진료확인서) + ② 진료비 영수증',
          '신청 기한: 사유발생 전 또는 사유종료일로부터 14일 이내',
        ],
        exceptions: [
          '신청 기한 경과 시 출석인정 사유의 효력 상실',
          '담당 교·강사 승인 필요',
        ],
        additionalNotes: excusedGuide?.application_steps?.length
          ? [`신청 경로: ${excusedGuide.application_steps.join(' → ')}`]
          : [],
        suggestedQuestions: [
          '유고결석은 어디서 언제까지 신청하나요?',
          '예비군 훈련이나 가족 경조사 공결 서류는 무엇인가요?',
        ],
        isGrounded: true,
      };
    }

    // Case: "어디서 언제까지 신청해?" (location + deadline)
    if (
      understanding.requestedFacts.includes('신청 경로/제출처') ||
      understanding.requestedFacts.includes('신청 기한')
    ) {
      const pathText = excusedGuide?.application_steps?.length
        ? excusedGuide.application_steps.slice(0, 3).join(' → ')
        : '증빙서류를 갖추어 단국대 포털(웹정보시스템)에서 신청 후 담당 교·강사 승인';
      const coreAnswer = `유고결석(공결)은 사유발생 전 또는 사유종료일로부터 14일 이내에 신청해야 합니다(최종학기 취·창업은 사유발생일로부터 30일 이내). 신청 절차는 ${pathText} 순으로 진행되며, 담당 교·강사의 승인을 받아야 출석이 인정됩니다.`;
      return {
        coreAnswer,
        conditions: [
          '신청 기한: 사유발생 전 또는 사유종료일로부터 14일 이내 (최종학기 취·창업 30일 이내)',
          `신청 경로: ${pathText}`,
        ],
        exceptions: primaryArt.exceptions.slice(0, 2),
        additionalNotes: excusedGuide
          ? ['신청 절차는 공식 학사안내(유고결석 출석인정 안내)와 학칙 시행세칙 제12조의2를 함께 반영했습니다.']
          : [],
        suggestedQuestions: [
          '질병으로 결석할 때 필요한 증빙서류는 무엇인가요?',
          '결석 몇 번부터 F(과락) 처리되나요?',
        ],
        isGrounded: true,
      };
    }

    // Case: "어제 아파서 수업을 못 갔어." (colloquial illness absence)
    if (understanding.explicitConstraints.some((c) => c.includes('질병'))) {
      const portalStep =
        excusedGuide?.application_steps?.find((s) => /웹정보|포털|신청/.test(s)) ??
        '웹정보시스템 유고결석 신청';
      const coreAnswer = `질병·상해로 수업에 빠진 경우 2주 이내 범위에서 유고결석(공결) 출석인정을 신청할 수 있습니다. ① 입원확인서 또는 질병명·치료/안정 기간이 명시된 진단서(또는 진료확인서)와 ② 진료비 영수증을 준비해, 사유종료일로부터 14일 이내에 ${portalStep} 후 담당 교·강사의 승인을 받으세요.`;
      return {
        coreAnswer,
        conditions: [
          '질병·상해 인정기간: 2주 이내',
          '필수 증빙서류: ① 진단서(또는 진료확인서·입원확인서, 질병명 및 치료·안정 기간 명시) ② 진료비 영수증',
          '신청 기한: 사유발생 전 또는 사유종료일로부터 14일 이내',
        ],
        exceptions: primaryArt.exceptions.slice(0, 2),
        additionalNotes: [],
        suggestedQuestions: [
          '진료비 영수증만 있어도 공결이 가능한가요?',
          '공결은 어디서 신청하나요?',
        ],
        isGrounded: true,
      };
    }
  }

  // 2B. Attendance F-grade (학칙 제33조 시험자격·평가)
  if (primaryArt.id === 'DKU-2-1-1-ARTICLE-33') {
    const isWeeklyOnce = understanding.explicitConstraints.some((c) => c.includes('주 1회'));
    if (isWeeklyOnce) {
      return {
        coreAnswer: `주 1회 수업도 학칙 제33조에 따라 '출석해야 할 수업 시간 수의 3분의 1 초과 결석' 기준이 동일하게 적용됩니다. 예를 들어 한 학기 15주(총 15회) 수업이라면 3분의 1인 5회를 초과하는 6회 결석부터 시험 응시 자격이 없고 F(과락) 처리됩니다. 다만 강좌별 총 수업 횟수(15주/16주·보강 여부)는 강의계획서와 담당 교원 기준을 확인해야 합니다.`,
        conditions: [
          '공식 기준: 출석해야 할 총 수업 시간 수의 1/3 초과 결석 시 시험 자격 상실 및 F(과락)',
          '예시 계산: 총 15회 수업 → 1/3(5회) 초과인 6회부터 F / 총 16회 수업 → 5.33회 초과인 6회부터 F',
        ],
        exceptions: primaryArt.exceptions.slice(0, 2),
        additionalNotes: [
          '학칙 제33조는 비율(1/3 초과)만 규정하며, 개별 강좌의 정확한 총 수업시수는 강의계획서 기준입니다.',
        ],
        suggestedQuestions: [
          '아파서 결석하면 공결로 출석인정 받을 수 있나요?',
          '원격수업 출석 기준은 어떻게 되나요?',
        ],
        isGrounded: true,
      };
    }
  }

  // 2C. Retake (학칙 시행세칙 제7조 동일과목 재수강)
  if (primaryArt.id === 'DKU-2-1-2-ARTICLE-7') {
    // "졸업유예 중에도 재수강할 수 있어?"
    if (understanding.explicitConstraints.some((c) => c.includes('졸업유예'))) {
      return {
        coreAnswer: `아니요, 학사학위취득유예(졸업유예)자는 동일과목 재수강이 불허(불가)되어 재수강을 할 수 없습니다. 재수강은 졸업사정 전 재학 중에만 신청 가능합니다.`,
        conditions: primaryArt.conditions.slice(0, 2),
        exceptions: [
          '학사학위취득유예자는 재수강 및 학점포기 모두 불가',
          ...primaryArt.exceptions.filter((e) => !/유예/.test(e)).slice(0, 1),
        ],
        additionalNotes: [],
        suggestedQuestions: [
          '졸업유예 중에는 학점포기도 안 되나요?',
          '재수강은 한 학기에 몇 학점까지 가능한가요?',
        ],
        isGrounded: true,
      };
    }

    // "재수강하면 A+ 받을 수 있어?"
    if (understanding.explicitConstraints.some((c) => c.includes('A+'))) {
      return {
        coreAnswer: `아니요, 재수강으로 취득할 수 있는 성적은 최고 A(4.0) 이하로 제한되어 있어 A+는 받을 수 없습니다. 기존 성적은 삭제되고 재수강 성적으로 대체됩니다.`,
        conditions: [
          '재수강 성적 상한: 최대 A(4.0) 이하',
          '신청 대상: 취득 성적 C+ 이하 과목 (학기당 최대 6학점, 횟수 제한 없음)',
        ],
        exceptions: primaryArt.exceptions.slice(0, 2),
        additionalNotes: [],
        suggestedQuestions: [
          '그럼 C+ 과목도 재수강할 수 있나요?',
          '재수강과 학점포기 중 어떤 게 유리한가요?',
        ],
        isGrounded: true,
      };
    }

    // "그럼 C+도 가능해?"
    if (understanding.explicitConstraints.some((c) => c.includes('C+'))) {
      return {
        coreAnswer: `네, 취득 성적이 C+ 이하인 교과목은 재수강할 수 있습니다. 한 학기 최대 6학점까지(횟수 제한 없음) 신청 가능하며, 재수강 성적은 최대 A 이하로 평가됩니다.`,
        conditions: [
          '대상 성적: C+ 이하 (C+, C, D+, D, F 등)',
          '학점 한도: 한 학기 최대 6학점, 재수강 성적 최대 A 이하',
        ],
        exceptions: primaryArt.exceptions.slice(0, 2),
        additionalNotes: [],
        suggestedQuestions: [
          '졸업유예 중에도 재수강할 수 있나요?',
          '재수강하면 기존 성적은 어떻게 처리되나요?',
        ],
        isGrounded: true,
      };
    }
  }

  // 2D. Credit Waiver with graduation deferral constraint
  if (
    primaryArt.id === 'DKU-2-1-2-ARTICLE-7-3' &&
    understanding.explicitConstraints.some((c) => c.includes('졸업유예'))
  ) {
    return {
      coreAnswer: `아니요, 학사학위취득유예(졸업유예)자는 학점포기를 할 수 없습니다. 학점포기는 4개 학기 이상 이수한 재학생만 졸업 시까지 총 6학점 이내로 신청할 수 있습니다.`,
      conditions: primaryArt.conditions.slice(0, 2),
      exceptions: primaryArt.exceptions.slice(0, 2),
      additionalNotes: [],
      suggestedQuestions: [
        '학점포기하면 취득학점도 줄어드나요?',
        '재수강과 학점포기 차이를 알려주세요',
      ],
      isGrounded: true,
    };
  }

  // 2E. Generic question-focused fallback for other articles:
  // If user asked a yes_no question and the article's exceptions explicitly forbid their constraint, surface it first
  if (
    understanding.requestedAnswer === 'yes_no' &&
    primaryArt.exceptions.length > 0 &&
    understanding.explicitConstraints.some((c) =>
      primaryArt.exceptions.some((e) => e.includes(c.replace(/\(.+\)/, '').trim()))
    )
  ) {
    const matchedExc = primaryArt.exceptions.find((e) =>
      understanding.explicitConstraints.some((c) => e.includes(c.replace(/\(.+\)/, '').trim()))
    );
    if (matchedExc) {
      return {
        coreAnswer: `${matchedExc} (${primaryArt.regulation_name} ${primaryArt.article_number} 기준). ${primaryArt.summary}`,
        conditions: primaryArt.conditions.slice(0, 2),
        exceptions: primaryArt.exceptions.slice(0, 2),
        additionalNotes: baseAnswer.additionalNotes,
        suggestedQuestions: baseAnswer.suggestedQuestions,
        isGrounded: true,
      };
    }
  }

  // Keep existing verified answer when no specialized refinement overrides it,
  // ensuring non-empty grounded text.
  return {
    coreAnswer: baseAnswer.coreAnswer || artText.slice(0, 260),
    conditions: baseAnswer.conditions,
    exceptions: baseAnswer.exceptions,
    additionalNotes: baseAnswer.additionalNotes,
    suggestedQuestions: baseAnswer.suggestedQuestions,
    isGrounded: baseAnswer.isGrounded,
  };
}
