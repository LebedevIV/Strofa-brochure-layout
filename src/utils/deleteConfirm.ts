export const DELETE_CONFIRM_WORD_RU = 'УДАЛИТЬ';

function normalizePhrase(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru-RU');
}

export interface DeleteConfirmationSpec {
  /** Word or phrase the user must type to confirm permanent deletion. */
  requiredText: string;
  /** True when an admin is deleting someone else's project (requires typing its title). */
  requiresProjectTitle: boolean;
  /** True when an admin is removing an email from the creator allowlist (requires typing that email). */
  requiresEmail?: boolean;
}

/**
 * Pure confirmation phrase resolver:
 * - Own projects: user types `УДАЛИТЬ`.
 * - Admin deleting another user's project: admin types the exact project title
 *   to guard against muscle-memory mistakes on the wrong card.
 */
export function getDeleteConfirmationSpec(
  projectTitle: string,
  isForeignAdminDelete: boolean
): DeleteConfirmationSpec {
  const cleanTitle = projectTitle.trim();
  if (isForeignAdminDelete && cleanTitle.length > 0) {
    return {
      requiredText: cleanTitle,
      requiresProjectTitle: true,
    };
  }
  return {
    requiredText: DELETE_CONFIRM_WORD_RU,
    requiresProjectTitle: false,
  };
}

/**
 * Pure confirmation resolver for removing a creator from the admin allowlist:
 * admin must type the exact creator email to prevent accidental removal.
 */
export function getCreatorDeleteConfirmationSpec(email: string): DeleteConfirmationSpec {
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail.length > 0) {
    return {
      requiredText: cleanEmail,
      requiresProjectTitle: false,
      requiresEmail: true,
    };
  }
  return {
    requiredText: DELETE_CONFIRM_WORD_RU,
    requiresProjectTitle: false,
    requiresEmail: false,
  };
}

/**
 * Case-insensitive, whitespace-normalized match so mobile auto-capitalization
 * does not cause frustrating rejections while still forcing deliberate typing.
 */
export function doesDeleteConfirmationMatch(
  input: string,
  spec: DeleteConfirmationSpec
): boolean {
  const normalizedInput = normalizePhrase(input);
  const normalizedTarget = normalizePhrase(spec.requiredText);
  return normalizedTarget.length > 0 && normalizedInput === normalizedTarget;
}
