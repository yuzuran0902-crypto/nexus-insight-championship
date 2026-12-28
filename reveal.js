const escape = value => String(value ?? '').replace(/[&<>"]/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);

const reelDuration = 640;
const turnDuration = 420;
export const flipDuration = reelDuration + turnDuration;

const memberLabel = person => [person?.emoji, person?.name].filter(Boolean).join(' ');

function reel(game, rank, member) {
  const guesses = [...new Set(game.teams.flatMap(team => team.answers))]
    .map(id => memberLabel(member(id))).filter(Boolean);
  const entries = ['?', ...Array.from({ length: 8 }, (_, index) =>
    guesses[(index + rank) % guesses.length] ?? ['✦', '◆', '★'][index % 3]), '?'];
  return `<div class="answer-reel" aria-hidden="true"><div class="answer-reel-track">
    ${entries.map(label => `<strong>${escape(label)}</strong>`).join('')}
  </div></div>`;
}

function predictionCell(id, index, truth, revealed, member, flipRank) {
  const match = revealed.includes(id);
  const exact = match && truth[index] === id;
  const status = exact ? '順位一致' : match ? 'メンバー一致' : '';
  const style = exact ? 'exact' : match ? 'matched' : '';
  const fresh = match && flipRank && truth[flipRank - 1] === id;
  const person = member(id);
  return `<td class="${style}${fresh ? ' fresh-match' : ''}">${escape(memberLabel(person) || '—')}
    ${status ? `<span class="prediction-match">${status}</span>` : ''}
  </td>`;
}

export function renderReveal(game, member, flipRank) {
  const count = Math.min(3, Math.max(0, game.revealed));
  const revealed = count ? game.truth.slice(3 - count, 3) : [];
  return `<div class="answer-reveal" style="--reel-time:${reelDuration}ms;--turn-time:${turnDuration}ms;--result-cue:${reelDuration + turnDuration / 2}ms">
    <h2>運命の正解発表！</h2>
    <table class="prediction-table">
      <caption>各チームの予想</caption>
      <thead><tr><th scope="col">チーム</th><th scope="col">1位</th><th scope="col">2位</th><th scope="col">3位</th></tr></thead>
      <tbody>${game.teams.map(team => `<tr>
        <th scope="row">${escape(team.name)}</th>
        ${[0,1,2].map(index => predictionCell(team.answers[index], index, game.truth, revealed, member, flipRank)).join('')}
      </tr>`).join('')}</tbody>
    </table>
    <div class="answer-deck" aria-label="正解のカード">
      ${[0,1,2].map(index => {
        const rank = index + 1;
        const isOpen = count >= 3 - index;
        const person = isOpen ? member(game.truth[index]) : null;
        return `<div class="answer-flip ${isOpen ? 'is-open' : ''} ${flipRank === rank ? 'is-flipping' : ''}">
          <div class="answer-flip-inner">
            <div class="answer-face answer-back" aria-hidden="${isOpen}"><span>${rank}位</span>
              ${flipRank === rank ? reel(game, rank, member) : '<strong>?</strong>'}
            </div>
            ${isOpen ? `<div class="answer-face answer-front">
              <span>${rank}位</span><strong>${escape(memberLabel(person) || '—')}</strong>
            </div>` : ''}
          </div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

export function createRevealAudio() {
  let context;

  async function enable() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    context ??= new Audio();
    await context.resume();
    return enabled();
  }

  function enabled() {
    return context?.state === 'running';
  }

  function play(rank, animated) {
    if (!enabled()) return;
    const now = context.currentTime;
    const tapAt = now + (animated ? (reelDuration + turnDuration / 2) / 1000 : 0);
    if (animated) {
      for (const offset of [.04, .11, .2, .32, .47, .61]) {
        const click = context.createOscillator();
        const volume = context.createGain();
        const at = now + offset;
        click.frequency.value = 260;
        volume.gain.setValueAtTime(.045, at);
        volume.gain.exponentialRampToValueAtTime(.001, at + .025);
        click.connect(volume).connect(context.destination);
        click.start(at);
        click.stop(at + .03);
      }
    }
    const duration = .16;
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / samples.length);
    }
    const sweep = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const air = context.createGain();
    sweep.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(540, tapAt);
    filter.frequency.exponentialRampToValueAtTime(1400, tapAt + duration);
    air.gain.value = .24;
    sweep.connect(filter).connect(air).connect(context.destination);
    sweep.start(tapAt);

    const tap = context.createOscillator();
    const gain = context.createGain();
    tap.type = 'sine';
    tap.frequency.setValueAtTime(rank === 1 ? 620 : 470, tapAt);
    tap.frequency.exponentialRampToValueAtTime(210, tapAt + .11);
    gain.gain.setValueAtTime(.001, tapAt);
    gain.gain.exponentialRampToValueAtTime(.18, tapAt + .012);
    gain.gain.exponentialRampToValueAtTime(.001, tapAt + .15);
    tap.connect(gain).connect(context.destination);
    tap.start(tapAt);
    tap.stop(tapAt + .16);
  }

  return { enable, enabled, play };
}
