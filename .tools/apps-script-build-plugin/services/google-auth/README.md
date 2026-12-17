# Google Auth Service

This folder contains the Google OAuth dev-server plugin.

## Purpose

- Protect local Vite proxy routes that talk to Google APIs.
- Load credentials and token settings from Vite environment variables or a credentials JSON payload.
- Persist OAuth tokens locally and/or in cookies for repeat dev sessions.

## Main Files

- `GoogleAuthService.ts` exports the Vite plugin factory and the OAuth handler.

## Environment Variables

- `GOOGLE_AUTH_ENABLED=true`
- `GOOGLE_AUTH_PROXY_PREFIX=/api`
- `GOOGLE_AUTH_PROXY_TARGET=https://www.googleapis.com`
- `GOOGLE_AUTH_CREDENTIALS_JSON={...}`
- `GOOGLE_AUTH_TOKEN_PATH=.google_token.json`
- `GOOGLE_AUTH_REDIRECT_URI=http://localhost:5173/oauth2callback`
- `GOOGLE_AUTH_SCOPE=scope1,scope2`

## Flow

1. `vite.config.js` loads env values with `loadEnv`.
2. When enabled, it creates the Google auth plugin from env.
3. The plugin injects proxy handling into the dev server.
4. The OAuth handler stores and refreshes tokens as needed.

