// Only records that a session may exist; the credential stays in an HttpOnly cookie.
const SESSION_HINT = "careerpilot.session";
export const sessionHint = {
  exists: () => {
    try {
      return window.localStorage.getItem(SESSION_HINT) === "1";
    } catch {
      return false;
    }
  },
  set: (active: boolean) => {
    try {
      if (active) window.localStorage.setItem(SESSION_HINT, "1");
      else window.localStorage.removeItem(SESSION_HINT);
    } catch {
      // Storage can be blocked; signing in still works for this page.
    }
  },
};
