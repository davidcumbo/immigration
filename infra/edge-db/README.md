# infra/edge-db — the tunnel host and the probe

Infrastructure for the edge database transport. **The operator's document is
`docs/runbooks/edge-db.md`** (topology, the one-time setup in order, rollout, rollback, what to watch);
this folder holds the two things it refers to that are not Worker code. The Cloudflare resources
themselves (tunnel, configuration, DNS, Access application + policy, service token) are created by
`scripts/edge-db-setup.mjs` — `plan` by default, `apply` to write, `verify`, `rollback --yes`.

## `cloud-init.yaml` — the tunnel host

Ubuntu 24.04 LTS user-data for the one small machine (AWS Lightsail, Ireland, dual-stack; also valid
on Hetzner / DigitalOcean) whose only job is to run `cloudflared` and forward the tunnel's TCP stream
to Supabase. It installs cloudflared from Cloudflare's apt repository (the exact `signed-by` source line
from pkg.cloudflare.com, codename `noble` — written DEFERRED, in cloud-init's final stage after the
first `apt-get update` and before the runcmd script fetches the keyring, so that update never meets a
source it cannot verify and the boot never ends in `cloud-init status: error`; the apt calls wait up
to 300 s for the dpkg lock the apt-daily timer may hold on first boot), installs it as a systemd
service with the tunnel token, adds a drop-in so it restarts always with 5 s between attempts,
enables unattended upgrades (Ubuntu security origins + `site=pkg.cloudflare.com`, automatic reboot at
04:30 UTC), configures ufw to deny everything inbound and allow everything outbound, and turns off SSH
password and root login. The runbook creates the FIRST host with `--ssh-from` and requires
`cloud-init status --long` = `done` and `systemctl is-active cloudflared` = `active` before it is
sealed; later hosts are created sealed from the same template.

**Never paste the file as-is.** `__TUNNEL_TOKEN__` is its only placeholder:

```sh
node scripts/edge-db-setup.mjs render-cloud-init --out "$TMP/edge-db-cloud-init.yaml"
```

fetches the token for the tunnel `apply` created and writes a rendered copy to `--out` — which must be
outside the repository (the script refuses otherwise). Paste that copy into the instance's launch
script, then delete it. The tunnel's ingress is NOT on the host: it is the remotely managed
configuration `apply` wrote, so changing the origin (`apply --origin pooler`) needs no shell.

**There is no inbound rule, by design.** The host accepts nothing — not even SSH — so it is a
re-creatable appliance: a broken host is destroyed and created again from the rendered cloud-init,
not repaired. The provider firewall is the second lock (remove the HTTP rule; keep SSH restricted to
one IP or remove it). If a shell is wanted on first boot anyway:

```sh
node scripts/edge-db-setup.mjs render-cloud-init --out "$TMP/edge-db-cloud-init.yaml" --ssh-from <your ip>
```

turns the `__SSH_FROM__` marker line into `ufw allow proto tcp from <ip>/32 to any port 22`; open port 22
from the same IP on the provider firewall; when done, inside the host `sudo ufw delete allow proto tcp
from <ip>/32 to any port 22` and close the provider rule again. (Lightsail's browser SSH also goes
through port 22, so it is blocked like everything else while there is no rule.)

The unattended reboot at 04:30 takes the tunnel down for about a minute: the Worker answers
`transient`, falls back to PostgREST and opens its circuit for two minutes — no data is lost.

## `lightsail-launch.sh` — the same host, for AWS Lightsail (measured 2026-10-08)

Lightsail does **not** hand its "launch script" to cloud-init verbatim: it prepends its own
initialisation (SSH CA key registration) and runs the whole file with `/bin/sh` (dash). The first
production host was created with a bash template: it died at `set -euo pipefail` ("Illegal option -o
pipefail"; cloud-init reported `Runparts: 1 failures (part-001)`) before installing anything, and the
tunnel stayed `inactive` until the steps were re-run by SSH. So on Lightsail use `lightsail-launch.sh`
(POSIX sh, `set -eu`, no bash-isms); `cloud-init.yaml` is for providers that take `#cloud-config`
user-data (Hetzner, DigitalOcean). Both carry the single `__TUNNEL_TOKEN__` placeholder; both end by
shredding cloud-init's two copies of the user-data (`/var/lib/cloud/instance/user-data.txt` and
`scripts/part-*`) so the token survives only in the root-only systemd unit. The live host
`himmih-edge-tunnel` (Ireland, static IP 54.195.241.231) was finished with exactly these steps, and from
it TCP 5432 reaches both Supabase's direct IPv6 endpoint and the IPv4 pooler.

## `probe/` — the throwaway Worker

Before any production path is switched, the probe opens the SAME Hyperdrive config with the SAME
Postgres.js options as `worker/db/hyperdrive.ts` and reports what is on the other end. It is not part
of the main Worker: no route, its own `wrangler.probe.jsonc`, deleted once the checklist is green.
`worker/tsconfig.json` and `vitest.config.ts` do not include it, and the security gate's containment
scan exempts `infra/`. See `probe/README.md`.

## Verified against the docs on 2026-10-08, and what was not

Read on 2026-10-08 (Cloudflare API reference, Hyperdrive docs, pkg.cloudflare.com, the installed
wrangler 4.125 bundle, Supabase's Management API OpenAPI spec); the fields the script relies on are
quoted next to each call in `scripts/edge-db-setup.mjs`:

- Tunnel: `POST /accounts/{a}/cfd_tunnel` with `name` (required) and `config_src: "cloudflare"` =
  "manage the tunnel on the Zero Trust dashboard"; `GET …/cfd_tunnel/{id}/token` answers the token as
  a plain string; `PUT …/cfd_tunnel/{id}/configurations` takes `{ config: { ingress: [...] } }`, where
  `service` is "Protocol and address of destination server" — "Supported protocols: http://, https://,
  unix://, tcp://, ssh://, rdp://, unix+tls://, smb://. Alternatively can return a HTTP status code
  http_status:[code] e.g. 'http_status:404'" — and the response carries `config`, `source`, `version`;
  `DELETE …/connections` "Removes a connection (aka Cloudflare Tunnel Connector) … independently of its
  current state"; `DELETE …/cfd_tunnel/{id}`: "The tunnel must have no active connections."
- DNS: `POST /zones/{z}/dns_records` with `type`, `name`, `content` (`<tunnel id>.cfargotunnel.com`,
  the form Cloudflare's own API tunnel guide uses, `proxied: true`), `ttl: 1` = automatic, `comment`.
- Access: service token `POST …/access/service_tokens` with `name` (required) and `duration` ("The
  special value forever for non-expiring tokens"); `client_secret`: "This is the only time you can
  get the Client Secret"; `POST …/service_tokens/{id}/rotate` with `previous_client_secret_expires_at`
  ("If not provided, it defaults to the current timestamp in order to immediately expire the previous
  secret"). Application `POST …/access/apps`: `type: "self_hosted"` and `domain` ("The primary
  hostname and path secured by Access") required; `session_duration` "Must be in the format 300ms or
  2h45m"; `app_launcher_visible`, `allowed_idps`, `auto_redirect_to_identity` optional. Policy
  `POST …/apps/{app}/policies`: `name`, `decision` (`non_identity` among the values) and `include`
  required, the service-token rule is `{ service_token: { token_id } }`, `precedence` = "The order of
  execution for this policy. Must be unique for each policy within an app."
- Hyperdrive over a tunnel: Service Auth policy, a non-expiring service token, and for the config
  "you must enter the access-client-id and the access-client-secret, and omit the port". The installed
  wrangler declares `--port` (alias of `origin-port`) as conflicting with `--access-client-id` /
  `--access-client-secret`; `--host` and `--password` are aliases of `origin-host` / `origin-password`;
  `create` and `update` share one option set (`upsertOptions`); `--sslmode` for Postgres is one of
  `require`, `verify-ca`, `verify-full`; `--ca-certificate-id` "Must be valid UUID of already uploaded CA
  certificate"; `--caching-disabled` "Disables the caching of SQL responses"; `--origin-connection-limit`
  "The (soft) maximum number of connections that Hyperdrive may establish to the origin database";
  `wrangler cert upload certificate-authority --ca-cert <file>.pem --name <name>`.
- TLS: `verify-ca` checks the server's certificates "have been signed by the expected root certificate
  authority"; `verify-full` additionally "requires the database hostname to match a Subject Alternative
  Name (SAN) or Common Name (CN) on the certificate" (hence impossible through the tunnel hostname);
  "You cannot use a CA certificate bundle that contains more than one CA certificate".
- cloudflared: pkg.cloudflare.com's keyring (`https://pkg.cloudflare.com/cloudflare-main.gpg` →
  `/usr/share/keyrings/cloudflare-main.gpg`) and source line
  `deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared noble main`
  (the page lists `noble` for Ubuntu 24.04 and `any` as the distribution-independent form);
  `sudo cloudflared service install <TUNNEL_TOKEN>` from Cloudflare's "create a tunnel (API)" guide.
- Supabase network bans (Management API, marked Beta): `POST /v1/projects/{ref}/network-bans/retrieve`
  → `{ banned_ipv4_addresses: [] }` and `DELETE /v1/projects/{ref}/network-bans` with
  `{ ipv4_addresses: [] }` (operations `v1-list-all-network-bans`, `v1-delete-network-bans`).

Not verified by reading, and said so: the Hyperdrive tunnel guide recommends the application's session
duration "No duration, expires immediately" — the script writes `24h` as the design specifies, and a
Service Auth policy issues no browser session either way (the API value that corresponds to the
dashboard's "expires immediately" was not found in the reference). Cloudflare's cloudflared
"Downloads" page carries no apt command (it only points at pkg.cloudflare.com), so the apt line has a
single source. The exact Lightsail UI labels (launch script field, dual-stack option) are from memory
of the console, not a document; the runbook describes those steps by intent. Whether Supabase's
download of `prod-ca-2021.crt` is PEM or DER was not checked here (the runbook gives the one-line
conversion). Nothing was created, read or changed on Cloudflare or Supabase for this verification.
