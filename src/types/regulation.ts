import type { AgentMeta } from './agent';
import type { ConversationMeta } from './conversation';
import type { PendingCourseMutation } from './personal';
import type { LifeSearchHit } from './life';
import type { LocalLLMMeta } from './localLLM';

export type Audience = 'undergraduate' | 'graduate';
export type AudienceScope = Audience | 'all';

export interface ParagraphItem {
  number: number;
  text: string;
}

export interface ArticleParagraph {
  number: number;
  symbol: string;
  text: string;
  items: ParagraphItem[];
}

export type ReferenceType = 'direct_reference' | 'regulation_pair' | 'same_topic';

export interface RelatedArticleRef {
  target_id: string;
  type: ReferenceType;
  label: string;
  basis: string;
}

export interface SourceLocator {
  page_start: number;
  page_end: number;
}

export interface Article {
  id: string;
  regulation_id: string;
  regulation_name: string;
  audience: Audience;
  chapter: string;
  section: string;
  article_number: string;
  article_title: string;
  original_text: string;
  display_text: string;
  paragraphs: ArticleParagraph[];
  tables: string[];
  summary: string;
  conditions: string[];
  exceptions: string[];
  keywords: string[];
  synonyms: string[];
  example_questions: string[];
  related_articles: RelatedArticleRef[];
  external_references: string[];
  revision_date: string;
  effective_date: string | null;
  revision_history: string[];
  source_file: string;
  source_url: string;
  source_locator: SourceLocator;
  status: 'active' | 'deleted';
  review_status: 'verified' | 'pending';
}

export interface Regulation {
  id: string;
  regulation_name: string;
  audience: Audience;
  enacted_date: string | null;
  full_revision_date: string | null;
  revision_date: string;
  effective_date: string | null;
  managing_department: string | null;
  related_department: string | null;
  source_file: string;
  source_url: string;
  sha256: string;
  page_count: number;
  article_count: number;
  active_article_count: number;
  deleted_article_count: number;
  addenda_count: number;
  appendix_count: number;
  table_count: number;
}

export interface TableRecord {
  id: string;
  regulation_id: string;
  page: number;
  linked_article_id: string | null;
  linked_appendix_id: string | null;
  row_count: number;
  col_count: number;
  headers: string[];
  rows: string[][];
}

export interface ChunkMeta {
  chunk_id: string;
  article_id: string;
  regulation_id: string;
  audience: Audience;
  chunk_type: 'article' | 'paragraph';
  paragraph_number: number | null;
}

export interface EmbeddingMetadata {
  dataset_version: string;
  model_id: string;
  dtype: string;
  dimensions: number;
  pooling: string;
  normalize: boolean;
  query_prefix: string;
  passage_prefix: string;
  chunk_count: number;
  binary_bytes: number;
  binary_sha256: string;
  build_time_ms: number;
  chunks: ChunkMeta[];
}

export interface Manifest {
  schema_version: string;
  dataset_version: string;
  generated_at: string;
  official_source_url: string;
  latest_revision_date: string;
  documents: Array<{
    id: string;
    name: string;
    audience: Audience;
    revision_date: string;
    effective_date: string | null;
    sha256: string;
    active_article_count: number;
  }>;
  counts: {
    regulations: number;
    articles: number;
    active_articles: number;
    deleted_articles: number;
    chunks: number;
  };
  embedding: {
    model_id: string;
    dtype: string;
    dimensions: number;
    pooling: string;
    normalize: boolean;
    query_prefix: string;
    passage_prefix: string;
    binary_file: string;
    binary_bytes: number;
    binary_sha256: string;
  };
}

export interface RankedHit {
  articleId: string;
  score: number;
  lexicalScore: number;
  semanticScore: number;
  exactMatch: boolean;
  matchedParagraph?: number | null;
}

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'none';
export type SearchMode = 'hybrid' | 'lexical-only';

export interface ModelProgress {
  state: 'idle' | 'loading' | 'ready' | 'error';
  progress: number; // 0..100
  message: string;
  backend?: 'webgpu' | 'wasm' | 'none';
}

export interface StructuredAnswer {
  query: string;
  scope: AudienceScope;
  mode: SearchMode;
  confidence: ConfidenceLevel;
  latencyMs: number;
  isGrounded: boolean;
  coreAnswer: string;
  audienceLabel: string;
  needsScopeClarification: boolean;
  conditions: string[];
  exceptions: string[];
  primaryArticle: Article | null;
  secondaryArticles: Article[];
  relatedArticles: Array<{ article: Article; type: ReferenceType; basis: string }>;
  tables: TableRecord[];
  revisionDate: string | null;
  effectiveDate: string | null;
  additionalNotes: string[];
  suggestedQuestions: string[];
  officialSourceUrl: string;
  hits: RankedHit[];
  lifeItems?: LifeSearchHit[];
  conversationMeta?: ConversationMeta;
  answerSources?: import('./conversation').AnswerSource[];
  localLLMMeta?: LocalLLMMeta;
  agentMeta?: AgentMeta;
  pendingPersonalMutation?: PendingCourseMutation;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  scope: AudienceScope;
  answer?: StructuredAnswer;
}
