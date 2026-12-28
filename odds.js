export const oddsDefaults = {
  oddsMemberPoint: 10,
  oddsRankPoint: 10,
  oddsTripleBonus: 30,
  oddsPerfectBonus: 50,
  oddsCap: null
};

export function allTeamsAnswered(teams) {
  return teams.length > 0 && teams.every(team => team.answers.length === 3 &&
    team.answers.every(id => typeof id === 'string' && id) && new Set(team.answers).size === 3);
}

export function lockOdds(teams, settings) {
  if (!allTeamsAnswered(teams)) return null;
  const rules = { ...oddsDefaults };
  for (const key of Object.keys(oddsDefaults)) {
    const value = settings[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= (key === 'oddsCap' ? 1 : 0)) rules[key] = value;
  }
  const counts = new Map();
  for (const team of teams) {
    for (const [rank, id] of team.answers.entries()) {
      if (!counts.has(id)) counts.set(id, { id, votes: 0, ranks: [0,0,0], initialPosition: counts.size });
      const entry = counts.get(id);
      entry.votes++;
      entry.ranks[rank]++;
    }
  }
  const total = teams.length;
  const multiplier = votes => votes ? Math.min(total / votes, rules.oddsCap ?? Infinity) : null;
  const entries = [...counts.values()].sort((a, b) => b.votes - a.votes).map(entry => ({
    ...entry,
    memberOdds: multiplier(entry.votes),
    rankOdds: entry.ranks.map(multiplier),
    popularity: entry.votes === total ? '大本命' : entry.votes === 1 ? '大穴' : entry.votes * 2 > total ? '本命' : '対抗'
  }));
  return { total, rules, entries };
}

export function payoutFor(truth, guess, odds, revealed = 3) {
  const rules = odds.rules;
  const outcomes = [];
  let hits = 0, ranks = 0, solo = 0, contrarian = 0;
  for (let i = 2; i >= 3 - revealed; i--) {
    const id = truth[i];
    const entry = odds.entries.find(row => row.id === id);
    const hit = Boolean(id && entry && guess.includes(id));
    const exact = hit && guess[i] === id;
    const memberOdds = entry?.memberOdds ?? null;
    const rankOdds = entry?.rankOdds[i] ?? null;
    const memberPoints = hit ? rules.oddsMemberPoint * memberOdds : 0;
    const rankPoints = exact ? rules.oddsRankPoint * rankOdds : 0;
    const soloHit = hit && entry.votes === 1;
    hits += Number(hit);
    ranks += Number(exact);
    if (soloHit) {
      solo++;
      contrarian += memberPoints + rankPoints;
    }
    outcomes.push({ id, rank: i + 1, hit, exact, soloHit, memberOdds, rankOdds, memberPoints, rankPoints });
  }
  const triple = hits === 3;
  const perfect = ranks === 3;
  const tripleBonus = triple ? rules.oddsTripleBonus : 0;
  const perfectBonus = perfect ? rules.oddsPerfectBonus : 0;
  const rawPoints = outcomes.reduce((sum, hit) => sum + hit.memberPoints + hit.rankPoints, tripleBonus + perfectBonus);
  return { hits, ranks, triple, perfect, solo, contrarian, tripleBonus, perfectBonus, rawPoints,
    points: Math.round(rawPoints + Number.EPSILON * Math.max(1, rawPoints)), outcomes };
}

export function oddsAwards(history) {
  const scores = new Map();
  for (const round of history) {
    if (!round.odds) continue;
    for (const result of round.results) {
      if (!scores.has(result.id)) scores.set(result.id, { solo: 0, highest: 0, contrarian: 0 });
      const record = scores.get(result.id);
      record.solo += result.solo;
      record.highest = Math.max(record.highest, result.points);
      record.contrarian += result.contrarian;
    }
  }
  return scores;
}

export const formatOdds = value => value == null ? '―' : value.toFixed(2);
export const formatPoints = value => Number(value.toFixed(2)).toLocaleString('ja-JP');
