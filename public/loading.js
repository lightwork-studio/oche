// Says on the page when the game's script can't be loaded, or can't run (index.html). It is a file of its own,
// since the desktop build runs no script that is written in the page, and it runs before the script it watches.
// A browser too old for the game has to understand this one, so it is written in the oldest JavaScript.
function loadingSays(what) {
  // Once the game is there, its own messages count. The desktop game has no page to load again, and no other
  // browser.
  if (document.getElementById("loading")) {
    document.documentElement.className = window.ocheDesktop ? "loading-desktop" : what;
  }
}
function loadingFailed(event) {
  if (event.target === window) loadingSays("loading-broken");
  else if (event.target.tagName === "SCRIPT") loadingSays("loading-failed");
}
addEventListener("error", loadingFailed, true);
// A browser that knows no modules leaves the game's script alone without a word.
if (!("noModule" in document.createElement("script"))) loadingSays("loading-broken");
