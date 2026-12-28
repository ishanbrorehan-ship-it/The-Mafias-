const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

const ROLE_INFO = {
  mafia: { id: 'mafia', name: 'Mafia', team: 'mafia' },
  friend_zone: { id: 'friend_zone', name: 'Friend Zone Mafia', team: 'mafia' },
  doctor: { id: 'doctor', name: 'Doctor', team: 'citizen' },
  martian: { id: 'martian', name: 'Martian', team: 'citizen' },
  slay: { id: 'slay', name: 'Slay', team: 'citizen' },
  cubic: { id: 'cubic', name: 'Cubic', team: 'citizen' },
  timmy: { id: 'timmy', name: 'Timmy', team: 'citizen' },
  spiritual_eye: { id: 'spiritual_eye', name: 'Spiritual Eye', team: 'citizen' },
  vengeful: { id: 'vengeful', name: 'Vengeful', team: 'citizen' }
};

function buildDeck(count) {
  if (count === 4) return ['mafia', 'doctor', 'martian', 'vengeful'];
  if (count === 5) return ['mafia', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  if (count === 6) return ['mafia', 'mafia', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  // More than 6 players -> include Friend Zone Mafia!
  const deck = ['mafia', 'mafia', 'friend_zone', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  if (count >= 8) deck.push('cubic');
  if (count >= 9) deck.push('slay');
  if (count >= 10) deck.push('timmy');
  return deck;
}

const rooms = new Map();

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(c) ? makeCode() : c;
}

function isMafia(p) { return p && (p.roleId === 'mafia' || p.roleId === 'friend_zone'); }
function getP(room, id) { return room.players.find(p => p.id === id); }
function living(room) { return room.players.filter(p => p.alive); }
function livingMafia(room) { return room.players.filter(p => p.alive && isMafia(p)); }
function livingCitizens(room) { return room.players.filter(p => p.alive && !isMafia(p)); }

function clearVoteCueTimer(room) {
  if (room.voteCueTimer) {
    clearTimeout(room.voteCueTimer);
    room.voteCueTimer = null;
  }
}

function speakAll(room, text) {
  room.lastAnnouncement = text;
  io.to(room.code).emit('narrator:speak', { text });
}

function ensureKillVoter(room) {
  const current = getP(room, room.killVoterId);
  if (current && current.alive && isMafia(current)) return;
  const next = livingMafia(room).find(p => p.roleId === 'mafia') || livingMafia(room)[0];
  room.killVoterId = next ? next.id : null;
}

function broadcast(room) {
  ensureKillVoter(room);
  for (const p of room.players) {
    const sock = io.sockets.sockets.get(p.socketId);
    if (!sock) continue;
    const amMafia = isMafia(p);

    sock.emit('room:state', {
      code: room.code,
      phase: room.phase,
      round: room.round,
      hostId: room.hostId,
      killVoterId: amMafia ? room.killVoterId : null,
      lastAnnouncement: room.lastAnnouncement,
      mafiaAlive: livingMafia(room).length,
      citizensAlive: livingCitizens(room).length,
      me: {
        id: p.id,
        name: p.name,
        roleId: p.roleId,
        alive: p.alive,
        isMafia: amMafia,
        hasKillVote: room.killVoterId === p.id && p.alive && amMafia,
        isMuted: room.mutedId === p.id && p.alive,
        doctorSelfSavesLeft: p.doctorSelfSavesLeft,
        spiritualPeeksLeft: p.spiritualPeeksLeft,
        timmyCloneUsed: p.timmyCloneUsed,
        timmyClonedThisRound: p.timmyClonedThisRound,
        activeTurn: room.nightActiveRoles.includes(p.roleId) && room.phase === 'night' && p.alive,
        sleeping: room.phase === 'night' && p.alive && !room.nightActiveRoles.includes(p.roleId) && !(amMafia && (room.nightActiveRoles.includes('mafia') || room.nightActiveRoles.includes('friend_zone')))
      },
      players: room.players.map(o => {
        const showRole = room.phase === 'gameover' || !o.alive || o.id === p.id;
        return {
          id: o.id,
          name: o.name,
          isHost: o.id === room.hostId,
          alive: o.alive,
          connected: o.connected,
          isMafiaAlly: amMafia && isMafia(o),
          isMuted: room.mutedId === o.id && o.alive,
          roleId: showRole ? o.roleId : null,
          eyeCard: (p.eyeCards && p.eyeCards[o.id]) || null, // 'red' | 'green' | null
          voted: !!(room.votes && room.votes[o.id] !== undefined)
        };
      }),
      pendingReaction: room.pendingReaction ? { kind: room.pendingReaction.kind, actorId: room.pendingReaction.actorId } : null,
      nightDone: {
        mafia: !!room.nightChoices.mafia,
        friend_zone: !!room.nightChoices.friend_zone,
        doctor: !!room.nightChoices.doctor,
        spiritual_eye: !!room.nightChoices.spiritual_eye_done
      },
      dayChat: room.dayChat,
      mafiaChat: amMafia ? room.mafiaChat : [],
      winner: room.winner,
      winReason: room.winReason,
      hasCubicPending: room.phase === 'cubic' && p.roleId === 'cubic',
      timmyPending: room.phase === 'vote_timmy' && p.roleId === 'timmy' && p.alive && !p.timmyCloneUsed
    });
  }
}

function checkWin(room) {
  const m = livingMafia(room).length;
  const c = livingCitizens(room).length;
  if (m === 0) {
    clearVoteCueTimer(room);
    room.phase = 'gameover';
    room.winner = 'citizen';
    room.winReason = 'All Mafias have been eliminated! Citizens win.';
    speakAll(room, 'Game over! All Mafias are out. Citizens win!');
    broadcast(room);
    return true;
  }
  if (m >= c) {
    clearVoteCueTimer(room);
    room.phase = 'gameover';
    room.winner = 'mafia';
    room.winReason = `Mafia (${m}) equals or outnumbers Citizens (${c}). Mafia wins!`;
    speakAll(room, 'Game over! The Mafias win!');
    broadcast(room);
    return true;
  }
  return false;
}

function markDead(room, victim, reason, announcements) {
  if (!victim || !victim.alive) return;
  victim.alive = false;
  if (reason) announcements.push(`${victim.name} ${reason}.`);

  // Vengeful ALWAYS gets to kill one more person, even if killed via Cubic link!
  if (victim.roleId === 'vengeful') {
    room.reactionQueue.push({ kind: 'vengeful', actorId: victim.id });
  }
  // Cubic link chains the partner to die too
  if (room.linkedIds && room.linkedIds.includes(victim.id)) {
    const partnerId = room.linkedIds.find(id => id !== victim.id);
    const partner = getP(room, partnerId);
    if (partner && partner.alive) {
      room.reactionQueue.push({ kind: 'cubic', actorId: victim.id, partnerId });
    }
  }
  // Slay steals a living player's card
  if (victim.roleId === 'slay' && !victim.slayUsed) {
    room.reactionQueue.push({ kind: 'slay', actorId: victim.id });
  }
}

function runReactions(room, afterPhase, announcements) {
  if (room.reactionQueue.length === 0) {
    room.pendingReaction = null;
    if (announcements.length) speakAll(room, announcements.join(' '));
    if (checkWin(room)) return;
    if (afterPhase === 'night') {
      room.round++;
      startNight(room);
    } else {
      startDay(room, announcements.length === 0);
    }
    return;
  }

  // Order: Vengeful -> Cubic -> Slay
  const order = { vengeful: 1, cubic: 2, slay: 3 };
  room.reactionQueue.sort((a, b) => order[a.kind] - order[b.kind]);
  const rx = room.reactionQueue.shift();

  if (rx.kind === 'cubic') {
    const partner = getP(room, rx.partnerId);
    const actor = getP(room, rx.actorId);
    if (partner && partner.alive) {
      markDead(room, partner, `was linked to ${actor.name} and died too`, announcements);
    }
    return runReactions(room, afterPhase, announcements);
  }

  if (living(room).length === 0) {
    return runReactions(room, afterPhase, announcements);
  }

  room.phase = 'reaction';
  room.reactionAfter = afterPhase;
  room.reactionAnnouncements = announcements;
  room.pendingReaction = rx;
  if (rx.kind === 'vengeful') {
    const v = getP(room, rx.actorId);
    speakAll(room, `${announcements.join(' ')} Vengeful ${v.name}, wake up and choose someone to take down with you.`.trim());
    room.reactionAnnouncements = [];
  } else if (rx.kind === 'slay') {
    const s = getP(room, rx.actorId);
    speakAll(room, `${announcements.join(' ')} Slay ${s.name}, choose a living player to take their card.`.trim());
    room.reactionAnnouncements = [];
  }
  broadcast(room);
}

function startNight(room) {
  if (checkWin(room)) return;
  clearVoteCueTimer(room);
  room.phase = 'night';
  room.mutedId = null;
  room.mafiaChat = [];
  room.players.forEach(p => { p.timmyClonedThisRound = false; });
  room.nightChoices = { mafia: null, friend_zone: null, doctor: null, spiritual_eye_done: false };
  room.nightActiveRoles = [];
  if (livingMafia(room).length) room.nightActiveRoles.push('mafia');
  if (room.players.some(p => p.alive && p.roleId === 'friend_zone')) room.nightActiveRoles.push('friend_zone');
  if (room.players.some(p => p.alive && p.roleId === 'doctor')) room.nightActiveRoles.push('doctor');
  if (room.players.some(p => p.alive && p.roleId === 'spiritual_eye' && p.spiritualPeeksLeft > 0)) room.nightActiveRoles.push('spiritual_eye');
  else room.nightChoices.spiritual_eye_done = true;

  ensureKillVoter(room);
  speakAll(room, `Night ${room.round}. Everyone, close your eyes and sleep. Special roles, wake up.`);
  broadcast(room);
}

function checkNightComplete(room) {
  const needMafia = livingMafia(room).length > 0;
  const needFZ = room.players.some(p => p.alive && p.roleId === 'friend_zone');
  const needDoc = room.players.some(p => p.alive && p.roleId === 'doctor');
  const needEye = room.players.some(p => p.alive && p.roleId === 'spiritual_eye' && p.spiritualPeeksLeft > 0);

  if (needMafia && !room.nightChoices.mafia) return;
  if (needFZ && !room.nightChoices.friend_zone) return;
  if (needDoc && !room.nightChoices.doctor) return;
  if (needEye && !room.nightChoices.spiritual_eye_done) return;

  // Resolve night!
  const announcements = [];
  if (room.nightChoices.friend_zone) {
    const m = getP(room, room.nightChoices.friend_zone);
    if (m && m.alive) {
      room.mutedId = m.id;
      announcements.push(`${m.name} has been muted and cannot talk or text today.`);
    }
  }

  room.reactionQueue = [];
  const killId = room.nightChoices.mafia;
  const saveId = room.nightChoices.doctor;

  if (killId) {
    const victim = getP(room, killId);
    // EXACT RULE: Only announce Doctor save if Mafia targeted THAT EXACT person!
    if (killId === saveId) {
      announcements.push(`The Doctor saved ${victim.name}!`);
    } else if (victim && victim.alive) {
      markDead(room, victim, 'was killed last night', announcements);
    }
  }

  runReactions(room, 'day', announcements);
}

function startDay(room, silentIntro = false) {
  room.phase = 'day';
  clearVoteCueTimer(room);
  const msg = silentIntro
    ? 'It is morning. Nobody died last night. You have three minutes to discuss.'
    : 'You have three minutes to discuss.';
  speakAll(room, msg);

  // Soft 3-minute voice cue (NOT a forced timer!)
  room.voteCueTimer = setTimeout(() => {
    if (room.phase === 'day') {
      speakAll(room, 'Please vote.');
      broadcast(room);
    }
  }, 3 * 60 * 1000);

  broadcast(room);
}

function openVoting(room) {
  clearVoteCueTimer(room);
  room.votes = {};
  const timmy = room.players.find(p => p.alive && p.roleId === 'timmy' && !p.timmyCloneUsed);
  if (timmy) {
    room.phase = 'vote_timmy';
    speakAll(room, 'Time to vote.');
    broadcast(room);
    return;
  }
  room.phase = 'vote';
  speakAll(room, 'Please cast your votes now.');
  broadcast(room);
}

function checkVotesComplete(room) {
  const alive = living(room);
  if (!alive.every(p => room.votes[p.id] !== undefined)) {
    return broadcast(room);
  }
  const tally = {};
  for (const p of alive) {
    const tid = room.votes[p.id];
    if (tid === 'skip') continue;
    const w = p.timmyClonedThisRound ? 2 : 1;
    tally[tid] = (tally[tid] || 0) + w;
  }
  let max = 0, tops = [];
  for (const [tid, count] of Object.entries(tally)) {
    if (count > max) { max = count; tops = [tid]; }
    else if (count === max) tops.push(tid);
  }
  room.reactionQueue = [];
  const announcements = [];
  if (tops.length === 1 && max > 0) {
    const out = getP(room, tops[0]);
    markDead(room, out, 'was voted out', announcements);
  } else {
    announcements.push('The vote was a tie. Nobody was eliminated.');
  }
  runReactions(room, 'night', announcements);
}

io.on('connection', (socket) => {
  let myRoom = null;
  let myId = null;

  socket.on('room:create', ({ name }) => {
    const code = makeCode();
    const pid = `p_${Math.random().toString(36).slice(2, 9)}`;
    const room = {
      code, hostId: pid, phase: 'lobby', round: 1,
      players: [{
        id: pid, socketId: socket.id, name: (name || 'Player 1').trim().slice(0, 18),
        connected: true, roleId: null, alive: true, slayUsed: false,
        doctorSelfSavesLeft: 3, spiritualPeeksLeft: 4,
        timmyCloneUsed: false, timmyClonedThisRound: false, eyeCards: {}
      }],
      killVoterId: null, linkedIds: null, mutedId: null,
      nightActiveRoles: [], nightChoices: {}, votes: {},
      dayChat: [], mafiaChat: [], reactionQueue: [],
      pendingReaction: null, winner: null, winReason: '',
      lastAnnouncement: '', voteCueTimer: null
    };
    rooms.set(code, room);
    myRoom = room; myId = pid;
    socket.join(code);
    broadcast(room);
  });

  socket.on('room:join', ({ code, name }) => {
    const room = rooms.get(String(code || '').toUpperCase().trim());
    if (!room) return socket.emit('room:error', 'Room code not found.');
    if (room.phase !== 'lobby') return socket.emit('room:error', 'Game already started.');
    if (room.players.length >= 10) return socket.emit('room:error', 'Room is full (10/10).');
    const pid = `p_${Math.random().toString(36).slice(2, 9)}`;
    room.players.push({
      id: pid, socketId: socket.id, name: (name || 'Player').trim().slice(0, 18),
      connected: true, roleId: null, alive: true, slayUsed: false,
      doctorSelfSavesLeft: 3, spiritualPeeksLeft: 4,
      timmyCloneUsed: false, timmyClonedThisRound: false, eyeCards: {}
    });
    myRoom = room; myId = pid;
    socket.join(room.code);
    broadcast(room);
  });

  socket.on('room:start', () => {
    const room = myRoom;
    if (!room || room.hostId !== myId || room.phase !== 'lobby') return;
    if (room.players.length < 4) {
      return socket.emit('room:error', 'Need at least 4 players to start The Mafias.');
    }
    const deck = buildDeck(room.players.length);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    room.players.forEach((p, i) => {
      p.roleId = deck[i];
      p.alive = true;
      p.slayUsed = false;
      p.doctorSelfSavesLeft = 3;
      p.spiritualPeeksLeft = 4;
      p.timmyCloneUsed = false;
      p.timmyClonedThisRound = false;
      p.eyeCards = {};
    });
    room.round = 1;
    room.linkedIds = null;
    room.mutedId = null;
    room.dayChat = [];
    room.mafiaChat = [];
    ensureKillVoter(room);

    // Emit private role pop-up signal to everyone
    io.to(room.code).emit('game:rolePopup');

    if (room.players.some(p => p.roleId === 'cubic')) {
      room.phase = 'cubic';
      speakAll(room, 'Roles are dealt. Cubic, wake up and link two players.');
      broadcast(room);
    } else {
      startNight(room);
    }
  });

  socket.on('action:cubic', ({ targetIds }) => {
    const room = myRoom;
    if (!room || room.phase !== 'cubic') return;
    const p = getP(room, myId);
    if (!p || p.roleId !== 'cubic') return;
    if (!Array.isArray(targetIds) || targetIds.length !== 2 || targetIds[0] === targetIds[1]) return;
    room.linkedIds = targetIds;
    startNight(room);
  });

  socket.on('action:mafiaKill', ({ targetId }) => {
    const room = myRoom;
    if (!room || room.phase !== 'night') return;
    if (room.killVoterId !== myId) return socket.emit('room:error', 'Only the Mafia with voting power can lock the kill.');
    const t = getP(room, targetId);
    if (!t || !t.alive) return;
    if (isMafia(t)) return socket.emit('room:error', 'Mafia cannot kill another Mafia!');
    room.nightChoices.mafia = t.id;
    broadcast(room);
    checkNightComplete(room);
  });

  socket.on('action:mute', ({ targetId }) => {
    const room = myRoom;
    if (!room || room.phase !== 'night') return;
    const p = getP(room, myId);
    if (!p || !p.alive || p.roleId !== 'friend_zone') return;
    const t = getP(room, targetId);
    if (!t || !t.alive || t.id === p.id) return;
    room.nightChoices.friend_zone = t.id;
    broadcast(room);
    checkNightComplete(room);
  });

  socket.on('action:doctor', ({ targetId }) => {
    const room = myRoom;
    if (!room || room.phase !== 'night') return;
    const p = getP(room, myId);
    if (!p || !p.alive || p.roleId !== 'doctor') return;
    const t = getP(room, targetId);
    if (!t || !t.alive) return;
    if (t.id === p.id) {
      if (p.doctorSelfSavesLeft <= 0) return socket.emit('room:error', 'No self-saves left!');
      p.doctorSelfSavesLeft--;
    }
    room.nightChoices.doctor = t.id;
    broadcast(room);
    checkNightComplete(room);
  });

  socket.on('action:eye', ({ targetId, skip }) => {
    const room = myRoom;
    if (!room || room.phase !== 'night') return;
    const p = getP(room, myId);
    if (!p || !p.alive || p.roleId !== 'spiritual_eye') return;
    if (skip) {
      room.nightChoices.spiritual_eye_done = true;
      broadcast(room);
      return checkNightComplete(room);
    }
    if (p.spiritualPeeksLeft <= 0) return;
    const t = getP(room, targetId);
    if (!t || !t.alive || t.id === p.id) return;
    p.spiritualPeeksLeft--;
    const card = isMafia(t) ? 'red' : 'green';
    p.eyeCards[t.id] = card;
    room.nightChoices.spiritual_eye_done = true;
    socket.emit('eye:card', { name: t.name, card });
    broadcast(room);
    checkNightComplete(room);
  });

  socket.on('chat:mafia', ({ text }) => {
    const room = myRoom;
    if (!room || room.phase !== 'night') return;
    const p = getP(room, myId);
    if (!p || !p.alive || !isMafia(p)) return;
    const clean = String(text || '').trim().slice(0, 180);
    if (!clean) return;
    room.mafiaChat.push({ sender: p.name, text: clean });
    broadcast(room);
  });

  socket.on('chat:day', ({ text }) => {
    const room = myRoom;
    if (!room || room.phase !== 'day') return;
    const p = getP(room, myId);
    if (!p || !p.alive) return;
    // Muted player CANNOT talk or text!
    if (room.mutedId === p.id) return socket.emit('room:error', 'You are muted and cannot text.');
    const clean = String(text || '').trim().slice(0, 180);
    if (!clean) return;
    room.dayChat.push({ sender: p.name, text: clean });
    broadcast(room);
  });

  socket.on('action:startVote', () => {
    const room = myRoom;
    if (!room || room.phase !== 'day' || room.hostId !== myId) return;
    openVoting(room);
  });

  socket.on('action:timmy', ({ useClone }) => {
    const room = myRoom;
    if (!room || room.phase !== 'vote_timmy') return;
    const p = getP(room, myId);
    if (!p || p.roleId !== 'timmy' || !p.alive) return;
    if (useClone && !p.timmyCloneUsed) {
      p.timmyCloneUsed = true;
      p.timmyClonedThisRound = true;
      speakAll(room, 'Timmy cloned himself for two votes!');
    }
    room.phase = 'vote';
    broadcast(room);
  });

  socket.on('action:vote', ({ targetId }) => {
    const room = myRoom;
    if (!room || room.phase !== 'vote') return;
    const p = getP(room, myId);
    if (!p || !p.alive) return;
    room.votes[p.id] = targetId === 'skip' ? 'skip' : targetId;
    checkVotesComplete(room);
  });

  socket.on('action:reaction', ({ targetId }) => {
    const room = myRoom;
    if (!room || room.phase !== 'reaction' || room.pendingReaction?.actorId !== myId) return;
    const actor = getP(room, myId);
    const target = getP(room, targetId);
    if (!target || !target.alive) return;
    const anns = room.reactionAnnouncements || [];

    if (room.pendingReaction.kind === 'vengeful') {
      markDead(room, target, `was taken down by Vengeful ${actor.name}`, anns);
    } else if (room.pendingReaction.kind === 'slay') {
      actor.slayUsed = true;
      actor.roleId = target.roleId;
      actor.alive = true;
      actor.doctorSelfSavesLeft = target.doctorSelfSavesLeft;
      actor.spiritualPeeksLeft = target.spiritualPeeksLeft;
      actor.timmyCloneUsed = target.timmyCloneUsed;
      target.alive = false;
      anns.push(`Slay stole another player's card and returned to the game! ${target.name} died.`);
      ensureKillVoter(room);
      if (target.roleId === 'vengeful') room.reactionQueue.push({ kind: 'vengeful', actorId: target.id });
      if (room.linkedIds && room.linkedIds.includes(target.id)) {
        const pid = room.linkedIds.find(id => id !== target.id);
        const partner = getP(room, pid);
        if (partner && partner.alive) room.reactionQueue.push({ kind: 'cubic', actorId: target.id, partnerId: pid });
      }
    }
    runReactions(room, room.reactionAfter, anns);
  });

  socket.on('disconnect', () => {
    if (!myRoom) return;
    const p = getP(myRoom, myId);
    if (p) { p.connected = false; broadcast(myRoom); }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`The Mafias running on http://localhost:${PORT}`));
