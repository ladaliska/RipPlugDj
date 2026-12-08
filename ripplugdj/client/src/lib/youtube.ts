let apiPromise: Promise<typeof YT> | null = null;

/** Loads the YouTube IFrame API exactly once. */
export function loadYouTubeApi(): Promise<typeof YT> {
  apiPromise ??= new Promise((resolve, reject) => {
    const w = window as Window & { onYouTubeIframeAPIReady?: () => void };
    w.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.onerror = () => {
      apiPromise = null;
      reject(new Error("Couldn't load the YouTube player."));
    };
    document.head.append(tag);
  });
  return apiPromise;
}
