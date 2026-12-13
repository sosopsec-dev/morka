// MORKA entry point.
const params = new URLSearchParams(location.search);
if (params.has('viewer')) {
  import('./dev/viewer.js').then((m) => m.runViewer());
} else {
  import('./game.js').then((m) => m.boot()).catch((e) => {
    console.error(e);
    const err = document.getElementById('err'); if (err) err.textContent = 'FAILED TO START: ' + e.message;
  });
}
