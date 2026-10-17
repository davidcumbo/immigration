import { describe, expect, it } from 'vitest';
import { consoleStage, type ConsoleFacts } from './consoleStage';

const READY: ConsoleFacts = {
  identity: 'ana@example.com',
  sessionLoading: false,
  sessionEmail: 'Ana@Example.com',
  assurance: { current: 'aal2', next: 'aal2' },
  staff: true,
};

describe('staff console stages', () => {
  it('opens only for the identified, signed-in, second-factor-verified staff member', () => {
    expect(consoleStage(READY)).toBe('ready');
  });

  it('waits for the identity and the session before deciding anything', () => {
    expect(consoleStage({ ...READY, identity: undefined })).toBe('loading');
    expect(consoleStage({ ...READY, sessionLoading: true })).toBe('loading');
  });

  it('shows nothing when the console cannot say who is at the keyboard', () => {
    expect(consoleStage({ ...READY, identity: null })).toBe('no-identity');
  });

  it('asks for the password when nobody is signed in', () => {
    expect(consoleStage({ ...READY, sessionEmail: null, assurance: undefined, staff: undefined })).toBe('sign-in');
  });

  it('never keeps a session for an account other than the identified person', () => {
    expect(consoleStage({ ...READY, sessionEmail: 'boss@example.com' })).toBe('wrong-account');
  });

  it('requires the second factor: set it up when there is none, ask for it when there is', () => {
    expect(consoleStage({ ...READY, assurance: { current: 'aal1', next: 'aal1' } })).toBe('mfa-enrol');
    expect(consoleStage({ ...READY, assurance: { current: 'aal1', next: 'aal2' } })).toBe('mfa-verify');
    expect(consoleStage({ ...READY, assurance: { current: null, next: null } })).toBe('mfa-enrol');
    expect(consoleStage({ ...READY, assurance: undefined })).toBe('loading');
  });

  it('checks staff membership only after the second factor, and refuses non-staff', () => {
    expect(consoleStage({ ...READY, assurance: { current: 'aal1', next: 'aal1' }, staff: false })).toBe('mfa-enrol');
    expect(consoleStage({ ...READY, staff: undefined })).toBe('loading');
    expect(consoleStage({ ...READY, staff: false })).toBe('no-access');
  });
});
