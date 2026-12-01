// The two "View as" roles. Dynamic Data Masking decides what each one sees of customer PII.
export type RoleId = 'banker' | 'marketing';
export const ROLES: Record<RoleId, { label: string; short: string; role: string; note: string; policy: string }> = {
  banker: { label: 'Relationship banker', short: 'Banker', role: 'C360_BANKER_ROLE', note: 'Sees customer names, email, phone and date of birth', policy: 'names, email, phone and date of birth visible' },
  marketing: { label: 'Marketing analyst', short: 'Marketing', role: 'C360_MARKETING_ROLE', note: 'PII masked: first initial, no email or phone, birth year only', policy: 'first initial only, email and phone hidden, birth year only' },
};
export const ROLE_IDS: RoleId[] = ['banker', 'marketing'];
export const isRole = (v: unknown): v is RoleId => v === 'banker' || v === 'marketing';
