export type Theme = "dark" | "light";

export const THEME_STORAGE_KEY = "prelist-theme";

// Runs in <head> before first paint so a saved light theme never flashes dark.
// The server always renders dark, the default for Signal.
export const themeInitScript = `try{if(localStorage.getItem("${THEME_STORAGE_KEY}")==="light")document.documentElement.classList.remove("dark")}catch(e){}`;
