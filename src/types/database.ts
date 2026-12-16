/**
 * Types des lignes lues via l'API. À remplacer par la sortie de
 * `supabase gen types typescript --project-id <id> > src/types/database.ts`
 * une fois le projet de préproduction créé (voir INSTALLATION.md).
 * Les montants (bigint en base) arrivent en nombres : plafond 10^12 < 2^53.
 */
export type DebtDirection = 'lent' | 'borrowed';
export type DebtDisplayStatus = 'ongoing' | 'overdue' | 'repaid' | 'cancelled';
export type MemberRole = 'admin' | 'member';
export type MemberStatus = 'active' | 'left' | 'removed';
export type SplitMethod = 'equal' | 'custom';
export type SettlementStatus = 'pending_confirmation' | 'confirmed' | 'rejected' | 'cancelled';

export interface Profile {
  id: string;
  phone_e164: string | null;
  first_name: string | null;
  last_name: string | null;
  avatar_path: string | null;
  preferred_currency: string;
  country_code: string | null;
  created_at: string;
}

export interface Contact {
  id: string;
  owner_id: string;
  display_name: string;
  phone_e164: string | null;
  note: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface Debt {
  id: string;
  owner_id: string;
  direction: DebtDirection;
  contact_id: string;
  counterparty_name: string;
  principal_amount: number;
  currency: string;
  reason: string | null;
  comment: string | null;
  occurred_on: string;
  due_on: string | null;
  lifecycle_status: 'active' | 'cancelled';
  cancelled_at: string | null;
  cancel_reason: string | null;
  replaces_debt_id: string | null;
  version: number;
  created_at: string;
}

export interface DebtBalance {
  debt_id: string;
  owner_id: string;
  direction: DebtDirection;
  contact_id: string;
  counterparty_name: string;
  currency: string;
  reason: string | null;
  occurred_on: string;
  due_on: string | null;
  lifecycle_status: 'active' | 'cancelled';
  replaces_debt_id: string | null;
  version: number;
  created_at: string;
  principal_amount: number;
  repaid_amount: number;
  remaining_amount: number;
  display_status: DebtDisplayStatus;
}

export interface DebtRepayment {
  id: string;
  debt_id: string;
  amount: number;
  paid_on: string;
  note: string | null;
  source: 'declared' | 'provider_confirmed';
  status: 'valid' | 'reversed';
  reversed_at: string | null;
  reversal_reason: string | null;
  carried_from_id: string | null;
  created_at: string;
}

export interface ExpenseGroup {
  id: string;
  name: string;
  description: string | null;
  image_path: string | null;
  currency: string;
  created_by: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface GroupMember {
  id: string;
  group_id: string;
  user_id: string | null;
  display_name: string;
  role: MemberRole;
  status: MemberStatus;
  joined_at: string;
}

export interface GroupInvitation {
  id: string;
  group_id: string;
  claim_member_id: string | null;
  expires_at: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'revoked';
  accepted_at: string | null;
  created_at: string;
}

export interface Expense {
  id: string;
  group_id: string;
  title: string;
  amount: number;
  currency: string;
  category: string;
  paid_by_member_id: string;
  created_by_member_id: string;
  expense_date: string;
  split_method: SplitMethod;
  description: string | null;
  status: 'active' | 'cancelled';
  cancel_reason: string | null;
  replaces_expense_id: string | null;
  version: number;
  created_at: string;
}

export interface ExpenseSplit { id: string; expense_id: string; member_id: string; share_amount: number }

export interface GroupSettlement {
  id: string;
  group_id: string;
  from_member_id: string;
  to_member_id: string;
  amount: number;
  currency: string;
  settled_on: string;
  note: string | null;
  recorded_by_member_id: string;
  status: SettlementStatus;
  rejection_reason: string | null;
  cancel_reason: string | null;
  created_at: string;
}

export interface MemberBalance {
  member_id: string;
  user_id: string | null;
  display_name: string;
  status: MemberStatus;
  paid: number;
  owed: number;
  settled_out: number;
  settled_in: number;
  net: number;
}

export interface SettlementSuggestion { from_member_id: string; to_member_id: string; amount: number }

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPreferences {
  user_id: string;
  due_reminders: boolean;
  reminder_days_before: number[];
  group_activity: boolean;
  web_push: boolean;
}

export interface ExpenseCategory { code: string; label_fr: string; sort_order: number }

export interface Entitlements {
  plan_code: string;
  plan_name: string;
  is_premium: boolean;
  premium_until: string | null;
  limits: { active_debts: number | null; active_groups: number | null; history_days: number | null; exports: boolean };
  usage: { active_debts: number; active_groups: number };
}

export interface PublicPlan {
  code: string;
  name: string;
  price_amount: number;
  currency: string;
  billing_interval: 'month' | 'year' | null;
  limits: Entitlements['limits'];
  features: string[];
}

export interface HistoryEntry {
  occurred_on: string;
  created_at: string;
  kind: 'debt' | 'repayment' | 'expense' | 'settlement';
  entity_id: string;
  parent_id: string | null;
  group_id: string | null;
  group_name: string | null;
  title: string;
  amount: number;
  currency: string;
  direction: string;
  status: string;
}
