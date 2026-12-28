import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { apiFetch, apiJson } from './api';

/** La persona cerró el diálogo del sistema: no es un error. */
const cancelled = (e: unknown) => (e as Error)?.name === 'NotAllowedError' || (e as Error)?.name === 'AbortError';

/** Quién entró, o null si canceló. Lanza si falla. */
export async function loginWithPasskey(): Promise<{ userId?: string } | null> {
  const o = await apiJson<{ challenge_id: string; options: PublicKeyCredentialRequestOptionsJSON }>(
    '/api/auth/passkey/options',
    {
      method: 'POST',
      body: '{}',
    },
  );
  let response;
  try {
    response = await startAuthentication({ optionsJSON: o.options });
  } catch (e) {
    if (cancelled(e)) return null;
    throw e;
  }
  const res = await apiFetch('/api/auth/passkey/verify', {
    method: 'POST',
    body: JSON.stringify({ challenge_id: o.challenge_id, response }),
  });
  if (!res.ok) throw new Error(`passkey ${res.status}`);
  return ((await res.json().catch(() => null)) as { userId?: string } | null) ?? {};
}

export async function registerPasskey(name: string): Promise<boolean> {
  const o = await apiJson<{ challenge_id: string; options: PublicKeyCredentialCreationOptionsJSON }>(
    '/api/passkeys/register/options',
    {
      method: 'POST',
      body: '{}',
    },
  );
  let response;
  try {
    response = await startRegistration({ optionsJSON: o.options });
  } catch (e) {
    if (cancelled(e)) return false;
    throw e;
  }
  await apiJson('/api/passkeys/register/verify', {
    method: 'POST',
    body: JSON.stringify({ challenge_id: o.challenge_id, response, name }),
  });
  return true;
}
