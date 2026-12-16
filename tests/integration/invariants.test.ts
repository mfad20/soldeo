import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type pg from 'pg';
import { asUser, createUser, newPool, resetDatabase } from './db';

let pool: pg.Pool;
beforeAll(() => { resetDatabase(); pool = newPool(); });
afterAll(async () => { await pool.end(); });

type Op =
  | { kind: 'expense'; payer: number; amount: number; participants: number[]; custom: boolean }
  | { kind: 'cancel'; index: number }
  | { kind: 'settle'; ratio: number }
  | { kind: 'cancelSettlement'; index: number };

const opArb = (n: number): fc.Arbitrary<Op> => fc.oneof(
  { weight: 5, arbitrary: fc.record({
    kind: fc.constant('expense' as const), payer: fc.nat(n - 1), amount: fc.integer({ min: 1, max: 5_000_000 }),
    participants: fc.uniqueArray(fc.nat(n - 1), { minLength: 1, maxLength: n }), custom: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('cancel' as const), index: fc.nat(20) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('settle' as const), ratio: fc.double({ min: 0.1, max: 1, noNaN: true }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('cancelSettlement' as const), index: fc.nat(20) }) },
);

describe('Invariants financiers sur des séquences aléatoires', () => {
  it('somme des soldes = 0, somme des parts = montant, propositions qui soldent tout le monde', async () => {
    await fc.assert(fc.asyncProperty(fc.integer({ min: 3, max: 10 }).chain((n) => fc.tuple(fc.constant(n), fc.array(opArb(n), { minLength: 5, maxLength: 25 }))),
      async ([n, ops]) => {
        const admin = await createUser(pool, 'Admin');
        const [g] = await asUser<{ id: string }>(pool, admin, `select (create_group('Prop', 'XOF', $1)).id`, [crypto.randomUUID()]);
        const gid = g!.id;
        const [me] = await asUser<{ id: string }>(pool, admin, 'select id from group_members where group_id = $1', [gid]);
        const members = [me!.id];
        for (let i = 1; i < n; i++) {
          const [m] = await asUser<{ id: string }>(pool, admin, `select (add_placeholder_member($1, $2)).id`, [gid, `P${i}`]);
          members.push(m!.id);
        }
        const expenses: string[] = [];
        const settlements: string[] = [];
        for (const op of ops) {
          try {
            if (op.kind === 'expense') {
              const ids = op.participants.map((i) => members[i]!);
              if (op.custom) {
                const base = Math.floor(op.amount / ids.length);
                const shares = ids.map((id, i) => ({ member_id: id, amount: i === 0 ? op.amount - base * (ids.length - 1) : base }));
                const [e] = await asUser<{ id: string }>(pool, admin,
                  `select (create_expense($1, 'X', $2, $3, current_date, 'custom', $4, p_custom_shares => $5::jsonb)).id`,
                  [gid, op.amount, members[op.payer], crypto.randomUUID(), JSON.stringify(shares)]);
                expenses.push(e!.id);
              } else {
                const [e] = await asUser<{ id: string }>(pool, admin,
                  `select (create_expense($1, 'X', $2, $3, current_date, 'equal', $4, p_participants => $5::uuid[])).id`,
                  [gid, op.amount, members[op.payer], crypto.randomUUID(), ids]);
                expenses.push(e!.id);
              }
            } else if (op.kind === 'cancel' && expenses.length) {
              await asUser(pool, admin, `select cancel_expense($1, 'Test aléatoire')`, [expenses[op.index % expenses.length]]);
            } else if (op.kind === 'settle') {
              const [s] = await asUser<{ from_member_id: string; to_member_id: string; amount: string }>(pool, admin,
                'select * from suggest_settlements($1) limit 1', [gid]);
              if (s) {
                const amount = Math.max(1, Math.floor(Number(s.amount) * op.ratio));
                const [r] = await asUser<{ id: string }>(pool, admin,
                  `select (record_settlement($1, $2, $3, $4, current_date, $5, p_force => true)).id`,
                  [gid, s.from_member_id, s.to_member_id, amount, crypto.randomUUID()]);
                settlements.push(r!.id);
              }
            } else if (op.kind === 'cancelSettlement' && settlements.length) {
              await asUser(pool, admin, `select cancel_settlement($1, 'Test aléatoire')`, [settlements[op.index % settlements.length]]);
            }
          } catch (err) {
            // Les refus métier (déjà annulé, plafond…) sont attendus ; toute autre erreur fait échouer.
            if (!/^SOLDEO_/.test((err as Error).message)) throw err;
          }

          const [inv] = await asUser<{ total: string; bad_splits: string }>(pool, admin,
            `select (select coalesce(sum(net), 0) from group_member_balances where group_id = $1) as total,
                    (select count(*) from expenses e where e.group_id = $1
                       and e.amount <> (select sum(share_amount) from expense_splits s where s.expense_id = e.id)) as bad_splits`, [gid]);
          expect(Number(inv!.total)).toBe(0);
          expect(Number(inv!.bad_splits)).toBe(0);
        }

        // Les propositions, appliquées, soldent tout le monde, en au plus n − 1 virements.
        const sugg = await asUser<{ from_member_id: string; to_member_id: string; amount: string }>(pool, admin,
          'select * from suggest_settlements($1)', [gid]);
        const balances = await asUser<{ member_id: string; net: string }>(pool, admin,
          'select member_id, net from group_member_balances where group_id = $1', [gid]);
        const nonZero = balances.filter((b) => Number(b.net) !== 0).length;
        expect(sugg.length).toBeLessThanOrEqual(Math.max(0, nonZero - 1));
        const after = new Map(balances.map((b) => [b.member_id, Number(b.net)]));
        for (const s of sugg) {
          after.set(s.from_member_id, after.get(s.from_member_id)! + Number(s.amount));
          after.set(s.to_member_id, after.get(s.to_member_id)! - Number(s.amount));
        }
        for (const v of after.values()) expect(v).toBe(0);
      }), { numRuns: 25 });
  });
});
