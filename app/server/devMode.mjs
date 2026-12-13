/**
 * Development conveniences (password register/login, magic links returned to the
 * caller as `devLink`, demo purchases) must be switched on explicitly. They used to
 * turn on whenever NODE_ENV was not 'production', which fails open on any host that
 * doesn't set NODE_ENV for you. Now they need COHIVE_DEV=1, and NODE_ENV=production
 * still wins.
 */
export function devMode() {
  return process.env.COHIVE_DEV === '1' && process.env.NODE_ENV !== 'production';
}
