import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const COMMAND = 'bash scripts/vercel-ignore-build.sh';
const PULA = 0, BUILDA = 1;

/** Roda o comando como a Vercel, só com as variáveis do caso. */
const run = (vars: Record<string, string>) =>
  spawnSync('bash', ['-c', COMMAND], { encoding: 'utf8', env: { PATH: process.env.PATH, ...vars } as unknown as NodeJS.ProcessEnv });

describe('quais deploys a Vercel builda', () => {
  it('vercel.json é JSON válido e aponta para o script', () => {
    expect(JSON.parse(readFileSync('vercel.json', 'utf8')).ignoreCommand).toBe(COMMAND);
  });

  it.each([
    ['produção', { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'master' }],
    ['produção a partir de outra branch', { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'ajustes/xyz' }],
    ['master', { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'master' }],
    ['preview/xyz', { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'preview/xyz' }],
    ['sem variáveis', {}],
    ['variáveis vazias', { VERCEL_ENV: '', VERCEL_GIT_COMMIT_REF: '' }],
    ['preview sem branch', { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: '' }],
    ['branch sem ambiente', { VERCEL_GIT_COMMIT_REF: 'ajustes/xyz' }],
    ['ambiente desconhecido', { VERCEL_ENV: 'staging', VERCEL_GIT_COMMIT_REF: 'ajustes/xyz' }],
  ])('builda: %s', (_, vars) => {
    expect(run(vars).status).toBe(BUILDA);
  });

  it.each(['ajustes/xyz', 'preview-xyz', 'ajustes/preview/xyz', 'master-2'])('pula e explica como forçar: %s', (branch) => {
    const { status, stdout } = run({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: branch });
    expect(status).toBe(PULA);
    expect(stdout.trim().split('\n')).toHaveLength(1);
    expect(stdout).toContain(branch);
    expect(stdout).toContain('prefixo preview/');
  });
});
