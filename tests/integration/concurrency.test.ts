import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { asService, asUser, createUser, errorCode, newPool, resetDatabase } from './db';

let pool: pg.Pool;

beforeAll(() => {
  resetDatabase();
  pool = newPool();
});
afterAll(async () => { await pool.end(); });

async function newDebt(uid: string, amount: number): Promise<string> {
  const [row] = await asUser<{ id: string }>(pool, uid,
    `select (create_debt('lent', $1, 'XOF', current_date, $2, p_new_contact_name => 'Kouassi')).id`,
    [amount, crypto.randomUUID()]);
  return row!.id;
}

describe('Opérations simultanées (scénario 14)', () => {
  it('deux remboursements de 10 000 en parallèle sur un restant de 15 000 : un accepté, un refusé', async () => {
    const uid = await createUser(pool);
    const debt = await newDebt(uid, 20000);
    await asUser(pool, uid, `select record_debt_repayment($1, 5000, current_date, $2)`, [debt, crypto.randomUUID()]);
    const results = await Promise.allSettled([1, 2].map(() =>
      asUser(pool, uid, `select record_debt_repayment($1, 10000, current_date, $2)`, [debt, crypto.randomUUID()])));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(errorCode(rejected.reason)).toBe('SOLDEO_REPAYMENT_EXCEEDS_REMAINING');
    const [bal] = await asUser<{ remaining_amount: string }>(pool, uid, 'select remaining_amount from debt_balances where debt_id = $1', [debt]);
    expect(Number(bal!.remaining_amount)).toBe(5000);
  });

  it('même clé d’idempotence envoyée deux fois en parallèle : une seule dette', async () => {
    const uid = await createUser(pool);
    const key = crypto.randomUUID();
    const sql = `select (create_debt('borrowed', 7000, 'XOF', current_date, $1, p_new_contact_name => 'Awa')).id`;
    const [a, b] = await Promise.all([asUser<{ id: string }>(pool, uid, sql, [key]), asUser<{ id: string }>(pool, uid, sql, [key])]);
    expect(a[0]!.id).toBe(b[0]!.id);
    const rows = await asUser(pool, uid, 'select id from debts');
    expect(rows).toHaveLength(1);
  });

  it('dix créations parallèles ne dépassent pas la limite gratuite de 10 dettes actives', async () => {
    const uid = await createUser(pool);
    for (let i = 0; i < 5; i++) await newDebt(uid, 100);
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => newDebt(uid, 100)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
    const rows = await asUser(pool, uid, "select id from debts where lifecycle_status = 'active'");
    expect(rows).toHaveLength(10);
  });

  it('une invitation acceptée simultanément par deux personnes ne sert qu’une fois', async () => {
    const admin = await createUser(pool, 'Admin');
    const [g] = await asUser<{ id: string }>(pool, admin, `select (create_group('G', 'XOF', $1)).id`, [crypto.randomUUID()]);
    const [inv] = await asUser<{ token: string }>(pool, admin, `select create_invitation($1) ->> 'token' as token`, [g!.id]);
    const u1 = await createUser(pool);
    const u2 = await createUser(pool);
    const results = await Promise.allSettled([u1, u2].map((u) => asUser(pool, u, 'select accept_invitation($1)', [inv!.token])));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(errorCode((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason)).toBe('SOLDEO_INVITATION_USED');
    const members = await asUser(pool, admin, 'select id from group_members where group_id = $1', [g!.id]);
    expect(members).toHaveLength(2);
  });

  it('deux règlements simultanés ne dépassent pas la dette nette', async () => {
    const a = await createUser(pool, 'A');
    const b = await createUser(pool, 'B');
    const [g] = await asUser<{ id: string }>(pool, a, `select (create_group('G', 'XOF', $1)).id`, [crypto.randomUUID()]);
    const [inv] = await asUser<{ token: string }>(pool, a, `select create_invitation($1) ->> 'token' as token`, [g!.id]);
    await asUser(pool, b, 'select accept_invitation($1)', [inv!.token]);
    const [ids] = await asUser<{ ma: string; mb: string }>(pool, a,
      `select (select id from group_members where group_id = $1 and user_id = $2) as ma,
              (select id from group_members where group_id = $1 and user_id = $3) as mb`, [g!.id, a, b]);
    await asUser(pool, a, `select create_expense($1, 'Repas', 20000, $2, current_date, 'equal', $4, p_participants => array[$2, $3]::uuid[])`,
      [g!.id, ids!.ma, ids!.mb, crypto.randomUUID()]);
    // B doit 10 000 à A ; A (bénéficiaire) déclare deux fois 8 000 en parallèle.
    const results = await Promise.allSettled([1, 2].map(() =>
      asUser(pool, a, `select record_settlement($1, $2, $3, 8000, current_date, $4, p_force => true)`,
        [g!.id, ids!.mb, ids!.ma, crypto.randomUUID()])));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [bal] = await asUser<{ net: string }>(pool, a, 'select net from group_member_balances where member_id = $1', [ids!.mb]);
    expect(Number(bal!.net)).toBe(-2000);
  });

  it('deux webhooks « succès » simultanés : une seule activation', async () => {
    const uid = await createUser(pool);
    const [pay] = await asService<{ id: string }>(pool,
      `select (billing.create_payment_intent($1, 'premium_monthly', $2, 'mock')).id`, [uid, crypto.randomUUID()]);
    await asService(pool, `select billing.mark_payment_processing($1, 'MOCK-TX', 'https://example.test/pay')`, [pay!.id]);
    await Promise.all([1, 2].map(() =>
      asService(pool, `select billing.apply_payment_result($1, 'succeeded', 1000, 'XOF', 'MOCK-TX')`, [pay!.id])));
    const subs = await asService(pool, 'select id from billing.subscriptions where payment_id = $1', [pay!.id]);
    expect(subs).toHaveLength(1);
  });
});
