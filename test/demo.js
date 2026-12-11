// With ?demo=1 the page drives itself in a loop: open a game, switch section, back,
// open the library, open a game from it, back, back. Uses app.js globals (act, st, homeFocus).
if (new URLSearchParams(location.search).get('demo')) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  (async () => {
    await wait(1500);
    for (;;) {
      act('right'); await wait(700);
      act('ok'); await wait(1900);
      act('nextTab'); await wait(1600);
      act('back'); await wait(1300);
      homeFocus(st.home.length); await wait(800); // library tile
      act('ok'); await wait(1600);
      act('right'); await wait(500); act('down'); await wait(700);
      act('ok'); await wait(1900);
      act('back'); await wait(1300);
      act('back'); await wait(1300);
      homeFocus(0); await wait(600);
    }
  })();
}
