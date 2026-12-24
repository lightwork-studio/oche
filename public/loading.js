// Says on the page when the game's script can't be loaded (index.html). It is a file of its own, since the
// desktop build runs no script that is written in the page, and it comes before the script it watches.
addEventListener(
  "error",
  (event) => {
    if (event.target instanceof HTMLScriptElement) {
      document.documentElement.classList.add("loading-failed");
    }
  },
  true,
);
