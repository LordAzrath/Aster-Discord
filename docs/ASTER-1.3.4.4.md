# Aster 1.3.4.4 — Remote Python execution for Android

## Why this backend exists

Native Termux runs on Android, where the OS kernel and SELinux policy can deny the user and mount namespace operations Bubblewrap needs. Installing `bwrap` and `prlimit` therefore does not guarantee that the Linux sandbox can start. Aster continues to fail closed when the local Bubblewrap probe fails.

This release adds an optional Piston-compatible remote execution backend. It is not a local sandbox and is not enabled by default.

## Execution modes

- `auto` (default): use the existing local Linux Bubblewrap + prlimit backend when its live isolation probe succeeds. Android/Termux remains disabled in this mode.
- `bubblewrap`: explicitly select the local backend. It still requires a successful live isolation probe.
- `remote-piston`: use the configured remote Piston-compatible endpoint. This mode requires an HTTPS endpoint, an explicit external-processing consent switch and a separate owner approval for every run.

There is no silent fallback between backends.

## Remote setup

Add these settings to the local `.env` file:

```dotenv
ASTER_PYTHON_SANDBOX_MODE=remote-piston
ASTER_PYTHON_REMOTE_CONSENT=true
ASTER_PYTHON_REMOTE_URL=https://your-trusted-runner.example/api/v2/piston
ASTER_PYTHON_REMOTE_API_KEY=
```

The endpoint must implement the Piston-compatible `GET /runtimes` and `POST /execute` API. HTTPS is mandatory for remote hosts. Plain HTTP is accepted only for loopback endpoints used for local testing. The API key is optional and is sent in the `Authorization` header when supplied.

Aster does not bundle a hosted service or key. The original public Piston API is no longer freely available to the general public; users need a runner they operate themselves or a provider they have independently chosen and trusted.

Restart Aster after changing these settings because sandbox availability is cached for the lifetime of the process.

## Data and safety boundaries

- On approval, Aster uploads the complete approved Code workspace snapshot (not the rest of the Termux home directory) to the configured endpoint.
- The approval preview names the remote host and explicitly warns that the snapshot will be uploaded. Review the exact files before approving.
- API keys remain in the local Termux environment and are not included in the uploaded file list.
- The remote request carries a bounded runtime, memory limit, workspace size, per-file size, response size and output limits. The remote service may enforce stricter limits.
- The remote provider controls the actual container, filesystem and network policy. Aster cannot independently verify those controls, the operator's access, or data retention. The run result is labelled `remote-piston` with `provider-managed; not independently verified by Aster` network-isolation metadata. Do not use an endpoint whose operator or isolation policy you do not trust.
- The local Linux Bubblewrap backend continues to report network isolation only after its own live probe succeeds.
- The exact source and workspace hashes remain bound to the run approval. Generated UTF-8 files are returned as separate pending owner-approved Code file proposals; they are never written directly into the real workspace.
- Remote scripts should write generated files into a relative `output/` directory or use the `ASTER_OUTPUT_DIR` environment variable. Aster attempts to provide `/output` as a compatibility symlink where the runner permits it.
- Every run and every imported artifact still requires owner approval.

## Validation

- Added unit coverage for explicit consent, HTTPS validation, runtime discovery, workspace upload, response parsing, artifact validation and the separate artifact approval.
- Run `npm run check` and `npm test`.
- Android Companion version: 1.3.4.4, version code 76.
- Windows Companion version: 1.3.4.4.
