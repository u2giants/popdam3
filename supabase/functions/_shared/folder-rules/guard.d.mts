export interface GuardReport {
  target_max_path: number;
  files_checked: number;
  folders_checked: number;
  files_over: number;
  rule_breaking_total: number;
  over_length_total: number;
  attention_total: number;
  rule_breaking: {
    depth: number;
    old_path: string;
    new_path: string;
    rule: string;
    chars_saved: number;
  }[];
  over_length: {
    folder: string;
    files_over: number;
    longest: number;
    longest_after_rules: number;
    suggested_path: string;
  }[];
  attention: {
    kind: string;
    old_path: string;
    proposed: string;
    note: string;
  }[];
}

export function folderGuard(files: string[], rules: unknown, opts?: { limit?: number }): GuardReport;
