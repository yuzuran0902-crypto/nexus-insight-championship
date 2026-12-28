import { formatOdds, formatPoints, payoutFor } from './odds.js';
import { isSolo, predictionSlots } from './game-mode.js';

const escape = value => String(value ?? '').replace(/[&<>"]/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);

const reelDuration = 640;
const turnDuration = 420;
export const flipDuration = reelDuration + turnDuration;

const memberLabel = person => [person?.emoji, person?.name].filter(Boolean).join(' ');

function reel(game, rank, member) {
  const guesses = [...new Set(predictionSlots(game).flatMap(team => team.answers))]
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

function predictionTable(game, member, revealed = [], flipRank) {
  return `<table class="prediction-table">
      <caption>${isSolo(game) ? '各プレイヤーの予想' : '各チームの予想'}</caption>
      <thead><tr><th scope="col">${isSolo(game) ? 'プレイヤー' : 'チーム'}</th><th scope="col">1位</th><th scope="col">2位</th><th scope="col">3位</th></tr></thead>
      <tbody>${predictionSlots(game).map(team => `<tr>
        <th scope="row">${escape(team.name)}</th>
        ${[0,1,2].map(index => predictionCell(team.answers[index], index, game.truth, revealed, member, flipRank)).join('')}
      </tr>`).join('')}</tbody>
    </table>`;
}

export function renderOddsBoard(game, member, animate) {
  const odds = game.odds;
  const digit = value => `<td ${value == null ? '' : `data-odds-value="${value}"`}>${formatOdds(value)}</td>`;
  return `<div class="answer-reveal odds-board ${animate ? 'is-settling' : ''}">
    <header class="odds-title"><span>投票締切！</span><h2>FINAL ODDS</h2></header>
    ${predictionTable(game, member)}
    <table class="prediction-table odds-table">
      <caption>メンバー人気ランキング</caption>
      <thead><tr><th scope="col">メンバー</th><th scope="col">予想数</th><th scope="col">メンバーオッズ</th><th scope="col">1位</th><th scope="col">2位</th><th scope="col">3位</th></tr></thead>
      <tbody>${odds.entries.map((entry, index) => `<tr style="--popularity:${entry.votes / odds.total * 100}%;--rank-shift:${entry.initialPosition - index}">
        <th scope="row"><span class="odds-place">${odds.entries.findIndex(row=>row.votes===entry.votes)+1}位</span> ${escape(memberLabel(member(entry.id)) || '—')} <span class="odds-popularity ${entry.popularity === '大穴' ? 'long-shot' : ''}">${entry.popularity}</span></th>
        <td class="popularity-cell"><span>${entry.votes} / ${odds.total}</span><div class="popularity-gauge" aria-hidden="true"></div></td>
        ${digit(entry.memberOdds)}${entry.rankOdds.map(digit).join('')}
      </tr>`).join('')}</tbody>
    </table>
  </div>`;
}

export function spinOdds(board) {
  const digits = [...board.querySelectorAll('[data-odds-value]')];
  const started = performance.now();
  function update(now) {
    if (!board.isConnected) return;
    const elapsed = now - started;
    for (const digit of digits) {
      const result = Number(digit.dataset.oddsValue);
      digit.textContent = formatOdds(elapsed >= 650 ? result : 1 + Math.sin(Math.floor(elapsed / 45) * 2.2 + result) ** 2 * Math.max(1, result));
    }
    if (elapsed < 650) requestAnimationFrame(update);
  }
  requestAnimationFrame(update);
}

function renderPayout(game, count, flipRank) {
  if (!game.odds || !count) return '';
  const odds = game.odds;
  const exactRank = 4 - count;
  const current = odds.entries.find(entry => entry.id === game.truth[exactRank - 1]);
  const rules = odds.rules;
  return `<section class="reveal-payout ${flipRank ? 'is-rolling' : ''}">
    <h3>${exactRank}位のオッズ <span>メンバー ${formatOdds(current?.memberOdds)} ／ 順位 ${formatOdds(current?.rankOdds[exactRank - 1])}</span></h3>
    <div class="payout-grid">${predictionSlots(game).map(team => {
      const result = payoutFor(game.truth, team.answers, odds, count);
      const latest = result.outcomes.at(-1);
      const gained = latest.memberPoints + latest.rankPoints + result.tripleBonus + result.perfectBonus;
      const equation = (base, multiplier, points) => `<span class="payout-equation">${formatPoints(base)}pt × ${formatOdds(multiplier)} = <strong>${formatPoints(points)}pt</strong></span>`;
      return `<article class="payout-team ${latest.hit ? 'hit' : ''} ${latest.soloHit && odds.total >= 3 ? 'big-hit' : ''}">
        <header><strong>${escape(team.name)}</strong><span class="payout-total">ラウンド ${formatPoints(count === 3 ? result.points : result.rawPoints)}pt</span></header>
        ${flipRank&&gained?`<span class="payout-fly" aria-hidden="true">+${formatPoints(gained)}pt</span>`:''}
        ${latest.soloHit ? `<strong class="solo-hit">単独的中！${odds.total >= 3 ? ' 大穴的中！' : ''}</strong>` : ''}
        ${latest.hit ? equation(rules.oddsMemberPoint, latest.memberOdds, latest.memberPoints) : '<span>今回の加点なし</span>'}
        ${latest.exact ? equation(rules.oddsRankPoint, latest.rankOdds, latest.rankPoints) : ''}
        ${result.triple ? `<span class="payout-bonus triple-bonus">三連複 +${formatPoints(result.tripleBonus)}pt</span>` : ''}
        ${result.perfect ? `<span class="payout-bonus perfect-bonus">三連単 +${formatPoints(result.perfectBonus)}pt</span>` : ''}
      </article>`;
    }).join('')}</div>
  </section>`;
}

export function renderReveal(game, member, flipRank) {
  const count = Math.min(3, Math.max(0, game.revealed));
  const revealed = count ? game.truth.slice(3 - count, 3) : [];
  return `<div class="answer-reveal" style="--reel-time:${reelDuration}ms;--turn-time:${turnDuration}ms;--result-cue:${reelDuration + turnDuration / 2}ms">
    <h2>運命の正解発表！</h2>
    ${predictionTable(game, member, revealed, flipRank)}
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
    ${renderPayout(game, count, flipRank)}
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
