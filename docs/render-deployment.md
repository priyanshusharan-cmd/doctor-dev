# Deploy Doctor Dev

The public version has two parts:

| Part | Where | Published by |
| --- | --- | --- |
| Dashboard | GitHub Pages: <https://priyanshusharan-cmd.github.io/doctor-dev/> | `.github/workflows/pages.yml`, on every push to `main` |
| API and scans | Render web service `doctor-dev`: <https://doctor-dev.onrender.com> | Render, on every push to `main` |

GitHub Pages only serves files, so it cannot clone or scan a repository. The dashboard calls
the Render service, which sleeps when idle on the free plan. Opening the page starts waking it.

## Render service

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Branch | `main` |
| Root directory | Leave blank (repository root) |
| Build command | `npm ci --include=dev && npm ci --include=dev --prefix backend && npm ci --include=dev --prefix frontend && npm run build` |
| Start command | `npm start` |
| Health check path | `/api/health` |
| `NODE_ENV` | `production` |
| `NODE_VERSION` | `22` |
| `FRONTEND_URL` | `https://priyanshusharan-cmd.github.io` |

`FRONTEND_URL` is the origin allowed to call the API from a browser: no path and no slash at the
end. `render.yaml` holds the same settings for a new Blueprint; it does not change a service that
was configured by hand. Let Render provide `PORT`.

Finished analyses stay in memory and are gone after a restart, as the
[privacy policy](PRIVACY_POLICY.md) promises. Setting `DOCTOR_DEV_DATA_DIR` to a folder on an
attached disk would keep them: change the policy first.

## GitHub Pages

In the repository, Settings → Pages → Source must be **GitHub Actions**. The workflow builds with:

- `VITE_API_URL`, the API's address including `/api`
- `--base=/doctor-dev/`, the path the site is served under

For a fork, change both, and set `FRONTEND_URL` on your own server to your Pages origin.

## Everything on one server

The Express server also serves `frontend/dist`, so one service is enough if you prefer it. Leave
`VITE_API_URL` unset: the dashboard then calls `/api` on its own origin.

```bash
npm run build
NODE_ENV=production npm start
```

Open <http://localhost:3001>. Startup fails with a clear message if the frontend build is missing.
