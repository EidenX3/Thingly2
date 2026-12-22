import { storeOrigin } from './store-info.ts';

export const authActionPath = '/auth/action';
export type EmailActionMode = 'verifyEmail' | 'resetPassword';

export function parseEmailAction(parameters: URLSearchParams) {
  const mode = parameters.get('mode');
  const code = parameters.get('oobCode');
  if ((mode !== 'verifyEmail' && mode !== 'resetPassword') ||
      !code || !/^[A-Za-z0-9_-]{12,512}$/.test(code) ||
      parameters.getAll('mode').length !== 1 || parameters.getAll('oobCode').length !== 1) return null;
  return { mode, code } as const;
}

export function brandedEmailActionLink(firebaseLink: string, expectedMode: EmailActionMode) {
  const url = new URL(firebaseLink);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid Firebase action link.');
  const action = parseEmailAction(url.searchParams);
  if (!action || action.mode !== expectedMode) throw new Error('Invalid Firebase email action.');
  // Fragments are visible to the browser but never sent in the page request.
  return storeOrigin + authActionPath + '#' + new URLSearchParams({ mode: action.mode, oobCode: action.code });
}
