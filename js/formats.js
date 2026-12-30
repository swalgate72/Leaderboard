// ================================================================
// LEADERBOARD — js/formats.js
// The one list of games: who can play them, how they are scored, the
// suggested handicap allowance, and the rules page behind the i button.
// Pure data and small functions. No DOM, no storage.
//
// To add a game: add it to GAMES (list order here is list order in the app)
// and add its page to RULES. tests/formats.test.mjs checks the two agree.
// ================================================================

const TEAM_MODES = ['stableford', 'stroke', 'match'];
export const MODE_LABELS = { stableford: 'Stableford', stroke: 'Stroke Play', match: 'Match Play' };
export const TABS = [{ id: 'solo', label: 'Solo' }, { id: 'pairs', label: 'Pairs' }, { id: 'teams', label: 'Teams' }];
export const ALLOWANCES = [85, 90, 95, 100];

// format    the engine's name for the game
// sizes     how many can play
// modes     scoring choices offered in Options (none when the game has only one way to score)
// allowance suggested handicap allowance, %
// tone      the colour of its icon, by how it is won: points, holes, score, or choose
// best      ends the line "Best for …" in the game list
export const GAMES = [
  { id: 'match',      title: 'Match Play',      tab: 'solo',  sizes: [2],          format: 'match',      allowance: 100, line: 'Win more holes than your opponent', win: 'Most holes', tone: 'holes', best: 'a head-to-head' },
  { id: 'wolf',       title: 'Wolf',            tab: 'solo',  sizes: [3, 4],       format: 'wolf',       allowance: 90,  line: 'Pick a partner or go alone', win: 'Most points', tone: 'points', best: 'plenty of banter' },
  { id: 'rowan',      title: 'Rowan',           tab: 'solo',  sizes: [3],          format: 'rowan',      allowance: 90,  line: 'The leader takes on the other two', win: 'Finish ahead', tone: 'points', best: 'three evenly matched' },
  { id: 'split6',     title: 'Split 6',         tab: 'solo',  sizes: [3],          format: 'split6',     allowance: 100, line: 'Six points shared out on every hole', win: 'Most points', tone: 'points', best: 'a close threeball' },
  { id: 'stableford', title: 'Stableford',      tab: 'solo',  sizes: [1, 2, 3, 4], format: 'stableford', allowance: 95,  line: 'Points on every hole', win: 'Most points', tone: 'points', best: 'any mix of handicaps' },
  { id: 'stroke',     title: 'Stroke Play',     tab: 'solo',  sizes: [1, 2, 3, 4], format: 'stroke',     allowance: 95,  line: 'Every shot counts', win: 'Lowest score', tone: 'score', best: 'testing your whole card' },
  { id: 'skins',      title: 'Skins',           tab: 'solo',  sizes: [2, 3, 4],    format: 'skins',      allowance: 100, line: 'Win a hole outright to take the skin', win: 'Most skins', tone: 'holes', best: 'a few big moments' },
  { id: 'itc',        title: 'In the Chair',    tab: 'solo',  sizes: [2, 3, 4],    format: 'itc',        allowance: 90,  line: 'Take the chair, then win again to score', win: 'Most points', tone: 'points', best: 'swings in the lead' },

  { id: 'betterball', title: 'Better Ball',     tab: 'pairs', sizes: [4],          format: 'betterball', allowance: 85,  modes: TEAM_MODES, line: 'Best score in each pair counts', win: 'Choose scoring', tone: 'choose', best: 'a first pairs game' },
  { id: 'daytona',    title: 'Daytona',         tab: 'pairs', sizes: [4],          format: 'daytona',    allowance: 90,  line: 'Put two scores together as one number', win: 'Most points', tone: 'points', best: 'a livelier pairs game' },
  { id: 'shamble2',   title: 'Shamble 2 vs 2',  tab: 'pairs', sizes: [4],          format: 'shamble',    allowance: 85,  line: 'Best drive, then your own ball', win: 'Most points', tone: 'points', best: 'sharing big drives' },
  { id: 'csm',        title: 'Combined Score',  tab: 'pairs', sizes: [4],          format: 'csm',        allowance: 95,  modes: TEAM_MODES, line: 'Both scores in each pair count', win: 'Choose scoring', tone: 'choose', best: 'steady partners' },
  { id: 'scramble2',  title: 'Scramble 2 vs 2', tab: 'pairs', sizes: [4],          format: 'texas',      allowance: 100, modes: TEAM_MODES, line: 'Each pair plays from its best shot', win: 'Choose scoring', tone: 'choose', best: 'mixed abilities' },
  { id: 'foursomes',  title: 'Foursomes',       tab: 'pairs', sizes: [4],          format: 'foursomes',  allowance: 100, modes: TEAM_MODES, line: 'One ball per pair, alternate shots', win: 'Choose scoring', tone: 'choose', best: 'a quicker round' },
  { id: 'greensomes', title: 'Greensomes',      tab: 'pairs', sizes: [4],          format: 'greensomes', allowance: 100, modes: TEAM_MODES, line: 'Both drive, pick one, then alternate', win: 'Choose scoring', tone: 'choose', best: 'an easier Foursomes' },

  { id: 'scramble',   title: 'Scramble',        tab: 'teams', sizes: [2, 3, 4],    format: 'texas',      allowance: 100, modes: ['stableford', 'stroke'], line: 'Everyone plays from the best shot', win: 'Choose scoring', tone: 'choose', best: 'beginners and big hitters' },
  { id: 'shamble',    title: 'Shamble',         tab: 'teams', sizes: [2, 3, 4],    format: 'shamble',    allowance: 85,  line: 'Best drive, then your own ball', win: 'Best 2 count', tone: 'points', best: 'relaxed team golf' },
  { id: 'best2',      title: 'Best 2',          tab: 'teams', sizes: [3, 4],       format: 'best2',      allowance: 85,  line: 'Own ball, the two best scores count', win: 'Best 2 count', tone: 'points', best: 'groups who all want to play' },
];

export const gameById    = id => GAMES.find(g => g.id === id) ?? null;
export const gamesFor    = size => GAMES.filter(g => g.sizes.includes(size));
export const isPairsGame = game => game?.tab === 'pairs';
export const isScramble  = game => game?.format === 'texas';
export const isShamble   = game => game?.format === 'shamble';

// Which game a round is, from its saved state (older rounds and tournaments included).
export function gameOfRound(gs) {
  if (gs?.format === 'texas') return gameById(gs.texasScoringFmt === 'match' || gs.scramblePairs ? 'scramble2' : 'scramble');
  if (gs?.format === 'singles') return gameById('match');   // two Ryder Cup singles matches on one card
  if (gs?.format === 'groupscramble') return gameById('scramble');
  if (gs?.format === 'shamble') return gameById(gs.shamblePairs ? 'shamble2' : 'shamble');
  return GAMES.find(g => g.format === gs?.format) ?? null;
}

// Drive minimums that can be met: each player's share of the holes is the most you can ask for.
export function driveChoices(holes, teamSize) {
  const most = Math.floor(holes / teamSize);
  const wanted = holes <= 9 ? [1, 2, 3, 4] : teamSize >= 4 ? [2, 3, 4] : teamSize === 3 ? [3, 4, 5] : [2, 3, 4, 5, 6];
  return wanted.filter(n => n <= most);
}

// Shamble: the usual number of drives each when a minimum is set, and the most that can be met.
export function usualDrives(holes, teamSize) {
  const full = { 2: 6, 3: 4, 4: 3 }[teamSize];
  return holes <= 9 ? Math.floor(full / 2) : full;
}
export const mostDrives = (holes, teamSize) => Math.floor(holes / teamSize);

// Daytona's maximum score, when it is switched on: no double figures
export const DAYTONA_CAP = 9;
export const RELIEF = { club1: '1 club', club2: '2 clubs', card: 'Scorecard' };
const RELIEF_LINE = { club1: 'drop within 1 club-length', club2: 'drop within 2 club-lengths', card: 'drop within a scorecard’s length' };

// Games that can compare gross scores, with no handicap shots
export const canBeGross = game => ['daytona', 'wolf', 'rowan'].includes(game?.id);

// Daytona, Shamble, Wolf, Rowan and Scramble Match Play choices in words, from setup's flow or from choicesOf(round).
export function gameChoices(game, o) {
  if (game?.id === 'daytona') return [o.gross ? 'gross scores' : 'net scores', `birdie flip ${o.flip === false ? 'off' : 'on'}`, o.cap ? `maximum score ${DAYTONA_CAP}` : 'no maximum score'];
  // Only four players have a catch-up Wolf: with three, everyone is Wolf equally often
  if (game?.id === 'wolf') return [o.gross ? 'gross scores' : 'net scores', o.size === 3 || o.catchUp == null ? '' : `catch-up Wolf ${o.catchUp ? 'on' : 'off'}`, o.blind ? 'Blind Wolf on' : ''].filter(Boolean);
  if (game?.id === 'rowan') return [o.gross ? 'gross scores' : 'net scores', `${o.twoUp ? 'Two-up' : 'Standard'} start to 1 vs 2`];
  if (game?.id === 'scramble2') return o.mode === 'match' && RELIEF_LINE[o.relief] ? [RELIEF_LINE[o.relief]] : [];
  if (isShamble(game)) return [
    isPairsGame(game) ? (o.count === 2 ? 'both scores count' : 'best 1 counts') : 'best 2 count',
    o.minDrives ? `at least ${o.minDrives} drive${o.minDrives === 1 ? '' : 's'} each` : 'no minimum drives',
    RELIEF_LINE[o.relief] ?? '',
  ].filter(Boolean);
  return [];
}
export const choicesOf = gs => ({ mode: gs.texasScoringFmt, gross: gs.daytonaGross ?? gs.wolfGross ?? gs.rowanGross, twoUp: gs.rowanTwoUp, catchUp: gs.wolfCatchUp, blind: gs.wolfBlind, flip: gs.daytonaFlip, cap: gs.daytonaCap, count: gs.shambleCount, minDrives: gs.minDrives, relief: gs.relief });

// ── Rules pages ──────────────────────────────────────────────────
// chips: at a glance. Sections: aim, how, scoring, handicaps, example, choices, note.
// match: an extra section for a game whose Match Play needs explaining.
export const RULES = {
  stableford: {
    lead: 'Points on every hole, with one bad hole kept in check.',
    chips: ['1 to 4 players', 'Own ball', 'Most points wins'],
    aim: 'Build the best points total over the round. A poor hole costs points, but it does not wreck the whole card.',
    how: ['Play your own ball from tee to hole.', 'Enter your gross score, or pick up when you can no longer score.', 'Leaderboard turns the score into points after any handicap shots on that hole.'],
    scoring: ['Net eagle or better: 4 points or more.', 'Net birdie: 3 points.', 'Net par: 2 points.', 'Net bogey: 1 point.', 'Net double bogey or worse: 0 points.'],
    handicaps: 'Your playing handicap gives you shots on the hardest holes first, using the stroke index.',
    example: 'On a par 4 where you get one shot, a gross 5 becomes a net 4 and earns 2 points.',
    choices: ['Handicap allowance, 95% suggested', 'Course handicap or index'],
    note: 'Picking up is part of the game. Once no points are possible, save time and move on.',
  },
  stroke: {
    lead: 'Every shot counts from the first tee to the last putt.',
    chips: ['1 to 4 players', 'Own ball', 'Lowest total wins'],
    aim: 'Finish with the lowest net total. Unlike Stableford, there is no points cushion for a blow-up hole.',
    how: ['Hole out on every hole.', 'Enter each gross score exactly as played, including penalty shots.', 'Leaderboard keeps the running totals.'],
    scoring: ['Gross is the number of shots taken.', 'Net is gross minus the handicap shots you get.', 'The lowest net total at the end wins. Gross totals are shown beside it.', 'If you pick up, the hole is scored as a net double bogey.'],
    handicaps: 'Shots fall on the hardest holes first, using the stroke index.',
    example: 'Gross scores of 5, 4 and 6 total 15. With two handicap shots across those holes, the net total is 13.',
    choices: ['Handicap allowance, 95% suggested', 'Course handicap or index'],
    note: 'One bad hole stays on the card, so steady golf wins more often than heroics.',
  },
  match: {
    lead: 'Win more holes than your opponent.',
    chips: ['2 players', 'Own ball', 'Hole by hole'],
    aim: 'Each hole is its own contest. You are trying to finish the match ahead, not to post the lowest total.',
    how: ['Both players play their own ball.', 'The lower net score wins the hole.', 'Equal net scores halve the hole, and the match score stays where it was.'],
    scoring: ['The match is described as 1 up, 2 up or all square.', 'It is won when a lead is bigger than the number of holes left.', '3&2 means three holes ahead with two left to play.', 'You can stop when the match is won, or play on.'],
    handicaps: 'The player with the lower handicap plays off zero. The other gets the difference, on the hardest holes first.',
    example: 'You get a shot on a par 4 and make 5. Your opponent makes 4. The hole is halved.',
    choices: ['Handicap allowance, 100% suggested', 'Course handicap or index'],
    note: 'Conceded a hole? Tap your score and choose Pick up.',
  },
  skins: {
    lead: 'One clear winner takes the hole. A tie makes the next hole bigger.',
    chips: ['2 to 4 players', 'Own ball', 'Most skins wins'],
    aim: 'Win holes outright. When nobody does, the value rolls forward and the pressure builds.',
    how: ['Everyone plays their own ball.', 'The lowest net score wins the skin for that hole.', 'If two or more players tie for lowest, nobody wins it.'],
    scoring: ['With carry-over on, a tied skin is added to the next hole, and the next outright winner takes the lot.', 'With carry-over off, a tied hole awards no skin.', 'If the last hole is tied, the skins left over are forfeited, or are shared between the players who tied. You choose at setup.'],
    handicaps: 'Net scores are compared. The player with the lowest handicap plays off zero and the others get the difference.',
    example: 'Holes 4 and 5 are tied, so three skins are waiting on hole 6. One outright winner takes all three.',
    choices: ['Carry-over on or off', 'Skins left after the last hole: nobody wins them, or shared', 'Handicap allowance, 100% suggested'],
    note: 'Agree what happens if the last hole is tied before the first tee shot.',
  },
  itc: {
    lead: 'Take the chair first. Only then can you score.',
    chips: ['2 to 4 players', 'Best with 3 or 4', 'Most points wins'],
    aim: 'This is king-of-the-hill golf. Winning a hole gets you seated. Winning again while seated earns the point.',
    how: ['The chair starts empty.', 'The first player to win a hole outright on net score takes the chair. That win scores no point.', 'Win outright again while you are in the chair and you score 1 point.', 'If another player wins outright, they take the chair and score no point for it.', 'If the lowest net score is tied, the chair becomes empty, whoever tied. You keep the chair only by winning the hole outright.'],
    scoring: ['Only the player in the chair can score.', 'Each outright win from the chair is worth 1 point.', 'The most points wins. Level totals share the result.'],
    handicaps: 'Net scores are compared. The player with the lowest handicap plays off zero and the others get the difference.',
    example: 'Maya wins hole 3 and takes the chair. She wins hole 4 outright and scores her first point. She ties for lowest on hole 5, so the chair is empty again.',
    choices: ['Handicap allowance, 90% suggested', 'Course handicap or index'],
    note: 'The scoring screen always shows who is in the chair, or that it is empty.',
  },
  wolf: {
    lead: 'Pick a partner on the tee, or take everyone on alone.',
    chips: ['3 or 4 players', 'Own ball', 'Most points wins'],
    aim: 'Every hole makes new sides. One player is the Wolf, who chooses a partner for the hole or plays alone against the rest.',
    how: ['The Wolf changes on every hole, in the order set before you start.', 'The others tee off first and the Wolf tees off last. The others change places each time the same player is Wolf. The scoring screen lists players in the order to tee off.', 'The Wolf picks a partner: tap Wolf Pack on that player.', 'Or the Wolf plays alone against everyone else: tap Lone Wolf.', 'If your round has Blind Wolf on, the Wolf can go alone before anyone tees off, for more points: tap Blind Wolf.', 'Everyone then plays their own ball. The best net score on each side counts.'],
    scoring: ['Wolf and partner win: 1 point each.', 'Lone Wolf wins: 2 points.', 'The other side wins: 1 point to each of its players.', 'Blind Wolf, if it is on: 3 points if the Wolf wins, or 2 points to each of the others if they win.', 'A tied hole scores no points.', 'Catch-up Wolf, four players only: whoever has fewest points is Wolf on holes 17 and 18, or on the last hole of 9. If players tie for fewest, the Wolf is whichever of them comes next in the order.'],
    handicaps: 'Net scores are compared. The player with the lowest handicap plays off zero and the others get the difference. Shots are shown before you tee off, because a shot can change who the Wolf picks. You can choose gross scores instead, with no shots.',
    example: 'The Wolf picks Alex. Their best net score is 4 and the other side’s best is 5, so the Wolf and Alex score 1 point each. Had the Wolf won alone, it would be 2 points, or 3 as Blind Wolf.',
    choices: ['Wolf order: random, or chosen by you', 'Catch-up Wolf on or off, for four players', 'Blind Wolf on or off', 'Net or gross scores', 'Handicap allowance, 90% suggested'],
    note: 'Some groups make the Wolf decide on each player before the next one tees off. The app lets you choose at any time, so agree that before you start.',
  },
  rowan: {
    lead: 'Start as individuals. The leader then has to hold off the other two.',
    chips: ['3 players', 'Own ball', 'Leader at the end wins'],
    aim: 'Sides change with the score. When one player goes ahead, the other two join up to pull the match back to all square.',
    how: ['Everyone plays their own ball. The lowest net score wins the hole.', 'Standard: the first player to win a hole outright goes 1 up and plays on their own from the next hole.', 'Two-up: win a hole outright and you score 1 point. Get two points clear of both players and you go 2 up, on your own from the next hole.', 'In 1 vs 2, the solo player’s net score is compared with the better net score of the other two.', 'If the solo player wins the hole, their lead grows by one. If the other two win it, the lead falls by one. A halved hole changes nothing.', 'When the lead is gone, everyone is back to individual play. In Two-up, the points start again from 0.'],
    scoring: ['If one player is ahead after the last hole, they win.', 'In Two-up, if nobody is playing on their own at the end, the most points wins.', 'If it is level after the last hole, finish as a draw or go to a play-off.', 'Play-off: choose any hole from the round. The lowest net score wins it. Players who tie for lowest can play another hole or call it a draw.', 'Win the last hole to go ahead and you win the game.'],
    handicaps: 'Net scores are compared. The player with the lowest handicap plays off zero and the others get the difference. You can choose gross scores instead, with no shots.',
    example: 'In Two-up, Priya wins two of the first three holes and the other is halved. She is 2 up, so from hole 4 it is Priya against the better score of the other two, until they bring her back to all square.',
    choices: ['When 1 vs 2 starts: Standard or Two-up', 'Net or gross scores', 'Handicap allowance, 90% suggested'],
    note: 'The other two are never a fixed pair. Whoever takes the lead next plays the other two.',
  },
  split6: {
    lead: 'Six points are shared out on every hole.',
    chips: ['3 players', 'Own ball', 'Most points wins'],
    aim: 'Finish ahead of the other two as often as you can. Every hole changes the table.',
    how: ['All three play their own ball.', 'The three net scores are ranked from lowest to highest.', 'The six points are shared using the table below.'],
    scoring: ['Clear order: 4, 2 and 0 points.', 'Two tie for best: 3 points each, then 0.', 'One best and two tie next: 4 points, then 1 each.', 'All three tie: 2 points each.'],
    handicaps: 'Net scores are compared. The player with the lowest handicap plays off zero and the others get the difference.',
    example: 'Net scores of 4, 5 and 5 earn 4, 1 and 1 points.',
    choices: ['Handicap allowance, 100% suggested', 'Course handicap or index'],
    note: 'The points on a hole always add up to six.',
  },
  betterball: {
    lead: 'Two partners, two balls, one counting score.',
    chips: ['4 players', '2 pairs', 'Own ball'],
    aim: 'Each pair relies on its better score. One partner can attack while the other keeps the pair safe.',
    how: ['Both partners play their own ball throughout the hole.', 'After handicap shots, the pair keeps its better result.', 'The two pairs are compared using the scoring you chose.'],
    scoring: ['Stableford: the higher points score counts. Most points wins.', 'Stroke Play: the lower net score counts. Lowest total wins.', 'Match Play: the pair with the lower net score wins the hole. Equal scores halve it.'],
    handicaps: 'Each player keeps their own shots. In Match Play the lowest of the four plays off zero and the others get the difference.',
    example: 'Partners score net 5 and net 4, so the pair counts 4. If the other pair’s best is also 4, the hole is level.',
    choices: ['Stableford, Stroke Play or Match Play', 'Handicap allowance, 85% suggested'],
    note: 'If you cannot beat your partner’s score, pick up and keep play moving.',
  },
  csm: {
    lead: 'Both partners count. There is nowhere to hide.',
    chips: ['4 players', '2 pairs', 'Own ball'],
    aim: 'The partners’ results are added together on every hole. Steady golf from both beats one hot streak and one collapse.',
    how: ['Both partners play their own ball.', 'Each player’s result is worked out after handicap shots.', 'The two results are added to make the pair’s score for the hole.'],
    scoring: ['Stableford: both points scores are added. Most points wins.', 'Stroke Play: both net scores are added. Lowest total wins.', 'Match Play: the lower combined net wins the hole.', 'A player who picks up is scored as a net double bogey.'],
    handicaps: 'Each player uses their own shots. In Match Play the lowest of the four plays off zero and the others get the difference.',
    example: 'Stableford points of 3 and 1 make a pair score of 4. In Stroke Play, net 4 and net 6 make 10.',
    choices: ['Stableford, Stroke Play or Match Play', 'Handicap allowance, 95% suggested'],
    note: 'Both balls matter on every hole, so do not pick up early.',
  },
  daytona: {
    lead: 'Pair the scores into a number. Then watch the gaps explode.',
    chips: ['4 players', '2 pairs', 'Most points wins'],
    aim: 'Partners do not add their scores. They place them side by side, so one weak score can turn a close hole into a rout.',
    how: ['Form two fixed pairs. Everyone plays their own ball.', 'After handicap shots, put each pair’s lower net score first and the higher score second.', 'A 4 and a 5 become 45. A 5 and a 6 become 56.', 'The lower team number wins the difference in points: 56 minus 45 is 11 points.', 'If one score is 10 or more, it goes first: 10 and 4 become 104, not 410.'],
    scoring: ['Add up the points won on each hole. The pair with the higher total wins.', 'Equal team numbers award no points.', 'Birdie flip: if one pair makes a gross birdie or better and the other pair does not, the other pair’s two scores swap places before the gap is worked out.', 'If both pairs make a birdie or better, nothing flips. A net birdie does not count.', 'A team number with a 10 or more in it is not flipped.', 'A player who picks up is scored as a net double bogey.'],
    handicaps: 'Net scores build the team numbers. The player with the lowest handicap plays off zero and the others get the difference. You can choose gross scores instead, with no shots.',
    example: 'Your pair has net 4 and 5 for 45. The other pair has net 5 and 6 for 56, so you win 11 points. If one of you made a gross birdie and neither of them did, 56 becomes 65 and you win 20.',
    choices: ['Birdie flip on or off', 'Maximum score: no score counts as more than 9', 'Net or gross scores', 'Handicap allowance, 90% suggested'],
    note: 'Swings can be large, so agree on a maximum score before you play.',
  },
  shamble2: {
    lead: 'Share the best drive, then finish the hole your own way.',
    chips: ['4 players', '2 pairs', 'Own ball after the tee'],
    aim: 'Shamble starts like a scramble, then every player is on their own. Your partner helps from the tee; after that, your score is yours.',
    how: ['Both partners tee off, and the pair chooses the drive it wants.', 'Each partner drops a ball beside that drive, no nearer the hole.', 'From there, both play their own ball until they hole out or pick up.'],
    scoring: ['Every score is turned into Stableford points after handicap shots.', 'Best 1: the higher points score in each pair counts.', 'Both count: the partners’ points are added together.', 'The pair with the most points wins. A pick-up scores 0.'],
    handicaps: 'Each player keeps their own shots, on the hardest holes first. The allowance is reduced because everyone gains from the best drive.',
    example: 'Your pair scores 3 points and 1 point. With Best 1 you count 3. With Both count you score 4.',
    choices: ['Best 1 or Both count', 'Minimum drives used from each player: 6 each is usual over 18 holes', 'How far from the chosen drive you can drop', 'Handicap allowance, 85% suggested'],
    note: 'Only the tee shot is shared. Once you play on from the chosen drive, this is no longer a scramble.',
  },
  shamble: {
    lead: 'Share the best drive, then finish the hole your own way.',
    chips: ['2 to 4 players', 'One team', 'Own ball after the tee'],
    aim: 'Shamble starts like a scramble, then every player is on their own. The team helps from the tee; after that, your score is yours.',
    how: ['Everyone tees off, and the team chooses the drive it wants.', 'Each player drops a ball beside that drive, no nearer the hole.', 'From there, everyone plays their own ball until they hole out or pick up.'],
    scoring: ['Every score is turned into Stableford points after handicap shots.', 'The best two points scores are added to make the team score. With two players, both count.', 'The team is playing for the highest total it can make. A pick-up scores 0.'],
    handicaps: 'Each player keeps their own shots, on the hardest holes first. The allowance is reduced because everyone gains from the best drive.',
    example: 'The team chooses one drive. The players finish with 3, 2, 1 and 0 points, so the team scores 5.',
    choices: ['Minimum drives used from each player: over 18 holes, 3 each for four players, 4 for three, 6 for two', 'How far from the chosen drive you can drop', 'Handicap allowance, 85% suggested'],
    note: 'Only the tee shot is shared. Once you play on from the chosen drive, this is no longer a scramble.',
  },
  scramble2: {
    lead: 'Choose the best shot, then both partners play from there.',
    chips: ['4 players', '2 pairs', 'One score per pair'],
    aim: 'Work together on every shot. Each pair makes one score on each hole.',
    how: ['Both partners tee off.', 'Choose the ball in the better position.', 'Both partners play the next shot from that spot.', 'Repeat until the pair holes out.'],
    scoring: ['Stableford: each pair’s score is turned into points. Most points wins.', 'Stroke Play: lowest net total wins.', 'Match Play: win more holes than the other pair.'],
    match: ['The pair with the lower net score wins the hole. Equal net scores halve it.', 'Shots are the difference between the two pair handicaps. The higher pair gets them on the lowest stroke indexes, and the lower pair gets none.', 'Pair handicaps of 6 and 11 differ by 5, so the higher pair gets one shot on stroke indexes 1 to 5.', 'Over 9 holes the difference is halved, with a half rounded up, and the shots fall on the hardest of those 9 holes.', 'A pair can concede a hole. The other pair wins it and no score is kept.', 'You are dormie when your lead equals the holes left. 3&2 means three up with two to play. You can stop there or play on.'],
    handicaps: 'Each pair plays off one handicap: the average of the two, or 35% of the lower plus 15% of the higher. The allowance is then taken from that. Match Play uses only the difference between the pairs.',
    example: 'Your pair makes a gross 4 with no shot. The other pair makes 5 with a shot, a net 4, so the hole is halved.',
    choices: ['Stableford, Stroke Play or Match Play', 'Average or weighted pair handicap', 'Handicap allowance, 100% suggested', 'Minimum tee shots used from each player', 'Match Play: how far from the chosen ball you can drop'],
    note: 'If you set minimum tee shots, the scoring screen counts them as you go. Missing the minimum never changes the result of a match.',
  },
  scramble: {
    lead: 'Choose the best shot, then everyone plays from there.',
    chips: ['2 to 4 players', 'One team', 'One team score'],
    aim: 'The whole group works together on every shot to post the best team score.',
    how: ['Everyone tees off.', 'Choose the ball in the best position.', 'Everyone plays the next shot from that spot.', 'Repeat until the team holes out.'],
    scoring: ['Stableford: the team score is turned into points.', 'Stroke Play: gross and net team totals are kept.'],
    handicaps: 'The team plays off one handicap: the average of everyone, or a weighted share with the lowest handicap counting most. The allowance is then taken from that.',
    example: 'One drive finds the fairway and the others finish in trees. Everyone plays their second shot from the fairway.',
    choices: ['Stableford or Stroke Play', 'Average or weighted team handicap', 'Handicap allowance, 100% suggested', 'Minimum tee shots used from each player'],
    note: 'If you set minimum tee shots, the scoring screen counts them so nobody is caught out on the last tee.',
  },
  foursomes: {
    lead: 'One ball per pair, and alternate shots all the way round.',
    chips: ['4 players', '2 pairs', 'Alternate shots'],
    aim: 'Partners share one ball and take turns. Trust and recovery shots matter as much as power.',
    how: ['Decide which partner tees off on odd holes and which on even holes.', 'After the tee shot, partners take turns until the ball is holed.', 'Penalty shots do not change whose turn it is.'],
    scoring: ['Stableford: the pair’s score is turned into points. Most points wins.', 'Stroke Play: lowest net total wins.', 'Match Play: the pair with the lower net score wins the hole.'],
    handicaps: 'The pair handicap is half of the two handicaps added together. In Match Play the lower pair plays off zero and the other gets the difference.',
    example: 'Alex tees off on hole 1, Jo plays the second shot, Alex plays the third, and they keep taking turns.',
    choices: ['Stableford, Stroke Play or Match Play', 'Handicap allowance, 100% suggested'],
    note: 'Agree who tees off on the odd holes before you start.',
  },
  greensomes: {
    lead: 'Both drive, choose one ball, then alternate.',
    chips: ['4 players', '2 pairs', 'Alternate shots'],
    aim: 'Greensomes softens the start of each hole: both partners get a tee shot, but only one ball carries on.',
    how: ['Both partners tee off.', 'Choose the drive the pair prefers.', 'The partner whose drive was not chosen plays the next shot.', 'Take turns from there until the ball is holed.'],
    scoring: ['Stableford: the pair’s score is turned into points. Most points wins.', 'Stroke Play: lowest net total wins.', 'Match Play: the pair with the lower net score wins the hole.'],
    handicaps: 'The pair handicap is 60% of the lower handicap plus 40% of the higher. In Match Play the lower pair plays off zero and the other gets the difference.',
    example: 'Sam’s drive is chosen, so Alex plays the approach. Sam plays the next shot, and they take turns from there.',
    choices: ['Stableford, Stroke Play or Match Play', 'Handicap allowance, 100% suggested'],
    note: 'Choose whose drive you used and the scoring screen tells you who plays second.',
  },
  best2: {
    lead: 'The two strongest scores carry the team.',
    chips: ['3 or 4 players', 'One team', 'Stableford points'],
    aim: 'Everyone plays their own ball, but only the best two points scores count on each hole.',
    how: ['Each player finishes the hole, or picks up when they cannot count.', 'Every score is turned into Stableford points after handicap shots.', 'The two highest scores are added to make the team score.'],
    scoring: ['The other scores are left out.', 'The team is playing for the highest total it can make.'],
    handicaps: 'Each player keeps their own shots, on the hardest holes first.',
    example: 'Points of 4, 2, 2 and 0 give the team 6: the 4 and one of the 2s count.',
    choices: ['Handicap allowance, 85% suggested', 'Course handicap or index'],
    note: 'The scoring screen marks the scores that count on each hole.',
  },
};

// Not a game: the page behind "How tournaments work"
/** The dual-scorer check (js/dual.js) in words, for every page that offers it. */
export const DUAL_TITLE = 'Dual-scorer check', DUAL_TEXT = 'Two people score each match or group on their own phones. A hole locks when both have the same scores, and if only one of them scores, play carries on.';

export const TOURNAMENT_RULES = {
  lead: 'Several groups, one leaderboard.',
  chips: ['One or more rounds', 'Each phone scores one group', 'Live leaderboard'],
  aim: 'Everyone plays the same format and is compared on one leaderboard, however many groups there are.',
  how: ['The organiser picks the format, courses and groups, then shares a code or link.', 'One person in each group scores for up to four players. Groups don’t have to be the same size.', 'Scores go to the leaderboard after every hole. With no signal they are kept on the phone and sent later.', 'When a group finishes, the scorer checks the card and sends it.', 'The organiser closes the round once every group is in.'],
  scoring: ['Scores from every round are added together.', 'Stroke Play is shown as net score to par, so groups on different holes can be compared.', 'If a round is closed early, missing holes score no points. In Stroke Play they score a net double bogey.', 'Countback: the best last round wins, then its last 9, 6, 3 and 1 holes. The organiser can choose to share the place instead.'],
  handicaps: 'The organiser sets the allowance for everyone. Handicaps can stay the same, be changed by hand between rounds, or move automatically by a third of the gap between a player’s points and the average.',
  example: 'Alex and Iwan both finish on 73 points. Alex scored 37 in the last round and Iwan 35, so Alex wins on countback.',
  choices: ['Format, allowance and groups of two, three or four', 'Same course or different courses', 'Longest drive and nearest the pin holes', 'Dual-scorer check: two scorers in each group, and a hole locks when they agree', 'Second organiser'],
  note: 'A player does not need the app to take part. Whoever scores for the group can enter their scores.',
};
