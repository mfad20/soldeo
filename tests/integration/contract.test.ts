// Contrat frontend ↔ base : chaque appel rpc('fonction', { p_… }) du frontend doit viser une
// fonction exposée, avec des noms de paramètres existants et tous les paramètres obligatoires.
// Chaque table lue par .from('…') doit exister dans le schéma public.
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { newPool, resetDatabase } from './db';

let pool: pg.Pool;
beforeAll(() => { resetDatabase(); pool = newPool(); });
afterAll(async () => { await pool.end(); });

const files = (readdirSync('src', { recursive: true, encoding: 'utf8' }) as string[])
  .filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => ({ path: `src/${f}`, text: readFileSync(`src/${f}`, 'utf8') }));

/** Texte de l'appel à partir de « ( » jusqu'à la parenthèse fermante correspondante. */
function balanced(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

interface Call { file: string; fn: string; keys: Set<string> }
const calls: Call[] = [];
for (const { path, text } of files) {
  for (const m of text.matchAll(/\brpc(?:<[^>]*(?:<[^>]*>[^>]*)*>)?\(\s*'([a-z_]+)'/g)) {
    const call = balanced(text, m.index! + m[0].indexOf('('));
    const keys = new Set([...call.matchAll(/\b(p_[a-z_]+)\s*:/g)].map((k) => k[1]!));
    // Objets étalés (…payload(i)) : on lit les clés de la fonction appelée dans le même fichier.
    for (const s of call.matchAll(/\.\.\.([A-Za-z_]+)\(/g)) {
      const def = text.indexOf(`function ${s[1]}(`);
      if (def < 0) continue;
      const body = text.slice(def, text.indexOf('\n}\n', def));
      for (const k of body.matchAll(/\b(p_[a-z_]+)\s*:/g)) keys.add(k[1]!);
    }
    calls.push({ file: path, fn: m[1]!, keys });
  }
}

describe('Contrat frontend ↔ fonctions SQL', () => {
  it('trouve les appels du frontend', () => {
    expect(calls.length).toBeGreaterThan(30);
  });

  it('chaque rpc vise une fonction existante, exécutable, avec les bons paramètres', async () => {
    const { rows } = await pool.query<{ name: string; args: string[] | null; required: number; anon: boolean; auth: boolean }>(`
      select p.proname as name, p.proargnames as args, p.pronargs - p.pronargdefaults as required,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('authenticated', p.oid, 'execute') as auth
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`);
    const problems: string[] = [];
    for (const c of calls) {
      const fn = rows.find((r) => r.name === c.fn);
      if (!fn) { problems.push(`${c.file} : fonction ${c.fn} absente`); continue; }
      if (!fn.auth) problems.push(`${c.file} : ${c.fn} non exécutable par authenticated`);
      const inArgs = fn.args ?? [];
      for (const k of c.keys) if (!inArgs.includes(k)) problems.push(`${c.file} : ${c.fn} n'a pas de paramètre ${k}`);
      const requiredArgs = inArgs.slice(0, fn.required);
      for (const k of requiredArgs) if (!c.keys.has(k)) problems.push(`${c.file} : ${c.fn} — paramètre obligatoire ${k} absent`);
    }
    expect(problems).toEqual([]);
  });

  it('chaque table lue par .from() existe et a la RLS active', async () => {
    const tables = new Set<string>();
    for (const { text } of files) for (const m of text.matchAll(/\.from\('([a-z_]+)'\)/g)) tables.add(m[1]!);
    const { rows } = await pool.query<{ relname: string; rls: boolean; kind: string }>(`
      select c.relname, c.relrowsecurity as rls, c.relkind::text as kind from pg_class c
        join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'v')`);
    const problems: string[] = [];
    for (const t of tables) {
      const r = rows.find((x) => x.relname === t);
      if (!r) problems.push(`table ${t} absente`);
      else if (r.kind === 'r' && !r.rls) problems.push(`table ${t} sans RLS`);
    }
    expect(problems).toEqual([]);
  });
});
