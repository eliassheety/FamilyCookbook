import { describe, expect, it } from 'vitest';
import { HttpsError } from 'firebase-functions/v2/https';
import { aiFailReason, aiHttpsError } from '../src/lib/aiErrors';
import { importName } from '../src/lib/importParse';

const err = (status: number, message = 'x') => Object.assign(new Error(message), { status });

describe('AI errors for callables are actionable', () => {
  it('classifies failures', () => {
    expect(aiFailReason(new Error('ANTHROPIC_API_KEY missing'))).toBe('no-key');
    expect(aiFailReason(err(401))).toBe('no-key');
    expect(aiFailReason(err(529))).toBe('busy');
    expect(aiFailReason(err(429))).toBe('busy');
    expect(aiFailReason(Object.assign(new Error('t'), { name: 'APIConnectionTimeoutError' }))).toBe('busy');
    expect(aiFailReason(err(400, 'tool_choice not supported'))).toBe('rejected');
    expect(aiFailReason(new Error('translateRecipeText: model returned incomplete translations'))).toBe('incomplete');
  });
  it('wraps into HttpsError with a reason; HttpsErrors pass through', () => {
    const e = aiHttpsError(err(503));
    expect(e).toBeInstanceOf(HttpsError);
    expect(e.code).toBe('unavailable');
    expect(e.details).toEqual({ reason: 'busy' });
    expect(aiHttpsError(new Error('ANTHROPIC_API_KEY missing')).code).toBe('failed-precondition');
    const q = new HttpsError('resource-exhausted', 'limit');
    expect(aiHttpsError(q)).toBe(q);
  });
});

describe('import API name param', () => {
  it('takes name (or title), one line, trimmed', () => {
    expect(importName({ name: '  Omas\nPizzateig ' })).toBe('Omas Pizzateig');
    expect(importName({ title: 'Hummus' })).toBe('Hummus');
    expect(importName({ name: '' })).toBeUndefined();
    expect(importName({ name: 'null' })).toBeUndefined();
    expect(importName({ name: 'x'.repeat(500) })?.length).toBe(200);
  });
});
