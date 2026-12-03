export type LifeItemType =
  | 'academic_guide'
  | 'student_benefit'
  | 'campus_service'
  | 'scholarship'
  | 'career'
  | 'extracurricular'
  | 'academic_event'
  | 'graduation';

export type UserRole =
  | 'freshman'
  | 'enrolled'
  | 'returning'
  | 'graduating'
  | 'graduate'
  | 'alumni';

export type CampusOption = 'both' | 'jukjeon' | 'cheonan';

export interface UserProfile {
  role: UserRole;
  campus: CampusOption;
  grade: number | null; // 1..6
  admissionYear: number | null;
}

export interface LifeItem {
  id: string;
  type: LifeItemType;
  title: string;
  summary: string;
  audience: UserRole[];
  campus: CampusOption;
  cost: string;
  post_graduation_available: boolean;
  department: string;
  conditions: string[];
  exceptions: string[];
  required_documents: string[];
  application_steps: string[];
  source_url: string;
  effective_date: string | null;
  event_date?: string | null;
  collected_at: string;
  last_verified_at: string;
  expires_at: string | null;
  review_status: 'verified' | 'pending';
  related_ids: string[];
  keywords: string[];
  synonyms: string[];
}

export interface LifeEmbeddingMetadata {
  model_id: string;
  dtype: string;
  dimensions: number;
  pooling: string;
  normalize: boolean;
  query_prefix: string;
  passage_prefix: string;
  item_count: number;
  binary_bytes: number;
  binary_sha256: string;
  item_ids: string[];
}

export interface LifeSearchHit {
  item: LifeItem;
  score: number;
  lexicalScore: number;
  semanticScore: number;
}

export interface AddendumRecord {
  id: string;
  regulation_id: string;
  regulation_name: string;
  audience: 'undergraduate' | 'graduate';
  date: string;
  header: string;
  text: string;
  page_start: number;
  source_url: string;
}

export const LIFE_TYPE_LABELS: Record<LifeItemType, string> = {
  student_benefit: '학생 혜택',
  campus_service: '교내 서비스',
  academic_guide: '학사행정 가이드',
  graduation: '졸업 안내',
  scholarship: '장학금',
  career: '취업·진로',
  extracurricular: '비교과·마일리지',
  academic_event: '학사일정',
};

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  freshman: '신입생',
  enrolled: '재학생',
  returning: '복학생',
  graduating: '졸업예정자',
  graduate: '대학원생',
  alumni: '졸업생',
};

export function isLifeItemExpired(item: LifeItem, now = new Date()): boolean {
  if (!item.expires_at) return false;
  const exp = new Date(`${item.expires_at}T23:59:59`);
  return !Number.isNaN(exp.getTime()) && now > exp;
}
