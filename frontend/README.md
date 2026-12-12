# ProjectMentor renderer

Next.js app rendered inside the Electron window. It is built as a static export (`output: "export"`), so it has no server routes; model calls happen in the Electron main process over IPC.

Setup, mock/live modes, and tests are described in the [root README](../README.md).

```bash
npm run dev    # http://localhost:3000, mock mode only when opened in a browser
npm run build  # static export to out/, packaged by electron-forge
npm run lint
```
