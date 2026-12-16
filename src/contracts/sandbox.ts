// A tool frame's sandbox flags. The iframe's attribute and SANDBOX_CSP's sandbox directive both carry them: a browser
// grants a frame only the flags both allow.
export const TOOL_SANDBOX = 'allow-scripts allow-downloads allow-modals';
// The permissions a tool frame is delegated, for its copy buttons.
export const TOOL_ALLOW = 'clipboard-write';

// One trusted, standalone worker for browser-side calls to an explicitly granted loopback service. No plugin
// code is loaded here. Its own response restricts it to loopback without opening the app or the frame to HTTP.
export const LOCAL_WORKER = '/sandbox/local.js';
export const LOCAL_WORKER_CSP = "default-src 'none'; connect-src http://localhost:* https://localhost:* http://127.0.0.1:* https://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'";
