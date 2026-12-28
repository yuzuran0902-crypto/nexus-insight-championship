const endpoint = 'https://nexus-insight-room-sync.laborobo.chatgpt.site';
const pollInterval = 2200;
const escape = value => String(value ?? '').replace(/[&<>"]/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

async function request(path, token, payload) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(endpoint + path, {
    headers,
    method: payload === undefined ? 'GET' : 'POST',
    body: payload === undefined ? undefined : JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  const data = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(data.error || 'ルームに接続できませんでした。'), { status: response.status });
  }
  return data;
}

export function setupRooms({ game, candidates, member, question, save, render, notify, isAnswerPhase, truthLocked, isHost }) {
  let busy = false;
  let sent = '';
  let connected = '';
  let showInvites = false;

  function invite(room, role) {
    const link = new URL(location.href);
    link.search = '?view=join';
    link.hash = new URLSearchParams({ room: room.id, invite: room.tokens[role] });
    return link.href;
  }

  function panel() {
    const current = game();
    if (!current.online) {
      return '<button class="btn small" data-room-create>オンラインルームを作る</button>';
    }
    const roles = [{ id: 'truth', name: '本人の回答用' }, ...current.teams];
    return `<details class="room-invites" ${showInvites ? 'open' : ''}><summary>オンライン招待リンク</summary>
      <p>出題された本人と各チームの代表に、対応するリンクを送ってください。リンクは作成から24時間有効です。</p>
      <div class="stack">${roles.map(role => `<button class="btn small" data-room-role="${escape(role.id)}">${escape(role.name)}のリンクをコピー</button>`).join('')}</div>
    </details>`;
  }

  function bind() {
    const invites = document.querySelector('.room-invites');
    if (invites) invites.ontoggle = () => { showInvites = invites.open; };
    const create = document.querySelector('[data-room-create]');
    if (create) create.onclick = async () => {
      const current = game();
      create.disabled = true;
      try {
        const online = await request('/rooms', null, { teams: current.teams.map(team => team.id) });
        if (game() !== current) return;
        current.online = { ...online, key: crypto.randomUUID(), open: false, applied: [] };
        save();
        render();
        showInvites = true;
        const details = document.querySelector('.room-invites');
        if (details) details.open = true;
        notify('ルームを作成しました');
      } catch (error) {
        notify(error.message);
        create.disabled = false;
      }
    };
    document.querySelectorAll('[data-room-role]').forEach(button => {
      button.onclick = async () => {
        const url = invite(game().online, button.dataset.roomRole);
        try {
          await navigator.clipboard.writeText(url);
          notify('招待リンクをコピーしました');
        } catch {
          window.prompt('この招待リンクをコピーしてください', url);
        }
      };
    });
  }

  function snapshot(current, room) {
    const open = isAnswerPhase(current);
    const newRound = open && (!room.open || room.answerSession !== current.answerSession);
    if (newRound) {
      room.key = crypto.randomUUID();
      room.applied = [];
      room.answerSession = current.answerSession;
    }
    if (room.open !== open || newRound) {
      room.open = open;
      save();
    }
    return {
      key: room.key,
      open,
      round: current.round,
      phase: current.phase,
      target: member(current.target)?.name ?? '',
      question: question(current.question)?.text ?? '',
      candidates: open ? candidates(current).map(({ id, name, emoji }) => ({ id, name, emoji })) : [],
      teams: current.teams.map(({ id, name }) => ({ id, name })),
      ready: Object.fromEntries([
        ['truth', truthLocked(current)],
        ...current.teams.map(team => [team.id, team.answers.length === 3])
      ])
    };
  }

  async function sync() {
    const current = game();
    const room = current?.online;
    if (!isHost() || !room || busy) return;
    busy = true;
    try {
      const state = snapshot(current, room);
      const fingerprint = JSON.stringify(state);
      const path = `/rooms/${room.id}`;
      const result = await (sent === fingerprint && connected === room.id
        ? request(path, room.tokens.host)
        : request(path + '/state', room.tokens.host, { state }));
      sent = fingerprint;
      connected = room.id;
      if (game() !== current || !isAnswerPhase(current) || result.state?.key !== room.key) return;
      let changed = false;
      for (const [role, ids] of Object.entries(result.answers ?? {})) {
        if (room.applied.includes(role)) continue;
        room.applied.push(role);
        if (role === 'truth' && !truthLocked(current)) {
          current.truth = ids;
          current.truthConfirmed = true;
        } else if (role !== 'truth') {
          const team = current.teams.find(entry => entry.id === role);
          if (team && team.answers.length !== 3) team.answers = ids;
        }
        changed = true;
      }
      if (changed) {
        save();
        render();
      }
    } catch (error) {
      if (connected !== 'error') notify(error.message || 'ルームとの接続が切れました。再接続しています。');
      connected = 'error';
    } finally {
      busy = false;
    }
  }

  setInterval(sync, pollInterval);
  return { panel, bind, sync };
}

export function startParticipant(root) {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('room');
  const token = params.get('invite');
  if (!id || !token) {
    root.innerHTML = '<main class="shell"><section class="panel"><h2>招待リンクを開いてください</h2></section></main>';
    return;
  }
  const path = `/rooms/${encodeURIComponent(id)}`;
  let current;
  let selected = [];
  let errorMessage = '';
  let pending = false;
  let stopped = false;
  let fingerprint = '';

  function display() {
    const state = current?.state;
    const role = current?.role;
    const title = role === 'truth' ? '本人の回答' : (state?.teams.find(team => team.id === role)?.name ?? '対戦ルーム');
    const submitted = Boolean(current?.own || state?.ready[role]);
    const available = state?.open && !submitted;
    const cards = state?.candidates ?? [];
    const label = member => member ? escape([member.emoji, member.name].filter(Boolean).join(' ')) : '—';
    const slots = current?.own ?? selected;
    root.innerHTML = `<main class="shell"><section class="panel">
      <div class="topbar"><h2>${escape(title)}</h2>${state ? `<span>ROUND ${escape(state.round)}</span>` : ''}</div>
      ${state?.question ? `<h3>${escape(state.target)} · ${escape(state.question)}</h3>` : ''}
      ${errorMessage ? `<p class="notice" role="status">${escape(errorMessage)}</p>` : ''}
      ${state?.open ? `<div class="rank-slots">${[0, 1, 2].map(i => `<div class="rank-slot">${i + 1}位<strong>${label(cards.find(card => card.id === slots[i]))}</strong></div>`).join('')}</div>` : ''}
      ${available ? `<div class="grid members">${cards.map(card => `<button class="member ${selected.includes(card.id) ? 'on' : ''}" aria-pressed="${selected.includes(card.id)}" data-answer="${escape(card.id)}" ${pending ? 'disabled' : ''}>${label(card)}</button>`).join('')}</div>
        <p><button class="btn primary" data-submit ${pending || selected.length !== 3 ? 'disabled' : ''}>回答を送信</button></p>`
        : `<p role="status">${submitted ? '回答を受け付けました。司会者の進行をお待ちください。' : '司会者が回答受付を始めるまでお待ちください。'}</p>`}
    </section></main>`;
    root.querySelectorAll('[data-answer]').forEach(button => {
      button.onclick = () => {
        const choice = button.dataset.answer;
        if (selected.includes(choice)) selected = selected.filter(item => item !== choice);
        else if (selected.length < 3) selected.push(choice);
        display();
      };
    });
    const submit = root.querySelector('[data-submit]');
    if (submit) submit.onclick = async () => {
      pending = true;
      display();
      try {
        receive(await request(path + '/answer', token, { key: state.key, ids: selected }));
      } catch (error) {
        errorMessage = error.message;
      } finally {
        pending = false;
        display();
      }
    };
  }

  function receive(data) {
    if (current?.state?.key !== data.state?.key) selected = [];
    current = data;
    errorMessage = '';
    const next = JSON.stringify(data);
    if (fingerprint !== next) {
      fingerprint = next;
      display();
    }
  }

  async function poll() {
    if (!pending && !stopped) {
      try {
        const response = await request(path, token);
        if (!pending) receive(response);
      } catch (error) {
        stopped = error.status === 403 || error.status === 404;
        errorMessage = error.status ? error.message : '接続を確認しています…';
        fingerprint = '';
        display();
      }
    }
    if (!stopped) setTimeout(poll, pollInterval);
  }
  display();
  poll();
}
