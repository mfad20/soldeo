import { denoEnv } from '../_shared/env.ts';
import { getSql } from '../_shared/db.ts';
import { supabaseUserVerifier } from '../_shared/auth.ts';
import { handler } from './handler.ts';

Deno.serve((req) => handler(req, { env: denoEnv, sql: getSql(denoEnv), getUserId: supabaseUserVerifier(denoEnv) }));
