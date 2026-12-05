/* 控制抬頭底緣載入進度條 */
(function (global) {
  let activeCount = 0;

  function getElements() {
    const track = document.querySelector("[data-loading-track]");
    const bar = document.querySelector("[data-loading-bar]");
    return { track, bar };
  }

  function start() {
    activeCount += 1;
    const { track, bar } = getElements();
    if (!track || !bar) return;

    track.classList.remove("is-done", "is-determinate");
    bar.style.width = "";
    bar.style.opacity = "1";
    track.classList.add("is-active");
  }

  function setProgress(percent) {
    const { track, bar } = getElements();
    if (!track || !bar) return;

    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    track.classList.add("is-active", "is-determinate");
    track.classList.remove("is-done");
    bar.style.width = `${clamped}%`;
  }

  function done() {
    activeCount = Math.max(0, activeCount - 1);
    if (activeCount > 0) return;

    const { track, bar } = getElements();
    if (!track || !bar) return;

    track.classList.add("is-done");
    window.setTimeout(() => {
      if (activeCount > 0) return;
      track.classList.remove("is-active", "is-determinate", "is-done");
      bar.style.width = "";
      bar.style.opacity = "";
    }, 360);
  }

  global.CdxLoadingBar = {
    start,
    setProgress,
    done
  };
})(window);