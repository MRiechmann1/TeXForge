# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in TeXForge, please report it privately to the maintainers rather than opening a public issue. Include:

- A clear description of the issue and affected files or endpoints
- Reproduction steps or a minimal proof of concept
- Potential impact (e.g., workspace escape, command execution, secret exposure)

## Deployment Security Notes

- TeXForge is designed primarily as a **local-first, single-user workbench**. By default, `docker-compose.yml` binds only to `127.0.0.1:3000`.
- Do **not** expose TeXForge directly to the public internet without placing an authenticated reverse proxy (e.g., Caddy/Nginx + OAuth2 Proxy / Tailscale / VPN) in front of it.
- Keep `texforge.json` free of secrets — TeXForge stores Zotero API keys outside project repositories in `<WORKSPACE_DIR>/.texforge/secrets.json`.
- Custom `latexmkArgs` in `texforge.json` are restricted to a safe allowlist; `-shell-escape` and Perl/command-override flags are intentionally blocked.
