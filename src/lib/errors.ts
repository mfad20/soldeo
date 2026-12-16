import { formatMoney } from './money';

/** Codes d'erreur stables levés par les fonctions SQL → messages en français. */
const MESSAGES: Record<string, string | ((detail: string) => string)> = {
  SOLDEO_NOT_AUTHENTICATED: 'Votre session a expiré. Reconnectez-vous.',
  SOLDEO_PROFILE_NOT_FOUND: 'Profil introuvable. Reconnectez-vous.',
  SOLDEO_FORBIDDEN: 'Action non autorisée.',
  SOLDEO_IDEMPOTENCY_KEY_REQUIRED: 'Erreur technique : rechargez la page puis réessayez.',
  SOLDEO_IDEMPOTENCY_KEY_REUSED: 'Erreur technique : rechargez la page puis réessayez.',
  SOLDEO_VERSION_CONFLICT: 'Cette opération a été modifiée entre-temps. Rechargez la page pour voir la dernière version.',
  SOLDEO_INVALID_AMOUNT: 'Montant invalide : un nombre entier de FCFA supérieur à 0.',
  SOLDEO_INVALID_CURRENCY: 'Devise non prise en charge.',
  SOLDEO_INVALID_DATE: 'Date invalide (pas de date future, ni antérieure à l’opération d’origine).',
  SOLDEO_DUE_BEFORE_DATE: 'L’échéance ne peut pas précéder la date de l’opération.',
  SOLDEO_INVALID_DIRECTION: 'Indiquez s’il s’agit d’un prêt ou d’un emprunt.',
  SOLDEO_INVALID_PHONE: 'Numéro de téléphone invalide.',
  SOLDEO_REASON_REQUIRED: 'Indiquez un motif (3 caractères au moins).',
  SOLDEO_NAME_REQUIRED: 'Le nom est obligatoire.',
  SOLDEO_TITLE_REQUIRED: 'Le titre est obligatoire.',
  SOLDEO_CONTACT_REQUIRED: 'Choisissez un contact ou saisissez un nom.',
  SOLDEO_CONTACT_NOT_FOUND: 'Contact introuvable.',
  SOLDEO_CONTACT_ARCHIVED: 'Ce contact est archivé.',
  SOLDEO_DEBT_NOT_FOUND: 'Dette introuvable.',
  SOLDEO_DEBT_CANCELLED: 'Cette dette est annulée.',
  SOLDEO_DEBT_ALREADY_REPAID: 'Cette dette est déjà entièrement remboursée.',
  SOLDEO_DEBT_HAS_REPAYMENTS: 'Le montant ne peut plus être modifié directement : utilisez « Corriger le montant ».',
  SOLDEO_REPAYMENT_EXCEEDS_REMAINING: (d) => `Le remboursement dépasse le restant dû${d ? ` (${formatMoney(Number(d))})` : ''}.`,
  SOLDEO_REPAYMENT_NOT_FOUND: 'Remboursement introuvable.',
  SOLDEO_REPAYMENT_ALREADY_REVERSED: 'Ce remboursement a déjà été contrepassé.',
  SOLDEO_REPAYMENT_IMMUTABLE: 'Un remboursement ne peut pas être modifié.',
  SOLDEO_AMOUNT_BELOW_REPAID: (d) => `Le nouveau montant ne peut pas être inférieur au déjà remboursé${d ? ` (${formatMoney(Number(d))})` : ''}.`,
  SOLDEO_PLAN_LIMIT_DEBTS: (d) => `L’offre gratuite est limitée à ${d || 10} dettes actives. Passez au Premium pour en ajouter.`,
  SOLDEO_PLAN_LIMIT_GROUPS: (d) => `L’offre gratuite est limitée à ${d || 3} groupes actifs. Passez au Premium pour en créer.`,
  SOLDEO_PLAN_EXPORT_PREMIUM: 'Les exports sont réservés au Premium.',
  SOLDEO_GROUP_NOT_FOUND: 'Groupe introuvable, ou vous n’en êtes plus membre.',
  SOLDEO_GROUP_ARCHIVED: 'Ce groupe est archivé.',
  SOLDEO_ADMIN_REQUIRED: 'Seul un administrateur du groupe peut faire cela.',
  SOLDEO_GROUP_NEEDS_ADMIN: 'Le groupe doit garder au moins un administrateur. Nommez-en un autre d’abord.',
  SOLDEO_GROUP_CURRENCY_LOCKED: 'La devise ne peut plus changer : le groupe contient déjà des opérations.',
  SOLDEO_GROUP_BALANCES_NOT_ZERO: 'Tous les soldes doivent être à zéro avant d’archiver le groupe.',
  SOLDEO_GROUP_TOO_MANY_MEMBERS: 'Un groupe compte 50 membres au plus.',
  SOLDEO_MEMBER_NOT_FOUND: 'Membre introuvable.',
  SOLDEO_MEMBER_NOT_IN_GROUP: 'Un des membres choisis ne fait pas (ou plus) partie du groupe.',
  SOLDEO_MEMBER_BALANCE_NOT_ZERO: (d) => `Le solde doit être nul pour quitter le groupe${d ? ` (solde actuel : ${formatMoney(Number(d))})` : ''}.`,
  SOLDEO_MEMBER_HAS_PENDING_SETTLEMENTS: 'Des règlements sont en attente de confirmation : traitez-les d’abord.',
  SOLDEO_CLAIM_MEMBER_INVALID: 'Ce membre a déjà été rattaché à un compte.',
  SOLDEO_ALREADY_MEMBER: 'Vous êtes déjà membre de ce groupe.',
  SOLDEO_INVITATION_INVALID: 'Ce lien d’invitation n’est pas valide.',
  SOLDEO_INVITATION_EXPIRED: 'Ce lien d’invitation a expiré. Demandez-en un nouveau.',
  SOLDEO_INVITATION_REVOKED: 'Ce lien d’invitation a été révoqué.',
  SOLDEO_INVITATION_USED: 'Ce lien d’invitation a déjà été utilisé. Chaque lien ne sert qu’une fois.',
  SOLDEO_INVITATION_NOT_PENDING: 'Cette invitation n’est plus en attente.',
  SOLDEO_INVITATION_CONFLICT: 'Vous avez déjà fait partie de ce groupe : demandez un lien simple à l’administrateur.',
  SOLDEO_TOO_MANY_INVITATIONS: 'Trop d’invitations en attente. Révoquez-en quelques-unes.',
  SOLDEO_EXPENSE_NOT_FOUND: 'Dépense introuvable.',
  SOLDEO_EXPENSE_CANCELLED: 'Cette dépense est annulée.',
  SOLDEO_EXPENSE_FORBIDDEN: 'Seul l’auteur de la dépense ou un administrateur peut la modifier.',
  SOLDEO_EXPENSE_IMMUTABLE: 'Une dépense enregistrée ne se modifie pas directement.',
  SOLDEO_INVALID_CATEGORY: 'Catégorie inconnue.',
  SOLDEO_INVALID_SPLIT_METHOD: 'Mode de répartition inconnu.',
  SOLDEO_PARTICIPANTS_REQUIRED: 'Choisissez au moins un participant.',
  SOLDEO_DUPLICATE_PARTICIPANT: 'Un participant apparaît deux fois.',
  SOLDEO_INVALID_SHARE: 'Chaque part doit être un nombre entier de FCFA, et au moins une part doit être positive.',
  SOLDEO_SHARES_SUM_MISMATCH: 'La somme des parts doit être égale au montant de la dépense.',
  SOLDEO_SPLITS_SUM_MISMATCH: 'La somme des parts doit être égale au montant de la dépense.',
  SOLDEO_CURRENCY_MISMATCH: 'La devise doit être celle du groupe.',
  SOLDEO_INVALID_SETTLEMENT_MEMBERS: 'Choisissez deux membres différents.',
  SOLDEO_SETTLEMENT_EXCEEDS_BALANCE: (d) => `Ce montant dépasse ce qui est dû${d ? ` (au plus ${formatMoney(Number(d))})` : ''}.`,
  SOLDEO_SETTLEMENT_FORBIDDEN: 'Seuls le payeur et le bénéficiaire peuvent déclarer ou confirmer ce règlement.',
  SOLDEO_SETTLEMENT_DUPLICATE: 'Un règlement identique a déjà été déclaré récemment. Confirmez-le plutôt que d’en créer un nouveau.',
  SOLDEO_SETTLEMENT_NOT_FOUND: 'Règlement introuvable.',
  SOLDEO_SETTLEMENT_NOT_PENDING: 'Ce règlement n’est plus en attente.',
  SOLDEO_SETTLEMENT_NOT_CANCELLABLE: 'Ce règlement ne peut plus être annulé.',
  SOLDEO_SETTLEMENT_IMMUTABLE: 'Un règlement ne se modifie pas.',
  SOLDEO_INVARIANT_BROKEN: 'Incohérence détectée dans les soldes. L’équipe Soldeo a été alertée.',
  SOLDEO_PAYMENT_NOT_FOUND: 'Paiement introuvable.',
  SOLDEO_PLAN_NOT_FOUND: 'Offre indisponible.',
  SOLDEO_PAYMENT_INVALID_TRANSITION: 'Ce paiement ne peut plus changer d’état.',
  SOLDEO_PAYMENT_NOT_SUCCEEDED: 'Le paiement n’est pas confirmé.',
  SOLDEO_AUDIT_IMMUTABLE: 'Action non autorisée.',
  // Edge Functions
  SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE: 'Le paiement Mobile Money est momentanément indisponible. Réessayez plus tard.',
  SOLDEO_INVALID_INPUT: 'Demande invalide : rechargez la page puis réessayez.',
  SOLDEO_INVALID_JSON: 'Demande invalide : rechargez la page puis réessayez.',
  SOLDEO_PAYLOAD_TOO_LARGE: 'Demande trop volumineuse.',
  SOLDEO_METHOD_NOT_ALLOWED: 'Une erreur est survenue. Réessayez.',
  SOLDEO_SERVER_MISCONFIGURED: 'Service momentanément indisponible. Réessayez plus tard.',
  SOLDEO_INTERNAL: 'Une erreur est survenue. Réessayez.',
};

export class AppError extends Error {
  constructor(message: string, readonly code: string | null = null, readonly detail: string | null = null) {
    super(message);
    this.name = 'AppError';
  }
}

interface ErrorLike { message?: unknown; details?: unknown; code?: unknown; status?: unknown }

/** Convertit toute erreur (PostgREST, Auth, réseau) en message français affichable. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const e = (err ?? {}) as ErrorLike;
  const message = typeof e.message === 'string' ? e.message : '';
  const detail = typeof e.details === 'string' ? e.details : null;
  const code = /^SOLDEO_[A-Z_]+$/.test(message) ? message : null;
  if (code) {
    const m = MESSAGES[code];
    const text = typeof m === 'function' ? m(detail ?? '') : (m ?? 'Opération refusée.');
    return new AppError(text, code, detail);
  }
  if (e.code === '42501') return new AppError('Action non autorisée.', 'FORBIDDEN');
  if (/fetch|network|Failed to fetch|NetworkError/i.test(message)) {
    return new AppError('Connexion impossible. Vérifiez votre réseau puis réessayez.', 'NETWORK');
  }
  if (/otp.*expired|token has expired/i.test(message)) return new AppError('Code expiré. Demandez un nouveau code.', 'OTP_EXPIRED');
  if (/invalid.*(otp|token)|token.*invalid/i.test(message)) return new AppError('Code incorrect.', 'OTP_INVALID');
  if (/rate limit|too many|security purposes/i.test(message)) {
    return new AppError('Trop de tentatives. Patientez une minute avant de réessayer.', 'RATE_LIMIT');
  }
  if (/JWT|session/i.test(message)) return new AppError('Votre session a expiré. Reconnectez-vous.', 'SESSION');
  return new AppError('Une erreur est survenue. Réessayez.', 'UNKNOWN');
}

export function errorMessage(err: unknown): string {
  return toAppError(err).message;
}

export const KNOWN_ERROR_CODES = Object.keys(MESSAGES);
