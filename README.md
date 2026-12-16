# Detour

A small self-hosted YouTube viewer. Your browser talks only to your Detour server;
the server talks to YouTube and streams the video back.

## On a Chromebook (no Linux, no dev mode)

The Chromebook is only the viewer. The server runs on a free web host:

1. Unzip this folder (open it in the Files app, right-click the zip, "Extract all").
2. Create a free GitHub account, make a new repository, and drag the unzipped
   files into it (Add file > Upload files). Commit.
3. Create a free Render account (render.com), choose New > Blueprint, and pick the repository.
   Render reads render.yaml and deploys it.
4. In the Render dashboard, open the service's Environment tab and copy ACCESS_KEY. That is your password.
5. Open the service's URL in Chrome. Log in with any username and the password.
6. Optional: Chrome menu > Cast, save and share > Install page as app.

Free tiers sleep when idle (first load can take about a minute) and their terms change,
so check the host's current limits and rules on video traffic.

## On a normal computer

Needs Node 18+.

    npm install
    ACCESS_KEY=pick-a-password npm start

## Caveats

- YouTube often refuses requests from cloud-host IP addresses ("confirm you're not a bot").
  If videos won't play on a hosted server, a home computer or a different host
  may work better. This is the most likely thing to go wrong.
- YouTube changes its internals often. If things break, update youtubei.js
  (rebuild or redeploy to pull the latest version).
- Only combined video+audio formats are proxied (roughly 360p-720p).
- Always keep ACCESS_KEY set so strangers can't use your server.
