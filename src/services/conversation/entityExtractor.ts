import type { ExtractedEntities } from '../../types/conversation';

const ARTICLE_REF_RE = /제?\s*(\d+)\s*조(?:\s*의\s*(\d+))?/;
const GRADE_LEVEL_RE = /([1-6])\s*학년/;
const ADMISSION_YEAR_RE = /(20[1-2]\d)\s*(?:학번|학년도|년\s*입학)/;
const CREDITS_RE = /(\d{1,3})\s*학점/g;
const GPA_RE = /(?:평점(?:평균)?\s*(?:이|은|는)?\s*([0-4]\.\d{1,2})|([0-4]\.\d{1,2})\s*(?:점|이상|미만|으로|받|되|맞))/g;
const COURSE_GRADE_RE = /\b(A\+|A0|A|B\+|B0|B|C\+|C0|C|D\+|D0|D|F)\b/i;
const SEMESTER_RE = /(\d{1,2})\s*(?:개\s*)?학기/;
const COUNT_RE = /(\d{1,2})\s*(?:번|회)/;

const COLLEGES = [
  '의과대학', '의대', '의예과', '의학과',
  '치과대학', '치대', '치의예과', '치의학과',
  '약학대학', '약대', '약학과',
  '간호대학', '간호학과',
  '법과대학', '법학과',
  '건축학부', '건축학과',
  '해병대군사학과',
  '소프트웨어학과', '컴퓨터공학과', 'AI융합대학',
  '언어병리학과', '스마트융합학과',
];

const COLLEGE_ALIASES: Record<string, string> = {
  '의과대학':'의대', '의예과':'의대', '의학과':'의대', '의대':'의대',
  '치과대학':'치대', '치의예과':'치대', '치의학과':'치대', '치대':'치대',
  '약학대학':'약대', '약학과':'약대', '약대':'약대',
};

export function isNegatedCollege(query: string, college: string): boolean {
  const labels = COLLEGES.filter(c => c === college || (COLLEGE_ALIASES[college] && COLLEGE_ALIASES[c] === COLLEGE_ALIASES[college]));
  return labels.some(label => new RegExp(`${label}(?:생|학생)?\\s*(?:은|는|이|가|도)?\\s*(?:아니|아닌|아닙|말고)`).test(query));
}

const DEFERRAL_NEGATION_RE = /(?:졸업\s*유예|학사학위취득유예|유예)\s*(?:자|중|상태)?\s*(?:가|는|이|를)?\s*(?:아니|아닙|취소했|취소됐|끝났|종료됐|해제됐)/;

/**
 * Extracts explicit structured entities from a user utterance.
 * Never guesses or invents unprovided personal information.
 */
export function extractEntities(query: string): ExtractedEntities {
  const entities: ExtractedEntities = {};
  const q = query.trim().replace(/(?:대학원(?:생)?|학부(?:생)?|석사|박사|의대|치대|약대)\s*(?:말고|아니고|가\s*아니라|이\s*아니라)/g, '');

  // 1. Student type (undergraduate vs graduate)
  if (/대학원|석사|박사|석박사|통합과정|특수대학원|연구지도/.test(q)) {
    entities.studentType = 'graduate';
  } else if (/학부생?|학사과정|학사학위|학부\s*기준|학부야/.test(q)) {
    entities.studentType = 'undergraduate';
  }

  // 2. Degree type
  if (/통합과정|석박사|석·박사/.test(q)) {
    entities.degreeType = 'combined';
  } else if (/박사/.test(q)) {
    entities.degreeType = 'doctor';
  } else if (/석사/.test(q)) {
    entities.degreeType = 'master';
  } else if (/학사|학부/.test(q)) {
    entities.degreeType = 'bachelor';
  }

  if (/특수대학원|경영대학원|교육대학원|특수교육대학원|행정법무대학원/.test(q)) {
    entities.isSpecialGradSchool = true;
    entities.studentType = 'graduate';
  }

  // 3. Graduation deferred status
  if (/졸업유예|학사학위취득유예|졸업\s*유예|유예자|유예\s*중/.test(q)) {
    entities.isGraduationDeferred = !DEFERRAL_NEGATION_RE.test(q);
  }

  // 4. Campus
  if (/죽전/.test(q)) entities.campus = 'jukjeon';
  else if (/천안/.test(q)) entities.campus = 'cheonan';

  // 5. College / department
  for (const col of COLLEGES) {
    if (q.includes(col) && !isNegatedCollege(q, col)) {
      entities.collegeOrDept = col;
      break;
    }
  }

  // 6. Grade level & admission year
  const gradeMatch = q.match(GRADE_LEVEL_RE);
  if (gradeMatch) entities.grade = Number(gradeMatch[1]);

  const yearMatch = q.match(ADMISSION_YEAR_RE);
  if (yearMatch) entities.admissionYear = Number(yearMatch[1]);

  // 7. Credits (supports multiple credit numbers for GPA calculations)
  const credits: number[] = [];
  for (const m of q.matchAll(CREDITS_RE)) {
    credits.push(Number(m[1]));
  }
  if (credits.length > 0) entities.credits = credits;

  // 8. GPA numbers (supports multiple GPAs for target/next-semester calculation)
  const gpas: number[] = [];
  for (const m of q.matchAll(GPA_RE)) {
    const val = Number(m[1] ?? m[2]);
    if (!Number.isNaN(val) && val <= 4.5) gpas.push(val);
  }
  if (gpas.length > 0) entities.gpa = gpas;

  // 9. Course letter grade
  if (/씨플/.test(q)) {
    entities.courseGrade = 'C+';
  } else {
    const cg = q.match(COURSE_GRADE_RE);
    if (cg) entities.courseGrade = cg[1].toUpperCase();
  }

  // 10. Semesters & count
  const semMatch = q.match(SEMESTER_RE);
  if (semMatch) entities.semesters = Number(semMatch[1]);

  const cntMatch = q.match(COUNT_RE);
  if (cntMatch) entities.count = Number(cntMatch[1]);

  // 11. Explicit article reference
  const artMatch = q.match(ARTICLE_REF_RE);
  if (artMatch) {
    entities.articleRef = artMatch[2]
      ? `제${artMatch[1]}조의${artMatch[2]}`
      : `제${artMatch[1]}조`;
  }

  return entities;
}
