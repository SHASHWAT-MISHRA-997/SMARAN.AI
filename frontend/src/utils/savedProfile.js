// A remembered guest is a local phone mode, never a server-authenticated identity.
export function validSavedProfile(profile, standalonePhone = false) {
  if (!profile || typeof profile !== 'object') return false;
  if (standalonePhone && profile.id === 'guest' && profile.provider === 'guest' && profile.email === '') return true;
  return typeof profile.email === 'string' && profile.email.includes('@')
    && profile.id !== 'local' && profile.id !== 'local_guest' && profile.provider !== 'guest';
}
