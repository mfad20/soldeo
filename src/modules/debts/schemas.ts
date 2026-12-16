import { z } from 'zod';
import { parseAmountInput } from '@/lib/money';
import { normalizeCiPhone } from '@/lib/phone';
import { todayIso } from '@/lib/dates';

/** Validation de confort ; le serveur revérifie tout et fait foi. */
export const amountField = z.string().superRefine((v, ctx) => {
  const r = parseAmountInput(v);
  if (!r.ok) ctx.addIssue({ code: 'custom', message: r.error });
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide.');

export const debtFormSchema = z.object({
  direction: z.enum(['lent', 'borrowed']),
  amount: amountField,
  contactMode: z.enum(['existing', 'new']),
  contactId: z.string().optional(),
  newContactName: z.string().trim().max(80).optional(),
  newContactPhone: z.string().optional(),
  reason: z.string().trim().max(200, '200 caractères au plus.').optional(),
  comment: z.string().trim().max(1000, '1 000 caractères au plus.').optional(),
  occurredOn: isoDate.refine((d) => d <= todayIso(), 'La date ne peut pas être dans le futur.'),
  dueOn: z.union([isoDate, z.literal('')]).optional(),
}).superRefine((v, ctx) => {
  if (v.contactMode === 'existing' && !v.contactId) ctx.addIssue({ code: 'custom', path: ['contactId'], message: 'Choisissez un contact.' });
  if (v.contactMode === 'new' && !v.newContactName) ctx.addIssue({ code: 'custom', path: ['newContactName'], message: 'Saisissez un nom.' });
  if (v.contactMode === 'new' && v.newContactPhone?.trim()) {
    const p = normalizeCiPhone(v.newContactPhone);
    if (!p.ok) ctx.addIssue({ code: 'custom', path: ['newContactPhone'], message: p.error });
  }
  if (v.dueOn && v.dueOn < v.occurredOn) ctx.addIssue({ code: 'custom', path: ['dueOn'], message: 'L’échéance ne peut pas précéder la date.' });
});
export type DebtFormValues = z.infer<typeof debtFormSchema>;

export const repaymentSchema = z.object({
  amount: amountField,
  paidOn: isoDate.refine((d) => d <= todayIso(), 'La date ne peut pas être dans le futur.'),
  note: z.string().trim().max(300).optional(),
});
export type RepaymentValues = z.infer<typeof repaymentSchema>;
