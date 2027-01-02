/**
 * club-copy.js: a new Club Match setup made from one there is already, the same again or as the return fixture.
 * No scores, pairings or dates come with it. createCopy() is called once by js/tournament.js.
 */
import { TEAMS, isClub } from './cup.js?v=20270102a';
import { asData } from './club-picture.js?v=20270102a';
import { clubCourse } from './course-sync.js?v=20270102a';
import { newId, snapCourse } from './tourn-setup.js?v=20270102a';

const other = k => (k === 'blue' ? 'red' : 'blue'), low = s => String(s ?? '').trim().toLowerCase();
const versus = teams => TEAMS.map(k => teams[k].name.trim()).filter(Boolean).join(' v ').slice(0, 60);

/** Home becomes away in a setup. Colours, crests, captains and players go with their club. venue = the new home club's course, if known. */
export function swapSides(d, venue = null) {
  const { blue, red } = d.cup.teams;
  d.cup.teams = { blue: red, red: blue };
  if (d.led) d.led = { ...(d.led.red ? { blue: d.led.red } : {}), ...(d.led.blue ? { red: d.led.blue } : {}) };
  d.rounds = d.rounds.map(r => ({ ...r, course: venue, turns: { blue: 0, red: 0 } })); d.home = venue?.id ?? null;
  const now = versus(d.cup.teams); if (!d.name || d.name === d.auto) d.name = now; d.auto = now;
  return d;
}

/**
 * The setup. live = the match as the phone has it. people = with its players and captains. arts = { blue, red, sponsor } as
 * data URLs. me = { id: their place in that match, name, hcp }. friends = [{ name, cid }]. league = { code, leg? } or null.
 */
export function copyOf(live, { reverse = false, people = false, arts = {}, venue = null, me = null, friends = [], league = null, id = newId } = {}) {
  const { t } = live, ids = {}, inTeam = new Set(TEAMS.flatMap(k => t.cup.teams[k].players)), cidOf = name => friends.find(f => f.cid && low(f.name) === low(name))?.cid;
  const players = people ? live.players.filter(p => inTeam.has(p.id)).map(p => { const cid = cidOf(p.name); ids[p.id] = id(); return { id: ids[p.id], name: p.name, hcp: p.adj ?? p.hcp, ...(cid ? { cid } : {}), ...(p.cdh ? { cdh: p.cdh } : {}), ...(p.asst ? { asst: true } : {}) }; }) : [];
  let mine = ids[me?.id] ?? null;
  // As in any new setup, the person making it is there to be put in a team
  if (me?.name && !mine && !people) { mine = id(); players.push({ id: mine, name: me.name, hcp: me.hcp }); }
  const teams = Object.fromEntries(TEAMS.map(k => {
    const x = t.cup.teams[k], c = people ? x.captain : null, cid = c && cidOf(c.name);
    return [k, { name: x.name, short: x.short, colour: x.colour, players: x.players.map(i => ids[i]).filter(Boolean), captain: c ? { id: ids[c.id] ?? null, name: c.name, ...(cid ? { cid } : {}) } : null, turn: 0, ...(arts[k] ? { art: arts[k] } : {}) }];
  }));
  const d = {
    v: 2, id: id(), kind: 'cup', step: 1, name: t.name, auto: versus(teams), desc: t.desc ?? '', starts: null, ends: null, same: true, me: mine, players, groups: [],
    settings: { ...JSON.parse(JSON.stringify(t.settings)), change: 'off' },
    rounds: t.rounds.map((r, i) => ({ n: i + 1, status: 'open', holes: r.holes, game: r.game, course: r.course ? JSON.parse(JSON.stringify(r.course)) : null, date: null, turns: { blue: 0, red: 0 }, groups: [] })),
    cup: { min: t.cup.min, club: true, teams, out: [], sponsor: { name: t.cup.sponsor?.name ?? '', ...(arts.sponsor ? { art: arts.sponsor } : {}) } },
    own: [], open: 0, back: true, named: true, joined: true, led: {}, copied: { name: t.name, reverse, people },
    part: league ? 'league' : 'one', league: league && { code: league.code, ...(reverse && league.leg ? { leg: league.leg } : {}) },
  };
  return reverse ? swapSides(d, venue) : d;
}

/** The home course of a club, as a setup holds it. null when it is not in the library or its card is not checked yet. */
export function venueOf(app, name) { const c = clubCourse(name, app.courses()); return c && !app.provisional(c) ? snapCourse(c, c.tees[app.lastTee(c)] ?? c.tees[0]) : null; }

export function createCopy(T) {
  const { app, sheet } = T;
  /** x = { reverse, back, league }: league = { code, leg? } when it was asked for from a league, or left out to follow the match */
  return async function copyMatch(code, { reverse = false, back, league } = {}) {
    let rec = await T.get(code);
    if (!rec?.live) { T.busy('Club Match', back); try { rec = await T.refresh(code); } catch (e) { T.fail('Club Match', e, () => copyMatch(code, { reverse, back, league }), back); return; } back?.(); }
    const { live } = rec, { t } = live; if (!isClub(t)) return;
    const go = async people => {
      // Without a signal the crests are left off, and can be added in the setup
      const url = (slot, ver) => (ver ? asData(`${app.workerUrl}/t/${code}/art/${slot}/${ver}`).catch(() => null) : null), [blue, red, sponsor] = await Promise.all([...TEAMS.map(k => url(k, t.cup.teams[k].crest)), url('sponsor', t.cup.sponsor?.art)]);
      const who = app.me(), to = league === undefined ? live.league && T.spot(live.league.code, code) : league;
      T.start(copyOf(live, { reverse, people, arts: { blue, red, sponsor }, venue: reverse ? venueOf(app, t.cup.teams[other('blue')].name) : null, me: { ...who, id: rec.me }, friends: app.friends().map(f => ({ name: f.name, cid: f.cloudPlayerId })), league: to || null }));
    };
    sheet({
      title: reverse ? 'Make the return fixture?' : 'Duplicate this match?',
      text: `${reverse ? `${t.cup.teams.red.name} at home to ${t.cup.teams.blue.name}, with the same format and settings.` : 'The same clubs, format, course and settings.'} No scores are copied. Should the players and captains come too?`,
      buttons: [{ label: 'With players and captains', main: true, run: () => go(true) }, { label: 'Without them', run: () => go(false) }, { label: 'Cancel', quiet: true }],
    });
  };
}
