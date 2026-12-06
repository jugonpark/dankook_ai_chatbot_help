import type { QueryUnderstandingResult } from '../../types/conversation';
import type { StructuredAnswer } from '../../types/regulation';
import type { SelectedEvidenceBundle } from '../retrieval/evidenceUnitSelector';
import { buildNoticeEvidence } from '../personal/noticeEngine';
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

  // P0-5: Strict EvidenceSufficiencyCheck gate (applies to ALL modes including fast!)
  if (
    evidence.sufficiency.overallStatus === 'unsupported' &&
    evidence.evidenceUnits.length === 0 &&
    !topNotice
  ) {
    const missingLabel =
      evidence.sufficiency.unsupportedFacts.length > 0
        ? evidence.sufficiency.unsupportedFacts.join(', ')
        : '요청하신 항목';
    return {
      coreAnswer: `현재 등록된 공식 학칙·시행세칙 및 학교생활 안내에서 '${missingLabel}'에 대한 직접 근거를 확인하지 못했습니다. 관련 시설·담당 부서(도서관·학생지원처 등) 또는 단국대학교 홈페이지 공지사항에서 직접 확인해 주세요.`,
      conditions: [],
      exceptions: [],
      additionalNotes: [
        '확인되지 않은 사항은 임의로 추정하거나 무관한 소프트웨어·규정 안내로 대체하지 않습니다.',
      ],
      suggestedQuestions: [
        '학교에서 무료로 쓸 수 있는 소프트웨어 혜택 알려줘',
        '몇 번 결석하면 F를 받나요?',
      ],
      isGrounded: false,
      audienceLabel: '직접 근거 미확인',
    };
  }

  // 0. Verified Department Notice primary path (e.g., English exemption / ABEEK waiver)
  if (evidence.primarySourceType === 'notice' || (topNotice && evidence.primarySourceType === 'mixed')) {
    if (topNotice) {
      if (topNotice.id === 'notice-eee-english-exemption') {
        const asksCreditImpact = /졸업\s*학점|취득\s*학점|채워|학점\s*인정/.test(q);
        const noticeEvidence = buildNoticeEvidence(topNotice, evidence.evidenceUnits.some(u => u.noticeId === topNotice.id && u.noticePolicyOnly));
        const coreAnswer = asksCreditImpact
          ? `아니요, 공통교양 영어교과 면제는 해당 교과목을 'Pass(면제)'로 인정할 뿐 취득학점이 부여되지 않으므로, 부족한 졸업요구학점은 다른 교과목으로 채워야 합니다. (${topNotice.department} 공지 기준, 개인별 면제 자격 및 신청 기간은 별도 확인 대상)`
          : `${topNotice.summary} 신청 기간은 ${topNotice.deadlineLabel}이며, 영어교과 면제는 'Pass' 처리되어 취득학점은 부여되지 않습니다.`;
        return {
          coreAnswer: noticeEvidence.policyOnly
            ? `${coreAnswer} 이는 ${noticeEvidence.revisionLabel}에서 확인된 내용입니다. 최신 신청 일정·자격·신청 경로는 확인되지 않았으므로 학교의 최신 공지를 확인해 주세요.`
            : coreAnswer,
          conditions: noticeEvidence.policyOnly ? [] : [
            `신청 기간: ${topNotice.deadlineLabel}`,
            `신청 경로: ${topNotice.submissionPath}`,
          ],
          exceptions: noticeEvidence.policyOnly ? noticeEvidence.exceptions : [...topNotice.exclusions.slice(0, 2), ...topNotice.caveats.slice(0, 2)],
          additionalNotes: [
            `공식 확인 공지: ${topNotice.department}「${topNotice.title}」 (검수일: ${topNotice.verifiedAt})`,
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

  // 2A. Excused absence (유고결석 / 공결) — compositional by requested items (NO early return!)
  if (primaryArt.id === 'DKU-2-1-2-ARTICLE-12-2') {
    const diseaseRow = evidence.evidenceUnits.find(
      (u) => u.kind === 'table_row' && /질병|상해|진단서|영수증/.test(u.text)
    );
    const excusedGuide = evidence.selectedLifeItems.find(
      (l) => l.item.id === 'DKU-LIFE-GUIDE-EXCUSED'
    )?.item;
    const rawPortalStep =
      excusedGuide?.application_steps?.find((s) => /웹정보|포털|신청/.test(s)) ??
      '웹정보시스템 유고결석 신청';
    const portalStep =
      rawPortalStep.replace(/^사유종료일로부터[^웹포털]+/, '').trim() || '웹정보시스템 유고결석 신청';
    const fullPath = excusedGuide?.application_steps?.length
      ? excusedGuide.application_steps.slice(0, 3).join(' → ')
      : `증빙서류 준비 → ${portalStep} → 담당 교·강사 승인`;

    const asksReceiptOnly = understanding.explicitConstraints.some((c) => c.includes('영수증만'));
    const asksIllness = understanding.explicitConstraints.some((c) => c.includes('질병'));
    const asksPath = understanding.requestedFacts.includes('신청 경로/제출처') || /어디서|어디로|경로|방법/.test(q);
    const asksDeadline = understanding.requestedFacts.includes('신청 기한') || /언제까지|기한|며칠/.test(q);

    const parts: string[] = [];

    if (asksReceiptOnly) {
      parts.push(
        diseaseRow
          ? `아니요, 진료비 영수증만으로는 질병 유고결석(공결) 인정이 어렵습니다. ① 입원확인서 또는 질병명·치료/안정 기간이 명시된 진단서(또는 진료확인서)와 ② 진료비 영수증을 함께 준비해야 합니다.`
          : `아니요, 진료비 영수증만으로는 출석인정이 어렵고 진단서(또는 진료확인서·입원확인서) 등 증빙서류를 함께 제출해야 합니다.`
      );
    } else if (asksPath && !asksDeadline && !asksIllness) {
      // Q3: "그럼 어디서 신청해?" -> lead directly with application path!
      parts.push(
        `유고결석(공결)은 단국대 ${portalStep}에서 신청한 뒤, 승인된 출석인정서를 담당 교·강사에게 확인 요청하여 승인을 받습니다. (전체 절차: ${fullPath})`
      );
    } else if (asksIllness) {
      parts.push(
        `질병·상해로 결석한 경우 2주 이내 범위(질병 인정기간)에서 유고결석(공결)을 신청할 수 있으며, ① 입원확인서 또는 질병명·치료/안정 기간이 명시된 진단서(또는 진료확인서)와 ② 진료비 영수증이 필요합니다.`
      );
    }

    if (asksPath && !(asksPath && !asksDeadline && !asksIllness)) {
      parts.push(`신청 경로는 단국대 ${portalStep} 후 담당 교·강사 승인 절차입니다.`);
    }

    if (asksDeadline || asksIllness) {
      parts.push(
        asksIllness || asksReceiptOnly
          ? `질병 인정기간은 2주 이내이며, 신청 기한은 이와 별도로 사유발생 전 또는 사유종료일로부터 14일 이내입니다(최종학기 취·창업은 30일 이내).`
          : `신청 기한은 사유발생 전 또는 사유종료일로부터 14일 이내입니다(최종학기 취·창업은 사유발생일로부터 30일 이내).`
      );
    }

    if (parts.length > 0) {
      return {
        coreAnswer: parts.join(' '),
        conditions: [
          '신청 경로: 웹정보시스템 유고결석 신청 → 승인된 출석인정서 담당 교·강사 확인·승인',
          '신청 기한: 사유발생 전 또는 사유종료일로부터 14일 이내 (최종학기 취·창업 30일 이내)',
          ...(asksIllness || asksReceiptOnly
            ? ['질병·상해 인정기간 및 증빙: 2주 이내 / ① 진단서(질병명·치료/안정 기간 명시)·진료확인서·입원확인서 + ② 진료비 영수증']
            : []),
        ],
        exceptions: [
          '신청 기한 경과 시 출석인정 사유의 효력 상실',
          '담당 교·강사의 최종 승인 필요',
        ],
        additionalNotes: [],
        suggestedQuestions: [
          asksPath ? '질병 공결에 필요한 증빙서류는 무엇인가요?' : '유고결석은 어디서 신청하나요?',
          '결석 몇 번부터 F(과락) 처리되나요?',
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

  // 2C. Retake (학칙 시행세칙 제7조 동일과목 재수강) — compositional for both A+ and C+!
  if (primaryArt.id === 'DKU-2-1-2-ARTICLE-7') {
    const asksDefer = understanding.explicitConstraints.some((c) => c.includes('졸업유예'));
    const asksAPlus = understanding.explicitConstraints.some((c) => c.includes('A+'));
    const asksCPlus = understanding.explicitConstraints.some((c) => c.includes('C+'));

    if (asksDefer) {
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

    const creditMatch = q.match(/(\d+)\s*학점/);
    const creditLimit = artText.match(/(?:최대|이내)\s*(\d+)\s*학점|(?:학기당|한\s*학기)\s*(?:최대)?\s*(\d+)\s*학점/);
    if (creditMatch && creditLimit && /가능|돼|되나|할\s*수/.test(q)) {
      const requested = Number(creditMatch[1]);
      const limit = Number(creditLimit[1] ?? creditLimit[2]);
      return {
        coreAnswer: requested > limit
          ? `아니요, 한 학기 ${requested}학점 재수강은 공식 한도 ${limit}학점을 초과하여 불가합니다.`
          : `학점 한도 기준으로는 ${requested}학점이 한 학기 ${limit}학점 이내입니다. 다만 대상 과목 성적과 신분 등 나머지 신청 조건도 충족해야 합니다.`,
        conditions: primaryArt.conditions, exceptions: primaryArt.exceptions, additionalNotes: [], suggestedQuestions: [], isGrounded:true,
      };
    }

    const grade = understanding.entities.courseGrade;
    if (grade && !asksAPlus && !asksCPlus && /가능|돼|되나|할\s*수/.test(q)) {
      const order = ['F','D','D+','C','C+','B','B+','A','A+'];
      if (order.indexOf(grade) > order.indexOf('C+') && /C\+\s*이하/i.test(artText)) {
        return {coreAnswer:`아니요, ${grade} 과목은 재수강 대상 성적 C+ 이하에 해당하지 않습니다.`, conditions:primaryArt.conditions,exceptions:primaryArt.exceptions,additionalNotes:[],suggestedQuestions:[],isGrounded:true};
      }
    }

    if (asksAPlus && asksCPlus) {
      return {
        coreAnswer: `① A+ 취득 여부: 아니요, 일반 수강과 달리 재수강으로 취득할 수 있는 성적은 최고 A(4.0) 이하로 제한되어 있어 A+는 받을 수 없습니다. ② C+ 재수강 가능 여부: 네, 취득 성적이 C+ 이하인 교과목은 재수강할 수 있습니다(한 학기 최대 6학점, 횟수 제한 없음, 기존 성적 삭제).`,
        conditions: [
          '재수강 성적 상한: 최대 A(4.0) 이하 (일반 수강 A+ 체계와 구분)',
          '신청 대상: 취득 성적 C+ 이하 교과목 (한 학기 최대 6학점, 횟수 제한 없음)',
        ],
        exceptions: primaryArt.exceptions.slice(0, 2),
        additionalNotes: [],
        suggestedQuestions: [
          '졸업유예 중에도 재수강할 수 있나요?',
          '재수강과 학점포기 차이를 알려주세요',
        ],
        isGrounded: true,
      };
    }

    if (asksAPlus) {
      return {
        coreAnswer: `아니요, 일반 수강과 달리 재수강으로 취득할 수 있는 성적은 최고 A(4.0) 이하로 제한되어 있어 A+는 받을 수 없습니다. 기존 성적은 삭제되고 재수강 성적으로 대체됩니다.`,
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

    if (asksCPlus) {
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
  if (primaryArt.id === 'DKU-2-1-2-ARTICLE-7-3' && understanding.entities.collegeOrDept &&
    /의대|의과|의학|치대|치과|치의|약대|약학/.test(understanding.entities.collegeOrDept)) {
    const exclusion = primaryArt.exceptions.find(e => /의과|치과|약학/.test(e));
    if (exclusion) return {coreAnswer:`아니요, ${understanding.entities.collegeOrDept} 학생은 학점포기 대상에서 제외됩니다. ${exclusion}`,conditions:primaryArt.conditions,exceptions:primaryArt.exceptions,additionalNotes:[],suggestedQuestions:[],isGrounded:true};
  }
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

  // F07: If evidenceUnitSelector promoted a different primary article than baseAnswer.primaryArticle
  // (e.g. Art.29 base graduate credit limit promoted over Art.7 dept exception list), use the promoted article's summary/conditions/exceptions!
  const primarySwitched = Boolean(
    baseAnswer.primaryArticle && primaryArt.id !== baseAnswer.primaryArticle.id
  );
  const baseCore = primarySwitched
    ? primaryArt.summary || primaryArt.display_text.slice(0, 260)
    : baseAnswer.coreAnswer || artText.slice(0, 260);
  const baseConditions = primarySwitched ? primaryArt.conditions.slice(0, 3) : baseAnswer.conditions;
  const baseExceptions = primarySwitched ? primaryArt.exceptions.slice(0, 3) : baseAnswer.exceptions;

  // P0-5: If partially_supported (e.g. graduation requirements verified, but completion application deadline unconfirmed),
  // explicitly separate confirmed facts from unconfirmed items cleanly without nested ①/② or unrelated sub-answers!
  let finalCore = baseCore;
  if (
    evidence.sufficiency.overallStatus === 'partially_supported' &&
    evidence.sufficiency.unsupportedFacts.length > 0 &&
    !finalCore.includes('확인되지 않') &&
    !finalCore.includes('미확인')
  ) {
    const confirmedSummary = primaryArt.summary || finalCore.split('\n')[0].replace(/^①\s*/, '');
    const missing = evidence.sufficiency.unsupportedFacts.join(', ');
    finalCore = `① 확인된 내용: ${confirmedSummary}\n② 미확인 항목(${missing}): 등록된 공식 학칙·시행세칙에서 구체적인 ${missing} 근거를 확인하지 못했습니다. 해당 학기 학사일정 또는 소속 학과·교무처 공지를 확인해 주세요.`;
  } else if (evidence.sufficiency.overallStatus === 'conflicting') {
    finalCore = `${finalCore} (※ 근거 간 상충 가능성이 있어 적용 대상·시행 시점을 공식 규정 원문에서 함께 확인해 주세요.)`;
  }

  return {
    coreAnswer: finalCore,
    conditions: baseConditions,
    exceptions: baseExceptions,
    additionalNotes: baseAnswer.additionalNotes,
    suggestedQuestions: baseAnswer.suggestedQuestions,
    isGrounded: baseAnswer.isGrounded,
  };
}
