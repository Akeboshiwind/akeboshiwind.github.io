// The status bar's history: its last messages, oldest first, each { text, refused }.

export const LOG_SIZE = 10;

export const logged = (log, message) => [...log, message].slice(-LOG_SIZE);

// The newest message is the one the status bar shows, unless an edit has cleared it since.
export const earlier = (log, showing) => Math.max(0, log.length - (showing ? 1 : 0));
