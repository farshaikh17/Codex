// The sign-in events (worker/sessions.ts, access_log) in plain words, for the person's privacy page and the operator's client list.
const EVENTS: Record<string, string> = {
  LINK_MADE: 'Personal link made', LINK_REVOKED: 'A link was switched off', PIN_CHOSEN: 'PIN chosen', PIN_RESET: 'PIN reset by the operator', SIGNED_IN: 'Signed in',
  WRONG_PIN: 'Wrong PIN', LOCKED: 'Locked for 15 minutes after 5 wrong PINs', SIGNED_OUT: 'Signed out', SIGNED_OUT_EVERYWHERE: 'Signed out everywhere',
  SIGNED_OUT_BY_OPERATOR: 'Signed out by the operator', DATA_DOWNLOADED: 'Data downloaded', APP_CONNECTED: 'App connected', APP_DISCONNECTED: 'App disconnected',
};
export const eventText = (e: string): string => EVENTS[e] || 'Account change';
