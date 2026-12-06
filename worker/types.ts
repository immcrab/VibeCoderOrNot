export interface SourceFile {
  path: string;
  language: string;
  content: string;
  lines: number;
}

export interface CommitInfo {
  message: string;
  date: string;
}

export interface Evidence {
  path: string;
  line?: number;
  snippet: string;
}

export type FindingKind = 'ai' | 'human' | 'uncertain';

export interface Finding {
  id: string;
  name: string;
  kind: FindingKind;
  description: string;
  /** 0..1, how strongly the signal is present. */
  strength: number;
  /** Relative importance of the indicator in scoring. */
  weight: number;
  source: 'heuristic' | 'model';
  evidence: Evidence[];
}

export type Confidence = 'insufficient' | 'low' | 'medium' | 'high';

export interface ModelResult {
  name: string;
  status: 'ok' | 'partial' | 'failed' | 'skipped';
  message?: string;
  score: number | null;
  summary?: string;
  chunksAnalyzed: number;
  /** Paths of files the model actually reviewed. */
  filesReviewed: string[];
  findings: Finding[];
}

export interface RepoReport {
  repo: {
    owner: string;
    name: string;
    fullName: string;
    description: string | null;
    url: string;
    stars: number;
    defaultBranch: string;
    pushedAt: string;
  };
  score: number | null;
  band: string;
  confidence: Confidence;
  heuristicScore: number | null;
  model: ModelResult;
  stats: {
    filesDiscovered: number;
    filesAnalyzed: number;
    linesAnalyzed: number;
    languages: Record<string, number>;
    commitsSampled: number;
    treeTruncated: boolean;
    files: { path: string; language: string; lines: number }[];
  };
  aiFindings: Finding[];
  humanFindings: Finding[];
  uncertainFindings: Finding[];
  disclaimer: string;
  analyzedAt: string;
}

export interface RepoSummary {
  name: string;
  fullName: string;
  description: string | null;
  language: string | null;
  stars: number;
  forks: number;
  fork: boolean;
  archived: boolean;
  size: number;
  pushedAt: string;
  url: string;
}
