# Approach: persistent agent-identity browser profiles

Verdict: **later, and only for agent identities.** Nothing built. Back to the [index](README.md).

Prior art: OpenBot's profiles, sign-in window and takeover tools
([prior-art-openbot.md](prior-art-openbot.md#persistent-profiles-and-moving-sign-ins)).

## Design

- Each agent, or a named group of agents, gets its own persistent profile in the built-in browser, signed in as an
  agent identity (`agent@fullstack.house`), not as the owner. Missing profile fails; never fall back to the shared one.
- A takeover tool blocks until a human finishes a login or CAPTCHA in that tab.
- A "submit secret" tool types a password the model never sees: the value comes over a typed channel or from a
  password-manager vault scoped to agent credentials, and the agent only names the login.
- For sites that refuse data-centre IPs: a local sign-in window on the Mac whose cookies for that one site are
  copied to the remote host, or route the profile's traffic through the Mac (OpenBot's "browser egress").

## Why later

It is the only route for schedules on a host with no Mac attached, and it fits the work box's rule (agent identities
only). It is not the answer to "do this as me": a copy of the owner's cookies on a remote host is exactly what the
work box must not hold. We won't stretch session cookies to 30 days as OpenBot does: that overrides a site's own
session policy.

## First step when needed

Start only when a real schedule needs a signed-in page. The built-in browser already persists one profile
(`persist:paseo-browser`), so the first step is naming a partition per identity in
`packages/desktop/src/features/browser-profile.ts` and the resident webview's `partition` attribute.
