export type QaSeverity = 'error' | 'warning' | 'info';

export interface EmailIssue {
  ruleId: string;
  severity: QaSeverity;
  title: string;
  detail: string;
  fix: string;
  snippet?: string | undefined;
}

export interface EmailReport {
  target: string;
  byteSize: number;
  passed: boolean;
  counts: {
    error: number;
    warning: number;
    info: number;
  };
  issues: EmailIssue[];
}

export interface CapturedEmail {
  id: string;
  receivedAt: string;
  from: string;
  to: string[];
  subject: string;
  headers: Record<string, string>;
  raw: string;
  html: string;
  text: string;
  qa: EmailReport;
}
