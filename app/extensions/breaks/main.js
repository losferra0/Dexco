// Break reminder, an official feature (see features.js): how long this session has lasted, first after
// `remindFirst` minutes, then every `remindEvery`.
let ctx = null, timer = null, playing = null; // playing: the game being timed

function time(minutes) {
  const { t } = ctx, m = Math.round(minutes), h = Math.floor(m / 60), r = m % 60;
  const hs = t(h === 1 ? '{n} ora' : '{n} ore', { n: h });
  return h ? (r ? t('{h} e {m} min', { h: hs, m: r }) : hs) : t('{n} min', { n: m });
}
function stop() { clearInterval(timer); timer = playing = null; }

module.exports = {
  start(c) { ctx = c; },
  stop,
  session(s) {
    if (s?.started === playing?.started) return; // paused or resumed: the time goes on
    stop();
    if (!s) return;
    playing = s;
    const { t } = ctx, { remindFirst, remindEvery } = ctx.getSettings();
    const mins = () => (Date.now() - s.started) / 60000;
    let next = remindFirst;
    while (next <= mins()) next += remindEvery; // installed while playing: not for the time before
    timer = setInterval(() => {
      if (mins() < next) return;
      ctx.notify(s.game, { kind: 'remind', label: t('Promemoria'), title: t('Stai giocando da {time}', { time: time(next) }), text: t('Che ne dici di una pausa? Sgranchisciti e riposa gli occhi.') });
      while (next <= mins()) next += remindEvery;
    }, 5000);
  },
  settings(patch) { // the new times count for the game being played too
    if (!playing || !('remindFirst' in patch || 'remindEvery' in patch)) return;
    const s = playing;
    playing = null;
    this.session(s);
  },
};
