# Qify

A fair shared Spotify queue. A host starts a room and shares a QR code. Guests join from their phones and add songs. The queue is ordered fairly across people, and everyone can like songs. Playback goes through the host's Spotify account.

SvelteKit (adapter-node) with SQLite (`node:sqlite`), packaged with Nix and deployed as a systemd service.

## Spotify developer app

Create an app at <https://developer.spotify.com/dashboard>.

- Redirect URI: `https://<your-domain>/auth/callback`
- Copy the client ID and client secret.

Spotify's development-mode limits apply:

- The app owner needs a Premium account.
- Only accounts added under **User Management** can log in as host. You can add up to 5 host accounts.
- Playlists aren't browsable. This is a dev-mode restriction, so Qify offers search only.

## Deploying on NixOS

Add the flake input and the module:

```nix
# flake.nix
inputs.qify.url = "github:<you>/qify";

# in your nixosSystem modules
modules = [
  qify.nixosModules.default
  ({ ... }: {
    services.qify = {
      enable = true;
      origin = "https://qify.example.com";
      market = "DE"; # your country, ISO 3166-1 alpha-2 (default "US")
      environmentFile = "/var/secrets/qify.env";
      # port = 3000;
      # nginx.enable = true; # default: ACME + forceSSL virtualHost for the origin's host
    };
    security.acme = { acceptTerms = true; defaults.email = "you@example.com"; };
  })
];
```

The environment file is not in the Nix store and holds:

```
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
SESSION_SECRET=<long random string, e.g. openssl rand -hex 32>
```

Set `market` (`SPOTIFY_MARKET`) to your country so search results are playable there. The database lives in `/var/lib/qify/qify.db`. The nginx config disables buffering for the `/r/<code>/events` live-update stream. You also need ports 80 and 443 open (`networking.firewall.allowedTCPPorts`).

## Local development

```sh
nix develop
npm install
```

Create `.env` (not loaded in production):

```
ORIGIN=http://localhost:5173
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
SESSION_SECRET=dev-secret
DATABASE_PATH=./qify.db
SPOTIFY_MARKET=US
```

```sh
npm run dev                     # dev server
QIFY_FAKE_CATALOG=1 npm run dev # fake search catalog, no Spotify search calls
npm run seed                    # seed a room with members, songs and likes; prints join URL and cookies
npm test                        # vitest
npm run check                   # svelte-check
```

## Nix

```sh
nix build        # package, binary at result/bin/qify
nix flake check  # unit tests + svelte-check, and a NixOS VM test (needs KVM)
```

When `package-lock.json` changes, update `npmDepsHash` in `nix/package.nix` (set it to `lib.fakeHash` and copy the hash from the build error).
