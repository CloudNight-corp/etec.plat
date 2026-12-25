/**
 * Block Б-33 «Видимость по статусу» — reusable, configurable visibility policy.
 * Enforces on the server who can see/open/count a document/statement at each status.
 * Default policy for GradeStatement:
 * - DRAFT: visible ONLY to its author teacher (and ADMIN for support with draft banner, NEVER in Summary/Transcript/GPA!).
 * - SUBMITTED / APPROVED: visible to all authorized roles and included in Summary/Transcript/GPA.
 */

export type EntityStatusLike = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | string;

export interface VisibilityPolicyConfig {
  /** Statuses considered officially submitted/published (visible to all authorized roles & summaries). */
  publishedStatuses: string[];
  /** Roles that can inspect a DRAFT for support (still NEVER included in summary/transcript/GPA!). */
  supportInspectDraftRoles: string[];
}

export const STATEMENT_VISIBILITY_POLICY: VisibilityPolicyConfig = {
  publishedStatuses: ['SUBMITTED', 'APPROVED'],
  supportInspectDraftRoles: ['ADMIN'],
};

export function isStatusPublished(
  status: EntityStatusLike,
  policy: VisibilityPolicyConfig = STATEMENT_VISIBILITY_POLICY
): boolean {
  return policy.publishedStatuses.includes(status);
}

/**
 * Checks whether a user may open/view a specific statement (including by direct URL / API request).
 * Returns `{ allowed: boolean, isSupportDraftView: boolean, reason?: string }`.
 */
export function canUserViewStatement(params: {
  userId: string;
  userRole: string;
  statementStatus: EntityStatusLike;
  streamTeacherId: string;
  isManualRegistrarDraft?: boolean;
  policy?: VisibilityPolicyConfig;
}): {
  allowed: boolean;
  isSupportDraftView: boolean;
  reason?: string;
} {
  const policy = params.policy ?? STATEMENT_VISIBILITY_POLICY;
  if (isStatusPublished(params.statementStatus, policy)) {
    // Director sees APPROVED + SUBMITTED (or only published)
    if (params.userRole === 'STUDENT' || params.userRole === 'PARENT') {
      return { allowed: true, isSupportDraftView: false };
    }
    if (
      (params.userRole === 'TEACHER' || params.userRole === 'CURATOR') &&
      params.streamTeacherId !== params.userId
    ) {
      return {
        allowed: false,
        isSupportDraftView: false,
        reason: 'Нет доступа к чужой ведомости',
      };
    }
    return { allowed: true, isSupportDraftView: false };
  }

  // DRAFT (or returned for rework):
  // 1) Author teacher always sees & edits their own draft
  if (params.streamTeacherId === params.userId) {
    return { allowed: true, isSupportDraftView: false };
  }
  // 2) Manual archival drafts created directly by Registrar/Dept Head (`MAN-*`)
  if (
    params.isManualRegistrarDraft &&
    ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(params.userRole)
  ) {
    return { allowed: true, isSupportDraftView: false };
  }
  // 3) Superadmin can open draft to help teacher (clearly marked "Черновик, ещё не сдана")
  if (policy.supportInspectDraftRoles.includes(params.userRole)) {
    return { allowed: true, isSupportDraftView: true };
  }

  return {
    allowed: false,
    isSupportDraftView: false,
    reason: 'Ведомость ещё не сдана преподавателем',
  };
}
