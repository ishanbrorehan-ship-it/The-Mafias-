const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

// =========================================================================
// GEMINI AI EMOTIONAL BOT ENGINE (Optional GEMINI_API_KEY env variable)
// =========================================================================
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

const BOT_PROFILES = [
  { name: 'Aria', mood: 'calm & observant', voicePitch: 1.12, voiceRate: 0.98 },
  { name: 'Kai', mood: 'playful & sarcastic', voicePitch: 0.92, voiceRate: 1.04 },
  { name: 'Noor', mood: 'sharp & suspicious', voicePitch: 1.08, voiceRate: 0.95 },
  { name: 'Leo', mood: 'chill but easily nervous', voicePitch: 0.88, voiceRate: 1.0 },
  { name: 'Maya', mood: 'bold & outspoken', voicePitch: 1.18, voiceRate: 1.06 },
  { name: 'Zane', mood: 'quiet detective vibe', voicePitch: 0.84, voiceRate: 0.92 },
  { name: 'Riya', mood: 'warm & clever', voicePitch: 1.15, voiceRate: 1.0 },
  { name: 'Omar', mood: 'skeptical strategist', voicePitch: 0.9, voiceRate: 0.96 },
  { name: 'Tara', mood: 'fast & energetic', voicePitch: 1.2, voiceRate: 1.08 }
];

async function askGemini(prompt) {
  if (!GEMINI_API_KEY) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.92, maxOutputTokens: 70 }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '').replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    return text ? text.slice(0, 175) : null;
  } catch {
    return null;
  }
}

function fallbackBotLine(room, bot, mode) {
  const others = living(room).filter(p => p.id !== bot.id);
  const pick = others[Math.floor(Math.random() * others.length)];
  if (mode === 'mafia') {
    const v = living(room).filter(p => !isMafia(p));
    const t = v[Math.floor(Math.random() * v.length)];
    return t ? `Watch out for the traps—let's go for ${t.name} tonight.` : 'Stay quiet out there.';
  }
  if (bot.spottedMafiaName && !isMafia(bot)) {
    return `WAIT! I heard footsteps near my cabin last night and saw ${bot.spottedMafiaName}!`;
  }
  if (bot.roleId === 'spiritual_eye') {
    const red = Object.keys(bot.eyeCards || {}).find(id => bot.eyeCards[id] === 'red' && getP(room, id)?.alive);
    if (red) return `Trust me on this—${getP(room, red).name} is bad news. Watch them!`;
  }
  if (isMafia(bot)) {
    const nonM = others.filter(p => !isMafia(p));
    const t = nonM[Math.floor(Math.random() * nonM.length)] || pick;
    return `Honestly ${t?.name || 'someone'} is acting way too nervous around the fire.`;
  }
  const lines = [
    `Did anyone hear a twig snap last night? Something felt off.`,
    `Why is ${pick?.name || 'everyone'} so quiet right now?`,
    `If we tie the vote nothing happens, so let's be sure before voting!`,
    `I'm watching ${pick?.name || 'the circle'} closely.`
  ];
  return lines[Math.floor(Math.random() * lines.length)];
}

async function generateBotReply(room, bot, mode, latestMsg = null) {
  const aliveNames = living(room).map(p => p.name).join(', ');
  const recent = (mode === 'mafia' ? room.mafiaChat : room.dayChat).slice(-8).map(m => `${m.sender}: ${m.text}`).join('\n');
  const allies = isMafia(bot) ? room.players.filter(p => p.alive && isMafia(p) && p.id !== bot.id).map(p => p.name).join(', ') : '';
  const eyeInfo = Object.entries(bot.eyeCards || {}).map(([id, c]) => `${getP(room, id)?.name}=${c === 'red' ? 'RED/MAFIA' : 'GREEN/GOOD'}`).join(', ');
  const heardInfo = bot.spottedMafiaName ? `You secretly woke up at night and spotted ${bot.spottedMafiaName} sneaking outside!` : 'You slept peacefully.';

  const secret = mode === 'mafia'
    ? `You are Mafia (${bot.roleId}) in the PRIVATE Mafia night chat. Allies: ${allies || 'none'}. Never kill another Mafia.`
    : isMafia(bot)
      ? `SECRET: You are Mafia (${bot.roleId}). Allies: ${allies || 'none'}. Act innocent, show human emotion (nervous/confident), deflect suspicion onto non-Mafia.`
      : `SECRET: You are Citizen (${bot.roleId}). ${heardInfo} Spiritual Eye results: ${eyeInfo || 'none'}.`;

  const prompt = [
    `You are ${bot.name}, an emotional human playing "The Mafias" around a 3D campfire.`,
    `Personality: ${bot.mood}.`,
    secret,
    `Round ${room.round}. Alive: ${aliveNames}. Muted today: ${room.mutedId ? getP(room, room.mutedId)?.name : 'none'}.`,
    latestMsg ? `Reply naturally to ${latestMsg.sender}: "${latestMsg.text}".` : `Say one expressive line to kick off the campfire talk.`,
    `Recent chat:\n${recent || '(none)'}`,
    `Write ONLY ONE short human-like message (max 18 words). Show emotion naturally. No "As an AI", no quotes.`
  ].join('\n');

  return (await askGemini(prompt)) || fallbackBotLine(room, bot, mode);
}

// =========================================================================
// ROLE DECK (Exact 4–10 player scaling; Friend Zone ONLY when > 6 players)
// =========================================================================
function buildDeck(count) {
  if (count === 4) return ['mafia', 'doctor', 'martian', 'vengeful'];
  if (count === 5) return ['mafia', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  if (count === 6) return ['mafia', 'mafia', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  const deck = ['mafia', 'mafia', 'friend_zone', 'doctor', 'martian', 'spiritual_eye', 'vengeful'];
  if (count >= 8) deck.push('cubic');
  if (count >= 9) deck.push('slay');
  if (count >= 10) deck.push('timmy');
  return deck;
}

const rooms = new Map();
const delay = (ms) => new Promise(r => setTimeout(r, ms));
const isMafia = (p) => p && (p.roleId === 'mafia' || p.roleId === 'friend_zone');
const getP = (room, id) => room.players.find(p => p.id === id);
const living = (room) => room.players.filter(p => p.alive);
const livingMafia = (room) => room.players.filter(p => p.alive && isMafia(p));
const livingCitizens = (room) => room.players.filter(p => p.alive && !isMafia(p));

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(c) ? makeCode() : c;
}

function clearVoteCue(room) {
  if (room.voteCueTimer) { clearTimeout(room.voteCueTimer); room.voteCueTimer = null; }
}

function speakAll(room, text, extra = {}) {
  room.lastAnnouncement = text;
  io.to(room.code).emit('narrator:speak', { text, ...extra });
}

function ensureKillVoter(room) {
  const cur = getP(room, room.killVoterId);
  if (cur && cur.alive && isMafia(cur)) return;
  const next = livingMafia(room).find(p => !p.isBot && p.roleId === 'mafia')
    || livingMafia(room).find(p => !p.isBot)
    || livingMafia(room).find(p => p.roleId === 'mafia')
    || livingMafia(room)[0];
  room.killVoterId = next ? next.id : null;
}

function broadcast(room) {
  ensureKillVoter(room);
  for (const p of room.players) {
    if (p.isBot || !p.socketId) continue;
    const sock = io.sockets.sockets.get(p.socketId);
    if (!sock) continue;
    const amMafia = isMafia(p);

    sock.emit('room:state', {
      code: room.code,
      phase: room.phase,
      round: room.round,
      hostId: room.hostId,
      aiEnabled: !!GEMINI_API_KEY,
      killVoterId: amMafia ? room.killVoterId : null,
      lastAnnouncement: room.lastAnnouncement,
      mafiaAlive: livingMafia(room).length,
      citizensAlive: livingCitizens(room).length,
      stealthTargetId: (amMafia && room.nightChoices.mafia) ? room.nightChoices.mafia : null,
      me: {
        id: p.id, name: p.name, roleId: p.roleId, alive: p.alive,
        isMafia: amMafia,
        hasKillVote: room.killVoterId === p.id && p.alive && amMafia,
        isMuted: room.mutedId === p.id && p.alive,
        doctorSelfSavesLeft: p.doctorSelfSavesLeft,
        spiritualPeeksLeft: p.spiritualPeeksLeft,
        timmyCloneUsed: p.timmyCloneUsed,
        timmyClonedThisRound: p.timmyClonedThisRound,
        spottedMafiaName: p.spottedMafiaName || null
      },
      players: room.players.map((o, idx) => {
        const showRole = room.phase === 'gameover' || !o.alive || o.id === p.id;
        return {
          id: o.id, seat: idx, name: o.name, isBot: !!o.isBot,
          isHost: o.id === room.hostId, alive: o.alive,
          connected: o.isBot ? true : o.connected,
          isMafiaAlly: amMafia && isMafia(o),
          isMuted: room.mutedId === o.id && o.alive,
          roleId: showRole ? o.roleId : null,
          eyeCard: (p.eyeCards && p.eyeCards[o.id]) || null,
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
  const m = livingMafia(room).length, c = livingCitizens(room).length;
  if (m === 0) {
    clearVoteCue(room);
    room.phase = 'gameover';
    room.winner = 'citizen';
    room.winReason = 'All Mafias have been eliminated! Citizens win!';
    speakAll(room, 'Game over! The shadows are gone. Citizens win!');
    broadcast(room);
    return true;
  }
  if (m >= c) {
    clearVoteCue(room);
    room.phase = 'gameover';
    room.winner = 'mafia';
    room.winReason = `Mafia (${m}) equals or outnumbers Citizens (${c}). Mafia wins!`;
    speakAll(room, 'Game over! Darkness takes the campfire. The Mafias win!');
    broadcast(room);
    return true;
  }
  return false;
}

function markDead(room, victim, reason, anns) {
  if (!victim || !victim.alive) return;
  victim.alive = false;
  if (reason) anns.push(`${victim.name} ${reason}.`);
  if (victim.roleId === 'vengeful') room.reactionQueue.push({ kind: 'vengeful', actorId: victim.id });
  if (room.linkedIds && room.linkedIds.includes(victim.id)) {
    const pid = room.linkedIds.find(id => id !== victim.id);
    const partner = getP(room, pid);
    if (partner && partner.alive) room.reactionQueue.push({ kind: 'cubic', actorId: victim.id, partnerId: pid });
  }
  if (victim.roleId === 'slay' && !victim.slayUsed) room.reactionQueue.push({ kind: 'slay', actorId: victim.id });
}

function applySlaySteal(room, slayP, target, anns) {
  slayP.slayUsed = true;
  slayP.roleId = target.roleId;
  slayP.alive = true;
  slayP.doctorSelfSavesLeft = target.doctorSelfSavesLeft;
  slayP.spiritualPeeksLeft = target.spiritualPeeksLeft;
  slayP.timmyCloneUsed = target.timmyCloneUsed;
  target.alive = false;
  anns.push(`Slay stole another player's card and returned! ${target.name} died.`);
  ensureKillVoter(room);
  if (target.roleId === 'vengeful') room.reactionQueue.push({ kind: 'vengeful', actorId: target.id });
  if (room.linkedIds && room.linkedIds.includes(target.id)) {
    const pid = room.linkedIds.find(id => id !== target.id);
    const partner = getP(room, pid);
    if (partner && partner.alive) room.reactionQueue.push({ kind: 'cubic', actorId: target.id, partnerId: pid });
  }
}

function runReactions(room, afterPhase, anns) {
  if (!room.reactionQueue.length) {
    room.pendingReaction = null;
    if (anns.length) speakAll(room, anns.join(' '));
    if (checkWin(room)) return;
    if (afterPhase === 'night') { room.round++; startNight(room); }
    else startDay(room, anns.length === 0);
    return;
  }
  const order = { vengeful: 1, cubic: 2, slay: 3 };
  room.reactionQueue.sort((a, b) => order[a.kind] - order[b.kind]);
  const rx = room.reactionQueue.shift();

  if (rx.kind === 'cubic') {
    const partner = getP(room, rx.partnerId), actor = getP(room, rx.actorId);
    if (partner && partner.alive) markDead(room, partner, `was linked to ${actor.name} and fell too`, anns);
    return runReactions(room, afterPhase, anns);
  }
  if (!living(room).length) return runReactions(room, afterPhase, anns);

  const actor = getP(room, rx.actorId);
  if (actor.isBot) {
    const cands = living(room);
    const target = cands[Math.floor(Math.random() * cands.length)];
    if (rx.kind === 'vengeful') markDead(room, target, `was taken down by Vengeful ${actor.name}`, anns);
    else applySlaySteal(room, actor, target, anns);
    return runReactions(room, afterPhase, anns);
  }

  room.phase = 'reaction';
  room.reactionAfter = afterPhase;
  room.reactionAnnouncements = [];
  room.pendingReaction = rx;
  speakAll(room, rx.kind === 'vengeful'
    ? `${anns.join(' ')} Vengeful ${actor.name}, wake up and drag one player down with you!`.trim()
    : `${anns.join(' ')} Slay ${actor.name}, pick a living player to steal their card!`.trim());
  broadcast(room);
}

async function runBotNightActions(room) {
  await delay(900);
  if (room.phase !== 'night') return;

  const fz = room.players.find(p => p.alive && p.roleId === 'friend_zone' && p.isBot);
  if (fz && !room.nightChoices.friend_zone) {
    const c = living(room).filter(p => !isMafia(p));
    room.nightChoices.friend_zone = (c[Math.floor(Math.random() * c.length)] || {}).id || null;
  }
  const doc = room.players.find(p => p.alive && p.roleId === 'doctor' && p.isBot);
  if (doc && !room.nightChoices.doctor) {
    const c = living(room).filter(p => doc.doctorSelfSavesLeft > 0 || p.id !== doc.id);
    const pick = c[Math.floor(Math.random() * c.length)];
    if (pick) {
      if (pick.id === doc.id) doc.doctorSelfSavesLeft--;
      room.nightChoices.doctor = pick.id;
    }
  }
  const eye = room.players.find(p => p.alive && p.roleId === 'spiritual_eye' && p.isBot);
  if (eye && !room.nightChoices.spiritual_eye_done) {
    if (eye.spiritualPeeksLeft > 0) {
      const unk = living(room).filter(p => p.id !== eye.id && !eye.eyeCards[p.id]);
      if (unk.length) {
        const pick = unk[Math.floor(Math.random() * unk.length)];
        eye.spiritualPeeksLeft--;
        eye.eyeCards[pick.id] = isMafia(pick) ? 'red' : 'green';
      }
    }
    room.nightChoices.spiritual_eye_done = true;
  }
  const kv = getP(room, room.killVoterId);
  if (kv && kv.isBot && !room.nightChoices.mafia) {
    const victims = living(room).filter(p => !isMafia(p));
    const chosen = victims[Math.floor(Math.random() * victims.length)];
    if (chosen) {
      room.nightChoices.mafia = chosen.id;
      room.nightChoices.mafia_stealth_done = true;
      // 35% chance bot makes too much noise and is spotted by a citizen!
      if (Math.random() < 0.35) {
        const spotter = livingCitizens(room)[Math.floor(Math.random() * livingCitizens(room).length)];
        if (spotter) spotter.spottedMafiaName = kv.name;
      }
    }
  }
  broadcast(room);
  checkNightComplete(room);
}

function startNight(room) {
  if (checkWin(room)) return;
  clearVoteCue(room);
  room.phase = 'night';
  room.mutedId = null;
  room.mafiaChat = [];
  room.players.forEach(p => { p.timmyClonedThisRound = false; p.spottedMafiaName = null; });
  room.nightChoices = { mafia: null, mafia_stealth_done: false, friend_zone: null, doctor: null, spiritual_eye_done: false };
  const hasEye = room.players.some(p => p.alive && p.roleId === 'spiritual_eye' && p.spiritualPeeksLeft > 0);
  if (!hasEye) room.nightChoices.spiritual_eye_done = true;
  ensureKillVoter(room);
  speakAll(room, `Night ${room.round}. Return to your cabins and sleep. Special roles, wake up.`);
  broadcast(room);
  runBotNightActions(room);
}

function checkNightComplete(room) {
  const needMafia = livingMafia(room).length > 0;
  const needFZ = room.players.some(p => p.alive && p.roleId === 'friend_zone');
  const needDoc = room.players.some(p => p.alive && p.roleId === 'doctor');
  const needEye = room.players.some(p => p.alive && p.roleId === 'spiritual_eye' && p.spiritualPeeksLeft > 0);
  if (needMafia && (!room.nightChoices.mafia || !room.nightChoices.mafia_stealth_done)) return;
  if (needFZ && !room.nightChoices.friend_zone) return;
  if (needDoc && !room.nightChoices.doctor) return;
  if (needEye && !room.nightChoices.spiritual_eye_done) return;

  const anns = [];
  if (room.nightChoices.friend_zone) {
    const m = getP(room, room.nightChoices.friend_zone);
    if (m && m.alive) {
      room.mutedId = m.id;
      anns.push(`${m.name} has been muted and cannot talk or text today.`);
    }
  }
  room.reactionQueue = [];
  const killId = room.nightChoices.mafia;
  const saveId = room.nightChoices.doctor;
  if (killId) {
    const victim = getP(room, killId);
    // EXACT Doctor Save Rule
    if (killId === saveId) {
      anns.push(`The Doctor saved ${victim.name}!`);
    } else if (victim && victim.alive) {
      // Send PRIVATE kill animation ONLY to Mafia + killed target!
      io.to(room.code).emit('kill:private', { targetId: victim.id, killerId: room.killVoterId });
      markDead(room, victim, 'was killed in the night', anns);
    }
  }
  runReactions(room, 'day', anns);
}

async function botOpenDayChat(room) {
  const bots = living(room).filter(p => p.isBot && p.id !== room.mutedId).sort(() => Math.random() - 0.5).slice(0, 2);
  for (const b of bots) {
    await delay(1400 + Math.random() * 800);
    if (room.phase !== 'day' || !b.alive || room.mutedId === b.id) return;
    const text = await generateBotReply(room, b, 'day');
    if (room.phase === 'day' && b.alive && room.mutedId !== b.id) {
      room.dayChat.push({ sender: b.name, text, voicePitch: b.voicePitch, voiceRate: b.voiceRate, isBot: true });
      io.to(room.code).emit('bot:speak', { name: b.name, text, pitch: b.voicePitch, rate: b.voiceRate });
      broadcast(room);
    }
  }
}

function startDay(room, peaceful = false) {
  room.phase = 'day';
  clearVoteCue(room);
  speakAll(room, peaceful ? 'Morning rises over the campfire. Nobody died. You have three minutes to discuss.' : 'Gather around the campfire. You have three minutes to discuss.');
  room.voteCueTimer = setTimeout(() => {
    if (room.phase === 'day') { speakAll(room, 'Please vote.'); broadcast(room); }
  }, 3 * 60 * 1000);
  broadcast(room);
  botOpenDayChat(room);
}

function castBotVotes(room) {
  living(room).filter(p => p.isBot).forEach(bot => {
    if (room.votes[bot.id] !== undefined) return;
    const cands = living(room).filter(p => p.id !== bot.id);
    if (bot.spottedMafiaName && !isMafia(bot)) {
      const m = cands.find(c => c.name === bot.spottedMafiaName);
      if (m) { room.votes[bot.id] = m.id; return; }
    }
    const pool = isMafia(bot) ? cands.filter(c => !isMafia(c)) : cands;
    room.votes[bot.id] = pool.length ? pool[Math.floor(Math.random() * pool.length)].id : 'skip';
  });
}

function openVoting(room) {
  clearVoteCue(room);
  room.votes = {};
  const timmy = room.players.find(p => p.alive && p.roleId === 'timmy' && !p.timmyCloneUsed);
  if (timmy && !timmy.isBot) {
    room.phase = 'vote_timmy';
    speakAll(room, 'Time to vote.');
    broadcast(room);
    return;
  }
  if (timmy && timmy.isBot && Math.random() < 0.5) {
    timmy.timmyCloneUsed = true;
    timmy.timmyClonedThisRound = true;
    speakAll(room, 'Timmy cloned himself for two votes!');
  }
  room.phase = 'vote';
  speakAll(room, 'Cast your votes around the campfire!');
  castBotVotes(room);
  checkVotesComplete(room);
}

function checkVotesComplete(room) {
  const alive = living(room);
  if (!alive.every(p => room.votes[p.id] !== undefined)) return broadcast(room);
  const tally = {};
  for (const p of alive) {
    const tid = room.votes[p.id];
    if (tid === 'skip') continue;
    tally[tid] = (tally[tid] || 0) + (p.timmyClonedThisRound ? 2 : 1);
  }
  let max = 0, tops = [];
  for (const [tid, count] of Object.entries(tally)) {
    if (count > max) { max = count; tops = [tid]; }
    else if (count === max) tops.push(tid);
  }
  room.reactionQueue = [];
  const anns = [];
  // EXACT TIE RULE: Skip and continue the game!
  if (tops.length === 1 && max > 0) {
    markDead(room, getP(room, tops[0]), 'was voted out around the campfire', anns);
  } else {
    anns.push('It is a tie vote! Skipping elimination—moving on to the next night.');
  }
  runReactions(room, 'night', anns);
}

io.on('connection', (socket) => {
  let myRoom = null, myId = null;

  socket.on('room:create', ({ name }) => {
    const code = makeCode();
    const pid = `p_${Math.random().toString(36).slice(2, 9)}`;
    const room = {
      code, hostId: pid, phase: 'lobby', round: 1,
      players: [{
        id: pid, socketId: socket.id, name: (name || 'Player 1').trim().slice(0, 18),
        isBot: false, connected: true, roleId: null, alive: true, slayUsed: false,
        doctorSelfSavesLeft: 3, spiritualPeeksLeft: 4,
        timmyCloneUsed: false, timmyClonedThisRound: false, eyeCards: {}
      }],
      killVoterId: null, linkedIds: null, mutedId: null,
      nightChoices: {}, votes: {}, dayChat: [], mafiaChat: [],
      reactionQueue: [], pendingReaction: null, winner: null, winReason: '',
      lastAnnouncement: '', voteCueTimer: null, botReplyBusy: false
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
    if (room.players.length >= 10) return socket.emit('room:error', 'Room full (10/10).');
    const pid = `p_${Math.random().toString(36).slice(2, 9)}`;
    room.players.push({
      id: pid, socketId: socket.id, name: (name || 'Player').trim().slice(0, 18),
      isBot: false, connected: true, roleId: null, alive: true, slayUsed: false,
      doctorSelfSavesLeft: 3, spiritualPeeksLeft: 4,
      timmyCloneUsed: false, timmyClonedThisRound: false, eyeCards: {}
    });
    myRoom = room; myId = pid;
    socket.join(room.code);
    broadcast(room);
  });

  socket.on('room:addBot', () => {
    const room = myRoom;
    if (!room || room.hostId !== myId || room.phase !== 'lobby' || room.players.length >= 10) return;
    const used = new Set(room.players.map(p => p.name));
    const prof = BOT_PROFILES.find(b => !used.has(b.name)) || { name: `Bot ${room.players.length}`, mood: 'clever', voicePitch: 1, voiceRate: 1 };
    room.players.push({
      id: `bot_${Math.random().toString(36).slice(2, 8)}`,
      socketId: null, name: prof.name, mood: prof.mood,
      voicePitch: prof.voicePitch, voiceRate: prof.voiceRate,
      isBot: true, connected: true, roleId: null, alive: true, slayUsed: false,
      doctorSelfSavesLeft: 3, spiritualPeeksLeft: 4,
      timmyCloneUsed: false, timmyClonedThisRound: false, eyeCards: {}
    });
    broadcast(room);
  });

  socket.on('room:removeBot', ({ botId }) => {
    if (!myRoom || myRoom.hostId !== myId || myRoom.phase !== 'lobby') return;
    myRoom.players = myRoom.players.filter(p => !(p.id === botId && p.isBot));
    broadcast(myRoom);
  });

  socket.on('room:start', () => {
    const room = myRoom;
    if (!room || room.hostId !== myId || room.phase !== 'lobby') return;
    if (room.players.length < 4) return socket.emit('room:error', 'Need at least 4 players to start!');
    const deck = buildDeck(room.players.length);
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    room.players.forEach((p, i) => {
      p.roleId = deck[i]; p.alive = true; p.slayUsed = false;
      p.doctorSelfSavesLeft = 3; p.spiritualPeeksLeft = 4;
      p.timmyCloneUsed = false; p.timmyClonedThisRound = false;
      p.eyeCards = {}; p.spottedMafiaName = null;
    });
    room.round = 1; room.linkedIds = null; room.mutedId = null;
    room.dayChat = []; room.mafiaChat = [];
    ensureKillVoter(room);
    io.to(room.code).emit('game:cardPick');

    const cubic = room.players.find(p => p.roleId === 'cubic');
    if (cubic && !cubic.isBot) {
      room.phase = 'cubic';
      speakAll(room, 'Pick your secret card! Cubic, link two players before night falls.');
      broadcast(room);
    } else if (cubic && cubic.isBot) {
      const pool = [...room.players];
      const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      const b = pool[Math.floor(Math.random() * pool.length)];
      room.linkedIds = [a.id, b.id];
      startNight(room);
    } else {
      startNight(room);
    }
  });

  socket.on('action:cubic', ({ targetIds }) => {
    if (!myRoom || myRoom.phase !== 'cubic') return;
    const p = getP(myRoom, myId);
    if (!p || p.roleId !== 'cubic' || !Array.isArray(targetIds) || targetIds.length !== 2) return;
    myRoom.linkedIds = targetIds;
    startNight(myRoom);
  });

  socket.on('action:mafiaTarget', ({ targetId }) => {
    if (!myRoom || myRoom.phase !== 'night' || myRoom.killVoterId !== myId) return;
    const t = getP(myRoom, targetId);
    if (!t || !t.alive || isMafia(t)) return socket.emit('room:error', 'Mafia cannot kill another Mafia!');
    myRoom.nightChoices.mafia = t.id;
    broadcast(myRoom);
  });

  // Sent when Mafia completes the 3D stealth mini-game!
  socket.on('action:stealthResult', ({ caught }) => {
    const room = myRoom;
    if (!room || room.phase !== 'night' || room.killVoterId !== myId) return;
    room.nightChoices.mafia_stealth_done = true;
    // SECRET: If Mafia made too much noise, a citizen spots them (Mafia is NOT told!)
    if (caught) {
      const citizens = livingCitizens(room);
      const spotter = citizens[Math.floor(Math.random() * citizens.length)];
      if (spotter) spotter.spottedMafiaName = getP(room, myId).name;
    }
    checkNightComplete(room);
  });

  socket.on('action:mute', ({ targetId }) => {
    const room = myRoom;
    const p = getP(room, myId), t = getP(room, targetId);
    if (!room || room.phase !== 'night' || !p || p.roleId !== 'friend_zone' || !t || !t.alive) return;
    room.nightChoices.friend_zone = t.id;
    broadcast(room);
    checkNightComplete(room);
  });

  socket.on('action:doctor', ({ targetId }) => {
    const room = myRoom;
    const p = getP(room, myId), t = getP(room, targetId);
    if (!room || room.phase !== 'night' || !p || p.roleId !== 'doctor' || !t || !t.alive) return;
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
    const p = getP(room, myId);
    if (!room || room.phase !== 'night' || !p || p.roleId !== 'spiritual_eye') return;
    if (skip) { room.nightChoices.spiritual_eye_done = true; broadcast(room); return checkNightComplete(room); }
    const t = getP(room, targetId);
    if (p.spiritualPeeksLeft <= 0 || !t || !t.alive || t.id === p.id) return;
    p.spiritualPeeksLeft--;
    const card = isMafia(t) ? 'red' : 'green';
    p.eyeCards[t.id] = card;
    room.nightChoices.spiritual_eye_done = true;
    socket.emit('eye:card', { name: t.name, card });
    broadcast(room);
    checkNightComplete(room);
  });

  socket.on('chat:mafia', async ({ text }) => {
    const room = myRoom, p = getP(room, myId);
    if (!room || room.phase !== 'night' || !p || !p.alive || !isMafia(p)) return;
    const clean = String(text || '').trim().slice(0, 180);
    if (!clean) return;
    room.mafiaChat.push({ sender: p.name, text: clean });
    broadcast(room);
    const bot = livingMafia(room).find(b => b.isBot);
    if (bot && !room.botReplyBusy) {
      room.botReplyBusy = true;
      await delay(900);
      const reply = await generateBotReply(room, bot, 'mafia', { sender: p.name, text: clean });
      room.botReplyBusy = false;
      if (room.phase === 'night' && bot.alive) { room.mafiaChat.push({ sender: bot.name, text: reply }); broadcast(room); }
    }
  });

  socket.on('chat:day', async ({ text }) => {
    const room = myRoom, p = getP(room, myId);
    if (!room || room.phase !== 'day' || !p || !p.alive) return;
    if (room.mutedId === p.id) return socket.emit('room:error', 'Muted! Cannot talk or text.');
    const clean = String(text || '').trim().slice(0, 180);
    if (!clean) return;
    room.dayChat.push({ sender: p.name, text: clean });
    broadcast(room);
    const bots = living(room).filter(b => b.isBot && b.id !== room.mutedId);
    if (bots.length && !room.botReplyBusy) {
      room.botReplyBusy = true;
      const bot = bots.find(b => clean.toLowerCase().includes(b.name.toLowerCase())) || bots[Math.floor(Math.random() * bots.length)];
      await delay(1100);
      const reply = await generateBotReply(room, bot, 'day', { sender: p.name, text: clean });
      room.botReplyBusy = false;
      if (room.phase === 'day' && bot.alive && room.mutedId !== bot.id) {
        room.dayChat.push({ sender: bot.name, text: reply, voicePitch: bot.voicePitch, voiceRate: bot.voiceRate, isBot: true });
        io.to(room.code).emit('bot:speak', { name: bot.name, text: reply, pitch: bot.voicePitch, rate: bot.voiceRate });
        broadcast(room);
      }
    }
  });

  socket.on('action:startVote', () => {
    if (!myRoom || myRoom.phase !== 'day' || myRoom.hostId !== myId) return;
    openVoting(myRoom);
  });

  socket.on('action:timmy', ({ useClone }) => {
    if (!myRoom || myRoom.phase !== 'vote_timmy') return;
    const p = getP(myRoom, myId);
    if (!p || p.roleId !== 'timmy' || !p.alive) return;
    if (useClone && !p.timmyCloneUsed) {
      p.timmyCloneUsed = true; p.timmyClonedThisRound = true;
      speakAll(myRoom, 'Timmy cloned himself for two votes!');
    }
    myRoom.phase = 'vote';
    castBotVotes(myRoom);
    checkVotesComplete(myRoom);
  });

  socket.on('action:vote', ({ targetId }) => {
    if (!myRoom || myRoom.phase !== 'vote') return;
    const p = getP(myRoom, myId);
    if (!p || !p.alive) return;
    myRoom.votes[p.id] = targetId === 'skip' ? 'skip' : targetId;
    checkVotesComplete(myRoom);
  });

  socket.on('action:reaction', ({ targetId }) => {
    const room = myRoom;
    if (!room || room.phase !== 'reaction' || room.pendingReaction?.actorId !== myId) return;
    const actor = getP(room, myId), target = getP(room, targetId);
    if (!target || !target.alive) return;
    const anns = room.reactionAnnouncements || [];
    if (room.pendingReaction.kind === 'vengeful') markDead(room, target, `was taken down by Vengeful ${actor.name}`, anns);
    else applySlaySteal(room, actor, target, anns);
    runReactions(room, room.reactionAfter, anns);
  });

  // WebRTC Voice Signaling Relay (for built-in Open Mic / Push-to-Talk!)
  socket.on('rtc:signal', ({ toId, data }) => {
    if (!myRoom) return;
    const target = getP(myRoom, toId);
    if (target && target.socketId) {
      io.to(target.socketId).emit('rtc:signal', { fromId: myId, data });
    }
  });
  socket.on('voice:speaking', ({ speaking }) => {
    if (!myRoom || myRoom.mutedId === myId) return;
    io.to(myRoom.code).emit('voice:speaking', { playerId: myId, speaking: !!speaking });
  });

  socket.on('disconnect', () => {
    if (!myRoom) return;
    const p = getP(myRoom, myId);
    if (p) { p.connected = false; broadcast(myRoom); }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`The Mafias 3D listening on http://localhost:${PORT}`));
