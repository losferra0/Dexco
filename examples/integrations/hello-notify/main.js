// Hello Notify: the smallest useful Dexco integration.
// - adds one game to the library (it opens the Steam library through a steam:// link);
// - shows a notification in game whenever a game starts.
// It runs in a sandboxed Web Worker: no Node, no DOM, no files, no network beyond what integration.json
// declares. Everything goes through the global `dexco`.

dexco.games.set([
  {
    id: 'demo', // becomes "hello-notify:demo"
    title: 'Hello Dexco',
    launch: { type: 'uri', target: 'steam://open/games' }, // needs "launch": ["steam"]
  },
]).then((n) => console.log(`hello-notify: ${n} game(s) added`));

dexco.on('game', (g) => {
  if (g.state !== 'start') return;
  dexco.notify({ title: `Have fun with ${g.title}!`, text: 'Greetings from Hello Notify.' });
});
