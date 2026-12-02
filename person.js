// The site's person port (SHELL's `person.js`, filled): GitHub's web flow. Sign-in leaves for GitHub's authorize page
// with a state minted here and kept for this tab alone; the return is taken only with that state and a code in GitHub's
// format, and the code is exchanged by the token proxy, PLEXUS's relay (the browser holds no client secret). GitHub then says
// who the token's person is, and the token is let go: what is kept is who they are, `github:<id>` and their login,
// never a credential. Every value it reaches is the domain's own (`signin.json`), and its page's policy allows them.
// Each origin signs in through its own GitHub OAuth app (`clients`, by origin; one named without a port is every port
// on its host, as GitHub returns to a loopback callback on any port), named to the proxy, which holds each app's secret.
const CODE = /^[0-9a-f]{20}$/i;
const PRINCIPAL = /^github:[1-9][0-9]*$/;
const STATE = "site-signin-state";
const KEPT = "site-person";
const settings = fetch(new URL("signin.json", import.meta.url)).then(r => (r.ok ? r.json() : Promise.reject(new Error(`signin.json · ${r.status}`))));
const minted = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
const landing = s => s.redirect ?? location.origin + location.pathname;
/** The OAuth app this page's origin signs in through · refused, said, where none is its. */
const client = s => {
  const named = s.clients[location.origin] ?? s.clients[`${location.protocol}//${location.hostname}`];
  if (!named) throw new Error(`sign-in refused · ${location.origin} has no GitHub OAuth app`);
  return named;
};

/** Who GitHub says signed in, from a return carrying `code` and `state`, kept · refused, with why, otherwise. */
const returned = async (code, state) => {
  const sent = sessionStorage.getItem(STATE);
  sessionStorage.removeItem(STATE);
  if (!sent || state !== sent) throw new Error("sign-in refused · its state is not the one this page sent");
  if (!CODE.test(code ?? "")) throw new Error("sign-in refused · its code is not in GitHub's format");
  const s = await settings;
  const exchanged = await fetch(s.proxy, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, client: client(s) }) });
  if (!exchanged.ok) throw new Error(`sign-in refused · the token proxy answered ${exchanged.status}`);
  const { access_token: token } = await exchanged.json();
  if (typeof token !== "string" || !token) throw new Error("sign-in refused · the token proxy gave no token");
  const user = await fetch(s.user, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
  if (!user.ok) throw new Error(`sign-in refused · GitHub answered ${user.status} for who they are`);
  const { id, login } = await user.json();
  if (!Number.isSafeInteger(id) || id < 1 || typeof login !== "string" || !login) throw new Error("sign-in refused · GitHub said no one");
  localStorage.setItem(KEPT, JSON.stringify({ principal: `github:${id}`, alias: login }));
};

/** Who is signed in (`{principal, alias, role}`), a return from GitHub taken first, its code and state gone from the
 * address whatever it says · null: no one. */
export const who = async () => {
  const at = new URL(location.href);
  const [code, state] = ["code", "state"].map(k => at.searchParams.get(k));
  if (code !== null || state !== null) {
    at.searchParams.delete("code");
    at.searchParams.delete("state");
    history.replaceState(null, "", at);
    await returned(code, state);
  }
  const kept = JSON.parse(localStorage.getItem(KEPT) ?? "null");
  if (!kept || !PRINCIPAL.test(kept.principal)) return null;
  return { principal: kept.principal, alias: kept.alias, role: (await settings).role };
};

/** Leave for GitHub's authorize page, a new state kept for the return. */
export const signIn = async () => {
  const s = await settings, app = client(s), state = minted();
  sessionStorage.setItem(STATE, state);
  const to = new URL(s.authorize);
  for (const [k, v] of [["client_id", app], ["redirect_uri", landing(s)], ["scope", s.scope], ["state", state]]) to.searchParams.set(k, v);
  location.assign(to);
};

/** Forget who is signed in, and open again on no one. */
export const signOut = async () => {
  localStorage.removeItem(KEPT);
  location.reload();
};
