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

export function setupRooms({ game, candidates, member, question, save, render, notify, isAnswerPhase, truthLocked, isHost, isApproval = () => false }) {
  let busy = false;
  let sent = '';
  let connected = '';
  let showInvites = false;
  let lobbyStatus = { id: '', players: [], reps: {}, edits: {} };
  let admissionRevision = 0;
  let admitting = false;
  let approvalError = '';

  function invite(room) {
    const link = new URL(location.href);
    link.search = '?view=join';
    link.hash = new URLSearchParams({ room: room.id, lobby: room.tokens.lobby });
    return link.href;
  }

  function representative(team) {
    const current = game();
    const edit = current.representativeEdits?.[team.id];
    const synced = lobbyStatus.id === current.online?.id && (!edit || lobbyStatus.edits[team.id] === edit);
    const selected = synced ? lobbyStatus.reps[team.id] : current.representatives?.[team.id];
    return team.members.includes(selected) ? selected : team.members[0];
  }

  function lobbyFrom(room, result) {
    return {
      id: room.id,
      players: result.players ?? [],
      reps: result.reps ?? {},
      edits: result.state?.representativeEdits ?? {}
    };
  }

  function actingRepresentative(team) {
    const assigned = representative(team);
    const target = game().target;
    if (assigned !== target) return assigned;
    return [team.members[1], ...team.members].find(id => id && id !== target);
  }

  function panel() {
    const current = game();
    if (!current.online) {
      return '<button class="btn small" data-room-create>オンラインルームを作る</button>';
    }
    return `<details class="room-invites" ${showInvites ? 'open' : ''}><summary>オンライン招待リンク</summary>
      <p>全員に同じリンクを送ってください。リンクは作成から24時間有効です。</p>
      <button class="btn small" data-room-link ${current.online.tokens.lobby ? '' : 'disabled'}>共通の参加リンクをコピー</button>
    </details>`;
  }

  function pendingCount() {
    return lobbyStatus.id && lobbyStatus.id === game()?.online?.id
      ? lobbyStatus.players.filter(player => !player.approved).length : 0;
  }

  function approvalPanel() {
    const current = game();
    if (!current?.online) return '<p>司会者画面でオンラインルームを作成すると、ここで承認できます。</p>';
    if (approvalError) return `<p class="notice" role="status">${escape(approvalError)}</p>`;
    if (lobbyStatus.id !== current.online.id) return '<p role="status">参加申請を取得中…</p>';

    function list(players, approved) {
      if (!players.length) return `<p role="status">${approved ? 'まだいません。' : '承認待ちの申請はありません。'}</p>`;
      return `<ul class="approval-list">${players.map(player => {
        const team = current.teams.find(entry => entry.members.includes(player.id));
        const isRepresentative = team && actingRepresentative(team) === player.id;
        return `<li><div><strong>${escape(player.name)}</strong>
          ${current.mode==='solo'?'':`<span>${team ? escape(team.name) : ''} ${approved && isRepresentative ? '・代表' : ''}</span>`}</div>
          <div class="stack">
            ${!approved ? `<button class="btn small primary" data-command="approve" data-player="${escape(player.id)}" aria-label="${escape(player.name)}を承認">承認</button>` : ''}
            <button class="btn small" data-command="remove" data-player="${escape(player.id)}" aria-label="${escape(player.name)}の参加を${approved ? '解除' : '却下'}">${approved ? '参加を解除' : '却下'}</button>
          </div>
        </li>`;
      }).join('')}</ul>`;
    }
    const waiting = lobbyStatus.players.filter(player => !player.approved);
    const admitted = lobbyStatus.players.filter(player => player.approved);
    return `<section class="approval-group"><h3>承認待ち <span>${waiting.length}人</span></h3>
      ${list(waiting, false)}</section>
      <section class="approval-group"><h3>参加中 <span>${admitted.length}人</span></h3>
      ${list(admitted, true)}</section>`;
  }

  function bind() {
    const invites = document.querySelector('.room-invites');
    if (invites) invites.ontoggle = () => { showInvites = invites.open; };
    const create = document.querySelector('[data-room-create]');
    if (create) create.onclick = async () => {
      const current = game();
      create.disabled = true;
      try {
        const online = await request('/rooms', null, { mode: current.mode, teams: current.teams.map(team => team.id) });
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
    const copy = document.querySelector('[data-room-link]');
    if (copy) copy.onclick = async () => {
        const url = invite(game().online);
        try {
          await navigator.clipboard.writeText(url);
          notify('招待リンクをコピーしました');
        } catch {
          window.prompt('この招待リンクをコピーしてください', url);
        }
    };
    document.querySelectorAll('[data-command]').forEach(button => {
      button.onclick = async () => {
        const room = game()?.online;
        if (!room || admitting) return;
        admitting = true;
        admissionRevision++;
        button.disabled = true;
        try {
          const result = await request(`/rooms/${room.id}/admit`, room.tokens.host, {
            command: button.dataset.command, member: button.dataset.player
          });
          if (game()?.online?.id !== room.id) return;
          lobbyStatus = lobbyFrom(room, result);
          render();
        } catch (error) {
          notify(error.message);
        } finally {
          admitting = false;
          button.disabled = false;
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
      targetId: current.target,
      question: question(current.question)?.text ?? '',
      candidates: open ? candidates(current).map(({ id, name, emoji }) => ({ id, name, emoji })) : [],
      teams: current.teams.map(({ id, name }) => ({ id, name })),
      representatives: current.representatives ?? {},
      representativeEdits: current.representativeEdits ?? {},
      roster: current.teams.flatMap(team => team.members.flatMap(id => {
        const person = member(id);
        return person ? [{ id, name: person.name, emoji: person.emoji, team: team.id }] : [];
      })),
      ready: Object.fromEntries([
        ['truth', truthLocked(current)],
        ...current.teams.map(team => [team.id, team.answers.length === 3])
      ])
    };
  }

  async function sync() {
    const current = game();
    const room = current?.online;
    const approvalOnly = isApproval();
    if ((!isHost() && !approvalOnly) || !room || busy || admitting) return;
    busy = true;
    try {
      const path = `/rooms/${room.id}`;
      if (approvalOnly) {
        const revision = admissionRevision;
        const result = await request(path, room.tokens.host);
        if (!isApproval() || game()?.online?.id !== room.id || revision !== admissionRevision) return;
        const updated = lobbyFrom(room, result);
        if (approvalError || JSON.stringify(lobbyStatus) !== JSON.stringify(updated)) {
          lobbyStatus = updated;
          approvalError = '';
          render();
        }
        return;
      }
      const state = snapshot(current, room);
      const fingerprint = JSON.stringify(state);
      const result = await (sent === fingerprint && connected === room.id
        ? request(path, room.tokens.host)
        : request(path + '/state', room.tokens.host, { state }));
      sent = fingerprint;
      connected = room.id;
      let changed = false;
      if (game() !== current) return;
      if (result.lobby && room.tokens.lobby !== result.lobby) {
        room.tokens.lobby = result.lobby;
        save();
        changed = true;
      }
      const nextLobby = lobbyFrom(room, result);
      if (JSON.stringify(lobbyStatus) !== JSON.stringify(nextLobby)) {
        lobbyStatus = nextLobby;
        changed = true;
      }
      const roundAnswers = isAnswerPhase(current) && result.state?.key === room.key ? result.answers : null;
      for (const [role, ids] of Object.entries(roundAnswers ?? {})) {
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
      const message = error.message || 'ルームとの接続が切れました。再接続しています。';
      if (approvalOnly) {
        if (approvalError !== message) {
          approvalError = message;
          render();
        }
      } else {
        if (connected !== 'error') notify(message);
        connected = 'error';
      }
    } finally {
      busy = false;
    }
  }

  setInterval(sync, pollInterval);
  return { panel, approvalPanel, pendingCount, bind, sync, representative, actingRepresentative };
}

export function startParticipant(root) {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('room');
  const lobby = params.get('lobby');
  const legacyInvite = params.get('invite');
  if (!id || (!lobby && !legacyInvite)) {
    root.innerHTML = '<main class="shell"><section class="panel"><h2>招待リンクを開いてください</h2></section></main>';
    return;
  }
  const path = `/rooms/${encodeURIComponent(id)}`;
  const sessionKey = `nexus-join:${id}`;
  let playerToken;
  if (lobby) {
    try { playerToken = localStorage.getItem(sessionKey); } catch {}
  }
  let chosen = '';
  let teamChoice = '';
  let current;
  let selected = [];
  let errorMessage = '';
  let pending = false;
  let stopped = false;
  let fingerprint = '';

  function displayLobby() {
    const roster = current?.roster ?? [];
    const available = roster.some(person => person.id === chosen);
    root.innerHTML = `<main class="shell"><section class="panel">
      <h2>名前を選んで参加</h2>
      ${errorMessage ? `<p class="notice" role="status">${escape(errorMessage)}</p>` : ''}
      ${roster.length ? `<label class="field">あなたの名前
        <select data-name ${pending ? 'disabled' : ''}>
          <option value="">選んでください</option>
          ${roster.map(person => `<option value="${escape(person.id)}" ${chosen === person.id ? 'selected' : ''}>${escape([person.emoji, person.name].filter(Boolean).join(' '))}</option>`).join('')}
        </select>
      </label>
      <p><button class="btn primary" data-claim ${!available || pending ? 'disabled' : ''}>参加を申請</button></p>`
        : `<p role="status">${current ? '選択できる名前がありません。司会者に確認してください。' : 'ルームに接続しています…'}</p>`}
    </section></main>`;
    const select = root.querySelector('[data-name]');
    if (select) select.onchange = () => {
      chosen = select.value;
      root.querySelector('[data-claim]').disabled = !chosen;
    };
    const claim = root.querySelector('[data-claim]');
    if (claim) claim.onclick = async () => {
      pending = true;
      display();
      try {
        const result = await request(path + '/claim', lobby, { member: chosen });
        playerToken = result.token;
        try { localStorage.setItem(sessionKey, playerToken); } catch {}
        receive({ role: 'pending', name: roster.find(person => person.id === chosen)?.name });
      } catch (error) {
        errorMessage = error.message;
      } finally {
        pending = false;
        display();
      }
    };
  }

  function display() {
    if (lobby && !playerToken) return displayLobby();
    const state = current?.state;
    const role = current?.role;
    const team = current?.team;
    const solo = current?.mode === 'solo';
    const title = role === 'truth' ? '本人の回答' : solo ? 'あなたの予想' : (team?.name ?? state?.teams.find(team => team.id === role)?.name ?? '対戦ルーム');
    const submitted = Boolean(current?.own || state?.ready[role]);
    const available = state?.open && !submitted;
    const cards = state?.candidates ?? [];
    const label = member => member ? escape([member.emoji, member.name].filter(Boolean).join(' ')) : '—';
    const slots = current?.own ?? selected;
    root.innerHTML = `<main class="shell"><section class="panel">
      <div class="topbar"><h2>${escape(title)}</h2>${state ? `<span>ROUND ${escape(state.round)}</span>` : ''}</div>
      ${current?.name ? `<p>${escape(current.name)}</p>` : ''}
      ${!solo && team?.members.length ? participantRoster(team, label) : ''}
      ${state?.question ? `<h3>${escape(state.target)} · ${escape(state.question)}</h3>` : ''}
      ${errorMessage ? `<p class="notice" role="status">${escape(errorMessage)}</p>` : ''}
      ${state?.open ? `<div class="rank-slots">${[0, 1, 2].map(i => `<div class="rank-slot">${i + 1}位<strong>${label(cards.find(card => card.id === slots[i]))}</strong></div>`).join('')}</div>` : ''}
      ${available ? `<div class="grid members">${cards.map(card => `<button class="member ${selected.includes(card.id) ? 'on' : ''}" aria-pressed="${selected.includes(card.id)}" data-answer="${escape(card.id)}" ${pending ? 'disabled' : ''}>${label(card)}</button>`).join('')}</div>
        <p><button class="btn primary" data-submit ${pending || selected.length !== 3 ? 'disabled' : ''}>回答を送信</button></p>`
        : `<p role="status">${participantStatus(role, submitted)}</p>`}
    </section></main>`;
    const teamSelect = root.querySelector('[data-team-choice]');
    const teamSubmit = root.querySelector('[data-save-team-choice]');
    if (teamSelect && teamSubmit) {
      teamSelect.onchange = () => {
        teamChoice = teamSelect.value;
        teamSubmit.disabled = teamChoice === team.assigned;
      };
      teamSubmit.onclick = async () => {
        pending = true;
        display();
        try {
          receive(await request(path + '/representative', playerToken, { member: teamChoice || team.assigned }));
        } catch (error) {
          errorMessage = error.message;
        } finally {
          pending = false;
          display();
        }
      };
    }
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
        receive(await request(path + '/answer', playerToken ?? legacyInvite, { key: state.key, ids: selected }));
      } catch (error) {
        errorMessage = error.message;
      } finally {
        pending = false;
        display();
      }
    };
  }

  function participantRoster(team, label) {
    const choice = teamChoice || team.assigned;
    return `<section class="team roster-team" style="margin-bottom:1rem">
      <h3>${escape(team.name)}の名簿</h3>
      <ul>${team.members.map(person => `<li>${label(person)}
        ${person.id === team.acting ? `<span class="roster-rep">${person.id === team.assigned ? '代表' : '代理代表'}</span>` : ''}
      </li>`).join('')}</ul>
      <label class="field">チーム代表<select data-team-choice ${pending ? 'disabled' : ''}>
        ${team.members.map(person => `<option value="${escape(person.id)}" ${person.id === choice ? 'selected' : ''}>${label(person)}</option>`).join('')}
      </select></label>
      <p><button class="btn small" data-save-team-choice ${pending || choice === team.assigned ? 'disabled' : ''}>代表を変更</button></p>
    </section>`;
  }

  function participantStatus(role, submitted) {
    if (submitted) return '回答を受け付けました。司会者の進行をお待ちください。';
    if (role === 'pending') return '参加を申請しました。司会者の承認をお待ちください。';
    if (role === 'observer') return '参加中です。本人回答またはチーム代表の入力が必要になると、ここに回答欄が表示されます。';
    return '司会者が回答受付を始めるまでお待ちください。';
  }

  function receive(data) {
    if (current?.state?.key !== data.state?.key || current?.role !== data.role) selected = [];
    if (current?.team?.assigned !== data.team?.assigned) teamChoice = '';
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
        const token = playerToken ?? lobby ?? legacyInvite;
        const response = await request(path, token);
        if (!pending && token === (playerToken ?? lobby ?? legacyInvite)) receive(response);
      } catch (error) {
        if (error.status === 403 && lobby && playerToken) {
          playerToken = null;
          try { localStorage.removeItem(sessionKey); } catch {}
          current = null;
          fingerprint = '';
          errorMessage = 'この端末の参加は解除されました。司会者に確認してください。';
          display();
          setTimeout(poll, pollInterval);
          return;
        }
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
