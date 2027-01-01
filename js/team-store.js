// ================================================================
// LEADERBOARD — js/team-store.js
// What a captain keeps between matches: as many named teams as they want, each with its own players and logo, and the
// last logo they uploaded. It belongs to the person, not to a match. Kept in IndexedDB, and so in the cloud backup:
// { teams: [{ id, name, players: [{ id, name, hcp, cid?, cdh?, email?, asst? }], captain?, logo? }], at }. captain is the
// player who is main captain, left out while it is the person whose team it is. asst is an assistant captain. Before there could be several
// it was one { name, players }, which is read as the first team and replaced the next time anything is saved.
// ================================================================

export const tidy = s => String(s ?? '').trim().replace(/\s+/g, ' ');
export const sameName = (a, b) => tidy(a).toLowerCase() === tidy(b).toLowerCase();
export const MOST_TEAMS = 20;
const friendOf = (app, p) => app.friends().find(f => (p.cid ? f.cloudPlayerId === p.cid : sameName(f.name, p.name)));
const lastLogo = app => app.logo.get().then(x => x?.data ?? null, () => null);

async function kept(app) {
  const got = await app.team?.get().catch(() => null);
  if (Array.isArray(got?.teams)) return got.teams;
  return got && (got.name || got.players?.length) ? [{ id: 'first', name: got.name ?? '', players: got.players ?? [], logo: await lastLogo(app) }] : [];
}
/** Every saved team, in the order they were made. A friend's handicap is the one they have now. */
export async function teamsOf(app) {
  return (await kept(app)).map(t => ({ id: t.id, name: t.name ?? '', logo: t.logo ?? null, ...(captainOf(t) ? { captain: t.captain } : {}), players: (t.players ?? []).map(p => {
    const f = friendOf(app, p), cid = p.cid ?? f?.cloudPlayerId;
    return { ...p, ...(cid ? { cid } : {}), ...(f && f.hcp != null && f.hcp !== '' ? { hcp: Number(f.hcp) } : {}) };
  }).sort((a, b) => a.name.localeCompare(b.name)) }));
}
/** Keeps them all. One with no name and no players was never really made. */
export async function keepTeams(app, teams) {
  await app.team.set({ teams: teams.filter(t => tidy(t.name) || t.players.length).map(t => ({ id: t.id, name: tidy(t.name), players: t.players, ...(captainOf(t) ? { captain: t.captain } : {}), ...(t.logo ? { logo: t.logo } : {}) })), at: Date.now() });
  app.changed();
}
/** The player who is main captain, or null while it is the person whose team it is. */
export const captainOf = t => (t?.captain && t.players?.find(p => p.id === t.captain)) || null;
export const assistantsOf = t => (t?.players ?? []).filter(p => p.asst && p.id !== t.captain);
/** Makes a player main captain. null gives it back to the person whose team it is. */
export const setCaptainOf = (t, id) => { if (id) { t.captain = id; delete t.players.find(p => p.id === id)?.asst; } else delete t.captain; };
export const setAssistant = (t, id, on) => { const p = t.players.find(x => x.id === id); if (!p) return; if (on) { p.asst = true; if (t.captain === id) delete t.captain; } else delete p.asst; };
export const nameOf = t => tidy(t?.name) || 'My team';
export const teamNamed = (teams, name) => (tidy(name) ? teams.find(t => sameName(t.name, name)) ?? null : null);

// ── Logos ────────────────────────────────────────────────────────
/** The logo saved for the team with this name. A name that is no team of theirs gets the last one they uploaded. */
export async function logoOf(app, name = '') {
  const teams = await kept(app), t = teamNamed(teams, name);
  return t && (t.logo || teams.length > 1) ? t.logo ?? null : lastLogo(app);
}
/** Keeps an uploaded logo, or forgets one (null), for the team with this name and as the last one uploaded. */
export async function keepLogo(app, data, name = '') {
  try {
    const teams = await kept(app), t = teamNamed(teams, name), was = t?.logo ?? null;
    if (t && was !== (data ?? null)) { t.logo = data ?? null; await keepTeams(app, teams); }
    if (data || !was || was === await lastLogo(app)) await app.logo.set(data ? { data, at: Date.now() } : null);
    app.changed(); return true;
  } catch (e) { console.warn('[team] logo not kept:', e.message); return false; }
}
