export type Severity = "critical" | "high" | "medium" | "low";
export interface DiffLine { op: " " | "+" | "-"; text: string }
export interface DiffHunk { oldStart: number; newStart: number; lines: DiffLine[] }
export interface DiffFile { path: string; hunks: DiffHunk[] }
export interface Signal { severity: "high" | "medium" | "low"; file: string; title: string; detail: string; keywords: string[] }
export interface ChangeResult { parsed: DiffFile[]; files: { path: string; added: number; removed: number }[]; functions: string[]; signals: Signal[]; tokens: string[] }
export interface ModuleMap { files: (path: string) => string | null; consumers: Record<string, string[]>; apis?: Record<string, string[]> }
export interface ImpactResult { changed: string[]; modules: { module: string; depth: number; apis: string[] }[]; unmapped: string[] }
export interface Defect { id: string; module: string; severity: Severity; verified: boolean; title: string; description: string; tests: string[] }
export interface Match { id: string; title: string; module: string; severity: Severity; tests: string[]; lexical: number; score: number; used: boolean }
export interface RegisteredTest { id: string; file: string; modules: string[]; smoke: boolean; critical: boolean }
export interface SelectedTest extends RegisteredTest { reasons: string[]; selected: boolean }
export interface TestCaseResult { testId: string | null; file: string; name: string; status: "pass" | "fail"; ms: number; error?: string }
export interface RunEvidence { results: TestCaseResult[]; infraError?: string | null }
export interface Policy { weights: { tests: number; change: number; history: number; coverage: number; performance: number }; bands: { review: number; noGo: number } }
export type Decision = "GO" | "REVIEW" | "NO_GO" | "INCOMPLETE";
export interface Outcome { id: string; critical: boolean; status: "pass" | "fail" | "missing"; cases: TestCaseResult[] }
export interface Verdict { decision: Decision; risk: number; readiness: number; parts: { key: string; weight: number; signal: number; points: number }[]; outcomes: Outcome[]; reasons: { kind: string; text: string }[]; uncovered: string[] }
export interface Report { title: string; generatedAt: string; commit: string; change: Omit<ChangeResult, "parsed" | "tokens">; impact: ImpactResult; matches: Match[]; verdict: Verdict }
export const DEFAULT_POLICY: Policy = { weights: { tests: 30, change: 25, history: 20, coverage: 15, performance: 10 }, bands: { review: 40, noGo: 65 } };
