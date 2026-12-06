import type { CommitInfo, Evidence, Finding, SourceFile } from '../types.ts';

/**
 * Internal library of AI- and human-associated coding indicators.
 * These are statistical signals, not proof of authorship.
 * To add an indicator, append an entry to INDICATORS.
 */

export interface DetectionContext {
  files: SourceFile[];
  readme: string | null;
  commits: CommitInfo[];
  totalLines: number;
}

export interface Indicator {
  id: string;
  name: string;
  kind: 'ai' | 'human';
  weight: number;
  description: string;
  detect(ctx: DetectionContext): { strength: number; evidence: Evidence[] } | null;
}

const MAX_EVIDENCE = 4;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

const HASH_COMMENT_LANGS = new Set(['Python', 'PHP']);
const C_LIKE = new Set(['JavaScript', 'TypeScript', 'Java', 'C#', 'Go', 'Rust', 'C', 'C++', 'PHP']);

/** Returns the comment text of a line, or null when the line is not a comment. */
export function commentText(line: string, language: string): string | null {
  const t = line.trim();
  if (t.startsWith('//')) return t.replace(/^\/\/+\s?/, '');
  if (t.startsWith('/*') || (t.startsWith('*') && !t.startsWith('*/'))) return t.replace(/^\/?\*+\s?/, '');
  if (t.startsWith('<!--')) return t.replace(/^<!--\s?/, '');
  if (t.startsWith('#') && HASH_COMMENT_LANGS.has(language) && !t.startsWith('#!')) return t.replace(/^#+\s?/, '');
  return null;
}

interface LineMatch extends Evidence {
  line: number;
}

/** Scans lines (optionally comments only) and collects matches as evidence. */
function scan(files: SourceFile[], re: RegExp, commentsOnly: boolean): LineMatch[] {
  const hits: LineMatch[] = [];
  for (const file of files) {
    file.content.split('\n').forEach((line, i) => {
      const text = commentsOnly ? commentText(line, file.language) : line;
      if (text !== null && re.test(text)) hits.push({ path: file.path, line: i + 1, snippet: line.trim().slice(0, 200) });
    });
  }
  return hits;
}

/** Spreads evidence across files instead of showing four hits from one file. */
function pick(hits: LineMatch[]): Evidence[] {
  const seen = new Set<string>();
  const first = hits.filter((h) => !seen.has(h.path) && seen.add(h.path));
  return [...first, ...hits.filter((h) => !first.includes(h))].slice(0, MAX_EVIDENCE);
}

function countComments(files: SourceFile[]): number {
  let n = 0;
  for (const f of files) for (const line of f.content.split('\n')) if (commentText(line, f.language) !== null) n++;
  return n;
}

const FUNCTION_RE =
  /^\s*((export\s+)?(default\s+)?(async\s+)?function\s*\*?\s*\w+|def\s+\w+|(pub(\(\w+\))?\s+)?(async\s+)?fn\s+\w+|func\s+(\(\w+\s+\*?\w+\)\s*)?\w+|((public|private|protected|internal|static|final|virtual|override|async)\s+)+[\w<>\[\],.?]+\s+\w+\s*\()/;

function countDocumentedFunctions(files: SourceFile[]): { functions: number; documented: number; evidence: LineMatch[] } {
  let functions = 0;
  let documented = 0;
  const evidence: LineMatch[] = [];
  for (const file of files) {
    const lines = file.content.split('\n');
    lines.forEach((line, i) => {
      if (!FUNCTION_RE.test(line)) return;
      functions++;
      let prev = i - 1;
      while (prev >= 0 && /^\s*(@\w+|\[\w+)/.test(lines[prev])) prev--; // skip decorators/attributes
      const before = prev >= 0 ? lines[prev].trim() : '';
      const after = (lines[i + 1] ?? '').trim();
      const isDoc = before.endsWith('*/') || before.startsWith('///') || /^[rbu]?("""|''')/.test(after);
      if (isDoc) {
        documented++;
        evidence.push({ path: file.path, line: i + 1, snippet: line.trim().slice(0, 200) });
      }
    });
  }
  return { functions, documented, evidence };
}

export const INDICATORS: Indicator[] = [
  // ---------- AI-associated ----------
  {
    id: 'ai-placeholder-phrases',
    name: 'Tutorial / placeholder phrasing',
    kind: 'ai',
    weight: 3,
    description: 'Phrases typical of generated example code, e.g. "In a real application..." or "Replace with your actual...".',
    detect({ files }) {
      const re =
        /\b(in a real(-world)? (app|application|scenario|project|implementation)|in (a )?production,? (you|we) (would|should|might)|replace (this )?with (your|an?) (own|actual|real)|for demonstration purposes|this is a (simplified|basic|simple) (example|implementation|version)|(you|we) (can|may|might|could) (want to )?(customi[sz]e|modify|adjust|extend) this|add (more|additional) [\w\s]{1,30} as needed|your[_ -]?api[_ -]?key[_ -]?here|example usage:?|placeholder (for|implementation)|implement (actual|real) [\w\s]{1,30} here)\b/i;
      const hits = scan(files, re, false);
      return hits.length ? { strength: clamp(hits.length / 3), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'ai-narrating-comments',
    name: 'Comments that narrate obvious code',
    kind: 'ai',
    weight: 2,
    description: 'A large share of comments restate what the next line does ("Initialize the...", "Loop through...").',
    detect({ files }) {
      const re =
        /^(function to|helper function|this (function|method|class) (is used to|will|handles|returns)|initiali[sz]e (the|a|an)\b|create (a|an|the) new|define (the|a)\b|import (the )?(necessary|required)|check if (the )?|loop (through|over)|iterate (over|through)|return the\b|set up (the)?|handle (the )?\w+ (event|error|request)|get the\b|calculate the\b|update the\b|add event listener|validate (the )?input)/i;
      const hits = scan(files, re, true);
      const comments = countComments(files);
      if (hits.length < 3 || comments === 0) return null;
      return { strength: clamp((hits.length / comments) / 0.25) * clamp(hits.length / 6), evidence: pick(hits) };
    },
  },
  {
    id: 'ai-emoji-output',
    name: 'Emoji in logs and comments',
    kind: 'ai',
    weight: 2,
    description: 'Emoji status markers (✅ 🚀 ❌) inside log statements or comments.',
    detect({ files }) {
      const emoji = /[\u{1F300}-\u{1FAFF}✅❌⚠✨✔✖⏳]/u;
      const hits: LineMatch[] = [];
      for (const file of files) {
        if (file.language === 'HTML') continue;
        file.content.split('\n').forEach((line, i) => {
          const isLog = /(console\.\w+|print\(|println!?|logger\.\w+|log\.\w+|fmt\.Print|echo\s)/.test(line);
          if ((isLog || commentText(line, file.language) !== null) && emoji.test(line)) {
            hits.push({ path: file.path, line: i + 1, snippet: line.trim().slice(0, 200) });
          }
        });
      }
      return hits.length >= 2 ? { strength: clamp(hits.length / 5), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'ai-step-comments',
    name: 'Numbered step comments',
    kind: 'ai',
    weight: 1.5,
    description: 'Code split into "Step 1:", "Step 2:" comment sections.',
    detect({ files }) {
      const hits = scan(files, /^(step \d+\b|\d+\.\s+[A-Z][a-z]+ )/i, true);
      return hits.length >= 3 ? { strength: clamp(hits.length / 6), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'ai-section-banners',
    name: 'Decorative section banners',
    kind: 'ai',
    weight: 1,
    description: 'Uniform banner comments such as "// ===== Utilities =====".',
    detect({ files }) {
      const hits = scan(files, /^[=\-*#~]{4,}\s*[A-Za-z][\w\s&/()-]*[=\-*#~]{4,}\s*$/, true);
      return hits.length >= 3 ? { strength: clamp(hits.length / 8), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'ai-uniform-docstrings',
    name: 'Docstrings on nearly every function',
    kind: 'ai',
    weight: 2,
    description: 'Almost every function, including trivial ones, carries a formal doc comment.',
    detect({ files }) {
      const { functions, documented, evidence } = countDocumentedFunctions(files);
      if (functions < 8) return null;
      const ratio = documented / functions;
      return ratio > 0.6 ? { strength: clamp((ratio - 0.6) / 0.35), evidence: pick(evidence) } : null;
    },
  },
  {
    id: 'ai-generic-error-handling',
    name: 'Templated error handling',
    kind: 'ai',
    weight: 1.5,
    description: 'Repeated catch-all handlers with generic "Error ...:" messages.',
    detect({ files }) {
      const re =
        /(console\.error\(\s*['"`](error|failed)[^'"`]{0,60}:?\s*['"`]\s*,|except\s+Exception\s+as\s+\w+\s*:|print\(\s*f?["'](error|an error occurred)[^"']*\{|logger\.error\(\s*f?["'](error|failed)[^"']*:)/i;
      const hits = scan(files, re, false);
      const filesHit = new Set(hits.map((h) => h.path)).size;
      return hits.length >= 3 ? { strength: clamp(hits.length / 8) * clamp(filesHit / 3), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'ai-even-comment-density',
    name: 'Unusually even commenting across files',
    kind: 'ai',
    weight: 1.5,
    description: 'Every file is commented at almost the same rate, which is rare in organically grown code.',
    detect({ files }) {
      const sized = files.filter((f) => f.lines >= 30 && f.language !== 'HTML' && f.language !== 'CSS');
      if (sized.length < 5) return null;
      const densities = sized.map((f) => {
        let c = 0;
        for (const line of f.content.split('\n')) if (commentText(line, f.language) !== null) c++;
        return c / f.lines;
      });
      const mean = densities.reduce((a, b) => a + b, 0) / densities.length;
      if (mean < 0.08) return null;
      const sd = Math.sqrt(densities.reduce((a, d) => a + (d - mean) ** 2, 0) / densities.length);
      const cv = sd / mean;
      if (cv > 0.45) return null;
      return {
        strength: clamp((0.45 - cv) / 0.3),
        evidence: sized.slice(0, MAX_EVIDENCE).map((f, i) => ({
          path: f.path,
          snippet: `${(densities[i] * 100).toFixed(0)}% of lines are comments`,
        })),
      };
    },
  },
  {
    id: 'ai-generic-readme',
    name: 'Template-style README',
    kind: 'ai',
    weight: 1.5,
    description: 'README follows a generic template: emoji headings and stock sections (Features, Installation, Usage, Contributing, License).',
    detect({ readme }) {
      if (!readme) return null;
      const headings = readme.split('\n').map((l, i) => ({ l: l.trim(), i })).filter((h) => /^#{1,3}\s/.test(h.l));
      const stock = headings.filter((h) =>
        /(features|installation|getting started|usage|contributing|license|tech stack|prerequisites|project structure|acknowledg|table of contents|built with|made with|faq|roadmap)/i.test(h.l),
      );
      const emoji = headings.filter((h) => /[\u{1F300}-\u{1FAFF}✨⚙⚡]/u.test(h.l));
      const strength = clamp(stock.length / 6) * 0.6 + clamp(emoji.length / 3) * 0.4;
      if (strength < 0.35) return null;
      return {
        strength,
        evidence: [...emoji, ...stock.filter((h) => !emoji.includes(h))]
          .slice(0, MAX_EVIDENCE)
          .map((h) => ({ path: 'README', line: h.i + 1, snippet: h.l.slice(0, 120) })),
      };
    },
  },
  {
    id: 'ai-bulk-commit',
    name: 'Large codebase in very few commits',
    kind: 'ai',
    weight: 1.5,
    description: 'Most of the code arrived in one to three commits, with little visible iteration.',
    detect({ commits, totalLines }) {
      if (commits.length === 0 || commits.length > 3 || totalLines < 400) return null;
      return {
        strength: commits.length === 1 ? 0.8 : 0.6,
        evidence: commits.map((c) => ({ path: 'git history', snippet: `${c.date?.slice(0, 10)}: ${c.message.split('\n')[0].slice(0, 120)}` })),
      };
    },
  },

  {
    id: 'ai-jsdoc-boilerplate',
    name: 'Tag-heavy doc comments',
    kind: 'ai',
    weight: 2,
    description: 'Formal @param/@returns blocks on most functions, including trivial ones.',
    detect({ files }) {
      const tagRe = /^\s*\*?\s*@(param|arg|argument|returns?|throws?|example|template|deprecated|see)\b/;
      const tags: LineMatch[] = [];
      for (const file of files) {
        if (!['JavaScript', 'TypeScript', 'Java', 'C#', 'PHP'].includes(file.language)) continue;
        file.content.split('\n').forEach((line, i) => {
          if (tagRe.test(line)) tags.push({ path: file.path, line: i + 1, snippet: line.trim().slice(0, 200) });
        });
      }
      if (tags.length < 6) return null;
      const { functions } = countDocumentedFunctions(files);
      if (functions < 4) return null;
      const ratio = tags.length / functions;
      return ratio >= 1.2 ? { strength: clamp((ratio - 1) / 2), evidence: pick(tags) } : null;
    },
  },
  {
    id: 'ai-formal-connective-comments',
    name: 'Formal prose connectives in comments',
    kind: 'ai',
    weight: 1.5,
    description: 'Comments that open with "Note:", "Important:", "Additionally" or "This ensures…", the voice of generated explanations.',
    detect({ files }) {
      const re =
        /^(note|important|warning|tip|remember|additionally|furthermore|moreover|however|therefore|this ensures|this allows|this makes sure|make sure|be aware|keep in mind|it'?s worth noting|as a result|in summary|overall)\b[:,]?/i;
      const hits = scan(files, re, true);
      return hits.length >= 3 ? { strength: clamp(hits.length / 6), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'ai-verbose-descriptive-names',
    name: 'Over-descriptive identifiers',
    kind: 'ai',
    weight: 1.2,
    description: 'Long, fully spelled-out names such as handleUserAuthenticationSuccess, more common in generated code than in names people type by hand.',
    detect({ files }) {
      const re = /\b(?:function|const|let|var|def|fn|struct|class|interface|type)\s+([A-Za-z_$][\w$]*)/g;
      const long: LineMatch[] = [];
      let total = 0;
      let longCount = 0;
      let chars = 0;
      for (const file of files) {
        if (!['JavaScript', 'TypeScript', 'Python', 'Go', 'Rust', 'Java', 'C#', 'PHP'].includes(file.language)) continue;
        file.content.split('\n').forEach((line, i) => {
          for (const m of line.matchAll(re)) {
            const name = m[1];
            if (name.length < 4 || /^[A-Z_]+$/.test(name)) continue;
            total++;
            chars += name.length;
            if (name.length >= 16) {
              longCount++;
              if (long.length < 40) long.push({ path: file.path, line: i + 1, snippet: line.trim().slice(0, 200) });
            }
          }
        });
      }
      if (total < 30) return null;
      const mean = chars / total;
      const share = longCount / total;
      if (mean < 11.5 || share < 0.2) return null;
      return { strength: clamp((mean - 11) / 8) * clamp(share / 0.35), evidence: pick(long) };
    },
  },
  {
    id: 'ai-placeholder-todos',
    name: 'Generic placeholder TODOs',
    kind: 'ai',
    weight: 1.5,
    description: 'TODO/FIXME notes that ask for a feature in the abstract ("implement error handling"), with no owner or date.',
    detect({ files }) {
      const re =
        /\b(todo|fixme)\b[^\n]{0,20}\b(implement|add|replace|handle|configure|write|create|update|use|proper|real|actual|error handling|authentication|validation|tests?|logic|feature)\b/i;
      const owned = /\b(todo|fixme)\s*(\(\s*[A-Za-z][\w.-]{1,20}\s*\)|@[A-Za-z0-9_-]{2,}|[-:]\s*(19|20)\d{2}[-/])/i;
      const hits = scan(files, re, true).filter((h) => !owned.test(h.snippet));
      return hits.length >= 2 ? { strength: clamp(hits.length / 5), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'ai-perfect-formatting',
    name: 'Hyper-consistent formatting',
    kind: 'ai',
    weight: 1.2,
    description: 'Every file indented the same way, no trailing whitespace and no stylistic drift — typical of a single generator pass.',
    detect({ files }) {
      const code = files.filter((f) => C_LIKE.has(f.language) && f.lines >= 30);
      const totalLines = code.reduce((a, f) => a + f.lines, 0);
      if (code.length < 4 || totalLines < 400) return null;
      const drift: Evidence[] = [];
      let clean = 0;
      for (const file of code) {
        const body = file.content.split('\n');
        const tabs = body.filter((l) => /^\t/.test(l)).length;
        const trailing = body.filter((l) => /[ \t]+$/.test(l) && l.trim() !== '').length;
        const statements = body.filter((l) => l.trim() !== '' && commentText(l, file.language) === null);
        const semis = statements.length ? statements.filter((l) => /;\s*$/.test(l)).length / statements.length : 0;
        const mixedSemis = semis > 0.1 && semis < 0.9;
        if (tabs <= 1 && trailing <= 1 && !mixedSemis) clean++;
        else if (drift.length < MAX_EVIDENCE) {
          drift.push({
            path: file.path,
            snippet: `${tabs} tab-indented and ${trailing} trailing-whitespace lines${mixedSemis ? ', mixed semicolons' : ''}`,
          });
        }
      }
      const share = clean / code.length;
      if (share < 0.75) return null;
      const evidence = drift.length
        ? drift
        : code.slice(0, MAX_EVIDENCE).map((f) => ({ path: f.path, snippet: 'no tabs, no trailing whitespace, consistent punctuation' }));
      return { strength: clamp((share - 0.7) / 0.3) * 0.9, evidence };
    },
  },

  // ---------- Human-associated ----------
  {
    id: 'human-informal-comments',
    name: 'Informal or frustrated comments',
    kind: 'human',
    weight: 2.5,
    description: 'Comments with personal voice: hacks, FIXMEs, uncertainty, frustration.',
    detect({ files }) {
      const re =
        /\b(hack(y|ish)?|fixme|xxx|kludge|wtf|lol|lmao|idk|dunno|ugh|meh|whatever|damn|crap|shit|fuck\w*|no idea|not sure (why|if|how)|for some reason|don'?t touch|temp(orary)? fix|quick fix|works for now|i think|i guess|i hate|gross|janky|yolo|copied from|stolen from|from stack ?overflow|note to self|not my code|legacy code)\b/i;
      const hits = scan(files, re, true);
      return hits.length ? { strength: clamp(hits.length / 3), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'human-commented-out-code',
    name: 'Commented-out code',
    kind: 'human',
    weight: 2,
    description: 'Old code left behind in comments, a sign of trial-and-error iteration.',
    detect({ files }) {
      const re = /^\s*(([\w.$\[\]'"]+\s*(=|\+=|-=)\s*[^=].*[;)\]'"\w]\s*;?$)|((if|for|while)\s*\(.*\)\s*\{?$)|(return\s+[\w.(]+.*;$)|((console\.log|print|printf|System\.out\.println|fmt\.Println)\s*\(.*\)\s*;?$)|([\w.]+\([^)]*\);$))/;
      const hits = scan(files, re, true);
      return hits.length >= 2 ? { strength: clamp(hits.length / 8), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'human-debug-leftovers',
    name: 'Debug leftovers',
    kind: 'human',
    weight: 1.5,
    description: 'Throwaway debug output such as console.log("here") or print("test").',
    detect({ files }) {
      const re =
        /((console\.log|print|println!?|echo|fmt\.Println)\s*\(?\s*['"`](here|here\d*|test\d*|asdf\w*|hi|hello|a+|x+|debug|ok|working|it works|wtf|why|1|2|3)['"`]\s*\)?|dbg!\(|var_dump\(|\bdd\()/i;
      const hits = scan(files, re, false);
      return hits.length ? { strength: clamp(hits.length / 3), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'human-style-inconsistency',
    name: 'Organic style inconsistencies',
    kind: 'human',
    weight: 1.5,
    description: 'Mixed indentation, quote styles or naming conventions across files.',
    detect({ files }) {
      const evidence: Evidence[] = [];
      const indentStyles = new Map<string, string>();
      const quoteStyles = new Map<string, string>();
      let camel = 0;
      let snake = 0;
      for (const f of files) {
        if (f.lines < 20) continue;
        const lines = f.content.split('\n');
        const tabs = lines.filter((l) => /^\t/.test(l)).length;
        const two = lines.filter((l) => /^ {2}\S/.test(l)).length;
        const four = lines.filter((l) => /^ {4}\S/.test(l)).length;
        indentStyles.set(f.path, tabs > two + four ? 'tabs' : two > four ? '2 spaces' : '4 spaces');
        if (['JavaScript', 'TypeScript', 'Python'].includes(f.language)) {
          const single = (f.content.match(/'[^'\n]{1,40}'/g) ?? []).length;
          const double = (f.content.match(/"[^"\n]{1,40}"/g) ?? []).length;
          if (single + double > 10) quoteStyles.set(f.path, single > double ? 'single quotes' : 'double quotes');
        }
        if (['JavaScript', 'TypeScript'].includes(f.language)) {
          for (const m of f.content.matchAll(/(?:function|const|let)\s+([a-z]\w*)/g)) {
            if (/_[a-z]/.test(m[1])) snake++;
            else if (/[a-z][A-Z]/.test(m[1])) camel++;
          }
        }
      }
      let types = 0;
      for (const [label, map] of [['indentation', indentStyles], ['quote style', quoteStyles]] as const) {
        const values = new Set(map.values());
        if (values.size > 1) {
          types++;
          const shown = new Set<string>();
          for (const [path, style] of map) {
            if (shown.has(style)) continue;
            shown.add(style);
            evidence.push({ path, snippet: `${label}: ${style}` });
          }
        }
      }
      for (const f of files) {
        if (!['JavaScript', 'TypeScript'].includes(f.language) || f.lines < 40) continue;
        const statements = f.content.split('\n').filter((l) => l.trim() !== '' && commentText(l, f.language) === null);
        if (statements.length < 20) continue;
        const semis = statements.filter((l) => /;\s*$/.test(l)).length / statements.length;
        if (semis > 0.15 && semis < 0.85) {
          types++;
          evidence.push({ path: f.path, snippet: `mixed semicolon style: ${Math.round(semis * 100)}% of statements end with ";"` });
          break;
        }
      }
      const trailing = files.find((f) => f.content.split('\n').filter((l) => l.trim() !== '' && /[ \t]+$/.test(l)).length >= 3);
      if (trailing) {
        types++;
        evidence.push({ path: trailing.path, snippet: 'trailing whitespace left in place' });
      }
      if (camel >= 3 && snake >= 3) {
        types++;
        evidence.push({ path: 'JS/TS files', snippet: `${camel} camelCase vs ${snake} snake_case identifiers` });
      }
      return types ? { strength: clamp(types / 3), evidence: evidence.slice(0, MAX_EVIDENCE) } : null;
    },
  },
  {
    id: 'human-iterative-history',
    name: 'Iterative commit history',
    kind: 'human',
    weight: 2.5,
    description: 'Many commits over a long period with short, terse messages ("fix", "wip").',
    detect({ commits }) {
      if (commits.length < 10) return null;
      const times = commits.map((c) => Date.parse(c.date)).filter((t) => !Number.isNaN(t));
      const days = times.length ? (Math.max(...times) - Math.min(...times)) / 86_400_000 : 0;
      const terse = commits.filter((c) => {
        const subject = c.message.split('\n')[0].trim();
        return subject.length < 25 || /^(fix|wip|update|oops|typo|stuff|changes|test|asdf|minor)\b/i.test(subject);
      });
      const strength = clamp(commits.length / 60) * 0.4 + clamp(days / 60) * 0.3 + (terse.length / commits.length) * 0.3;
      if (strength < 0.25) return null;
      return {
        strength,
        evidence: [
          { path: 'git history', snippet: `${commits.length}${commits.length === 100 ? '+' : ''} commits over ${Math.round(days)} days` },
          ...terse.slice(0, 3).map((c) => ({ path: 'git history', snippet: `"${c.message.split('\n')[0].slice(0, 80)}"` })),
        ],
      };
    },
  },
  {
    id: 'human-sparse-comments',
    name: 'Sparse, pragmatic commenting',
    kind: 'human',
    weight: 1,
    description: 'Very few comments overall; generated code tends to be heavily commented.',
    detect({ files, totalLines }) {
      const code = files.filter((f) => f.language !== 'HTML' && f.language !== 'CSS');
      const lines = code.reduce((a, f) => a + f.lines, 0);
      if (lines < 300 || totalLines < 300) return null;
      const density = countComments(code) / lines;
      return density < 0.04
        ? { strength: clamp((0.04 - density) / 0.03), evidence: [{ path: `${code.length} files`, snippet: `${(density * 100).toFixed(1)}% of lines are comments` }] }
        : null;
    },
  },
  {
    id: 'human-non-english-comments',
    name: 'Comments in another language',
    kind: 'human',
    weight: 1.5,
    description: 'Comments written in a non-Latin script, a common trace of a human author working in their first language.',
    detect({ files }) {
      const re = /[\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;
      const hits = scan(files, re, true);
      return hits.length >= 2 ? { strength: clamp(hits.length / 6), evidence: pick(hits) } : null;
    },
  },
  {
    id: 'human-long-functions',
    name: 'Long, sprawling functions',
    kind: 'human',
    weight: 1.5,
    description: 'Functions that grew past 70 lines, typical of iterative editing rather than generated units.',
    detect({ files }) {
      const hits: LineMatch[] = [];
      let functions = 0;
      for (const file of files) {
        if (file.lines < 60) continue;
        const lines = file.content.split('\n');
        if (file.language === 'Python') {
          lines.forEach((line, i) => {
            if (!/^\s*(async\s+)?def\s+\w+/.test(line)) return;
            functions++;
            const indent = line.length - line.trimStart().length;
            let end = i + 1;
            while (end < lines.length) {
              const next = lines[end];
              if (next.trim() !== '' && next.length - next.trimStart().length <= indent) break;
              end++;
            }
            if (end - i >= 70) hits.push({ path: file.path, line: i + 1, snippet: `function spans ${end - i} lines: ${line.trim().slice(0, 120)}` });
          });
        } else if (C_LIKE.has(file.language)) {
          lines.forEach((line, i) => {
            if (!FUNCTION_RE.test(line)) return;
            functions++;
            let depth = 0;
            let opened = false;
            let end = i;
            for (; end < lines.length; end++) {
              for (const ch of lines[end]) {
                if (ch === '{') {
                  depth++;
                  opened = true;
                } else if (ch === '}') depth--;
              }
              if (opened && depth <= 0) break;
            }
            const span = Math.min(end, lines.length - 1) - i + 1;
            if (opened && span >= 70) hits.push({ path: file.path, line: i + 1, snippet: `function spans ${span} lines: ${line.trim().slice(0, 120)}` });
          });
        }
      }
      if (hits.length === 0 || functions < 4) return null;
      return { strength: clamp(hits.length / 4) * clamp(0.5 + hits.length / functions), evidence: pick(hits) };
    },
  },
  {
    id: 'human-terse-identifiers',
    name: 'Terse, abbreviated names',
    kind: 'human',
    weight: 1.2,
    description: 'Short names such as cb, tmp or res instead of fully spelled-out identifiers.',
    detect({ files }) {
      const re = /\b(?:function|const|let|var|def|fn|class|struct)\s+([A-Za-z_$][\w$]*)/g;
      const short: LineMatch[] = [];
      let total = 0;
      let shortCount = 0;
      for (const file of files) {
        if (!['JavaScript', 'TypeScript', 'Python', 'Go', 'Rust', 'Java', 'C#', 'PHP'].includes(file.language)) continue;
        file.content.split('\n').forEach((line, i) => {
          for (const m of line.matchAll(re)) {
            total++;
            if (m[1].length >= 2 && m[1].length <= 3) {
              shortCount++;
              if (short.length < 40) short.push({ path: file.path, line: i + 1, snippet: line.trim().slice(0, 200) });
            }
          }
        });
      }
      if (total < 12) return null;
      const share = shortCount / total;
      return share >= 0.2 ? { strength: clamp(share / 0.4), evidence: pick(short) } : null;
    },
  },
  {
    id: 'human-todo-ownership',
    name: 'Owned TODOs and dated notes',
    kind: 'human',
    weight: 1.2,
    description: 'TODOs tagged with a person or date, which generated placeholders rarely include.',
    detect({ files }) {
      const re =
        /\b(todo|fixme|hack)\b[^\n]{0,14}(\(\s*[A-Za-z][\w.-]{1,20}\s*\)|@[A-Za-z0-9_-]{2,}|(19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2})/i;
      const hits = scan(files, re, true);
      return hits.length ? { strength: clamp(hits.length / 3), evidence: pick(hits) } : null;
    },
  },
];

/** Runs every indicator; weak signals (strength < 0.3) are reported as uncertain. */
export function runDetection(ctx: DetectionContext): Finding[] {
  const findings: Finding[] = [];
  for (const ind of INDICATORS) {
    const result = ind.detect(ctx);
    if (!result || result.strength <= 0) continue;
    findings.push({
      id: ind.id,
      name: ind.name,
      kind: result.strength < 0.3 ? 'uncertain' : ind.kind,
      description: ind.description,
      strength: Math.round(result.strength * 100) / 100,
      weight: ind.weight,
      source: 'heuristic',
      evidence: result.evidence,
    });
  }
  return findings;
}
