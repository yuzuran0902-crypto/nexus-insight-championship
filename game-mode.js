export const soloLimit = 15;
export const isSolo = game => game?.mode === 'solo';

export function predictionSlots(game) {
  return isSolo(game) ? game.teams.filter(entry => entry.members[0] !== game.target) : game.teams;
}

export function makeSoloSlots(members) {
  const colors = ['#9466b4', '#d7659d', '#47a76d', '#d2a629', '#488eba', '#e28845'];
  return members.map((member, index) => ({
    id: `t${member.id}`,
    name: [member.emoji, member.name].filter(Boolean).join(' '),
    color: colors[index % colors.length],
    members: [member.id]
  }));
}
