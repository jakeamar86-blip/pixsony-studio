# Meshy AI Orchestrator — VS Code Setup Guide

Got it — I’ll assume you meant **VS Code**. Here’s a clean, copy-paste setup to build the whole PRD flow **inside Visual Studio Code**: Worker (TS) + Wrangler + secrets + quick UE5 importer + VS Code tasks to run everything.

---

## 0) Prereqs (one-time)

* **VS Code** + **Node.js 20+**
* **Wrangler**: `npm i -g wrangler`
* A **Cloudflare** account (KV + R2 created)
* Your **Meshy API key**
* A Windows/macOS/Linux machine with **Unreal Engine 5.x** installed

---

## 1) Create the project skeleton in VS Code

In an empty folder:

```sh
npm init -y
npm i -D typescript @cloudflare/workers-types esbuild
mkdir -p src automation .vscode
```

Create these files (copy-paste as is):

## `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "outDir": "dist",
    "types": ["@cloudflare/workers-types"]
  },
  "include": ["src/**/*.ts"]
}
```

### `wrangler.toml`

```toml
name = "meshy-orchestrator"
main = "dist/worker.js"
compatibility_date = "2025-10-01"

[[kv_namespaces]]
binding = "KV"
id = "<YOUR_KV_ID>"

[[r2_buckets]]
binding = "R2"
bucket_name = "rigged-models"

[vars]
PUBLIC_BASE_URL = "http://localhost:8787"
# optional: override if your Meshy start endpoint differs
MESHY_START_URL = "https://api.meshy.ai/rigging/start"

# Dev only – run with `wrangler dev --local`
[dev]
port = 8787
```

### `.vscode/tasks.json`

```json
{
  "version": "2.0.0",
  "tasks": [
    { "label": "Build", "type": "shell", "command": "tsc -p tsconfig.json" },
    { "label": "Dev: Worker (local)", "type": "shell", "command": "wrangler dev --local", "isBackground": true, "problemMatcher": [] },
    { "label": "Deploy: Worker", "type": "shell", "command": "wrangler deploy" },
    {
      "label": "UE5: Import (headless)",
      "type": "shell",
      "command": "\"C:\\Program Files\\Epic Games\\UE_5.4\\Engine\\Binaries\\Win64\\UnrealEditor-Cmd.exe\" \"D:/YourProj/YourProj.uproject\" -run=pythonscript -script=\"${workspaceFolder}/automation/import_ready_assets.py\" -unattended -nosplash -nop4",
      "windows": { "command": "\"C:\\\\Program Files\\\\Epic Games\\\\UE_5.4\\\\Engine\\\\Binaries\\\\Win64\\\\UnrealEditor-Cmd.exe\" \"D:/YourProj/YourProj.uproject\" -run=pythonscript -script=\"${workspaceFolder}/automation/import_ready_assets.py\" -unattended -nosplash -nop4" }
    }
  ]
}
```

### `.vscode/launch.json` (optional, for an integrated terminal)

```json
{
  "version": "0.2.0",
  "configurations": [
    { "name": "Wrangler Dev", "request": "launch", "type": "node-terminal", "command": "wrangler dev --local" }
  ]
}
```

### `.dev.vars`  (don’t commit)

```ini
MESHY_API_KEY=YOUR_MESHY_KEY
WEBHOOK_SECRET=supersecret
```

> In prod: `wrangler secret put MESHY_API_KEY` and `wrangler secret put WEBHOOK_SECRET`.

---

## 2) Worker code (TypeScript)

Create the following files:

## `src/crypto.ts` — HMAC verifier for webhook

```ts
export async function verifyHmac(req: Request, secret: string, headerName = "X-Meshy-Sig"): Promise<boolean> {
  const sig = req.headers.get(headerName);
  if (!sig) return false;
  const raw = await req.clone().arrayBuffer();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, raw);
  const calc = [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, "0")).join("");
  // simple timing-safe-ish compare
  return sig.length === calc.length && crypto.timingSafeEqual(
    new TextEncoder().encode(sig),
    new TextEncoder().encode(calc)
  );
}
```

### `src/meshy.ts` — tiny client (URL is env-configurable)

```ts
export interface StartBody {
  type: "rigging" | "text_to_3d" | "image_to_3d";
  prompt?: string;
  model_url?: string;
  webhook_token?: string;
}

export async function startMeshyJob(env: Env, body: StartBody) {
  const url = env.MESHY_START_URL || "https://api.meshy.ai/rigging/start";
  const r = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.MESHY_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error(`Meshy start failed: ${r.status}`);
  return r.json<{ task_id: string }>();
}
```

### `src/worker.ts` — routes: /start, /webhook/meshy, /status

```ts
import { verifyHmac } from "./crypto";
import { startMeshyJob } from "./meshy";

export interface Env {
  KV: KVNamespace;
  R2: R2Bucket;
  MESHY_API_KEY: string;
  WEBHOOK_SECRET: string;
  PUBLIC_BASE_URL: string;
  MESHY_START_URL?: string;
}

function key(taskId: string) { return `meshy:task:${taskId}`; }

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (req.method === "POST" && url.pathname === "/start") {
        const body = await req.json();
        if (!body || (!body.model_url && !body.prompt)) {
          return json({ error: "prompt or model_url required" }, 400);
        }
        const { task_id } = await startMeshyJob(env, {
          type: body.type || "rigging",
          prompt: body.prompt,
          model_url: body.model_url,
          webhook_token: body.webhook_token
        });
        await env.KV.put(key(task_id), JSON.stringify({
          task_id, status: "queued", created_at: new Date().toISOString()
        }));
        return json({ task_id, status: "queued" }, 201);
      }

      if (req.method === "POST" && url.pathname === "/webhook/meshy") {
        const ok = await verifyHmac(req, env.WEBHOOK_SECRET);
        if (!ok) return json({ error: "invalid signature" }, 401);

        const payload = await req.json<any>();
        const taskId = payload.task_id || "unknown";
        const prev = await getState(env, taskId);

        // Optionally: copy to R2 (Phase 2). For MVP keep Meshy URL.
        const next = {
          ...prev,
          ...payload,
          status: payload.status,
          updated_at: new Date().toISOString()
        };
        await env.KV.put(key(taskId), JSON.stringify(next));
        return json({ ok: true });
      }

      if (req.method === "GET" && url.pathname === "/status") {
        const taskId = url.searchParams.get("task_id");
        if (!taskId) return json({ error: "task_id required" }, 400);
        const state = await getState(env, taskId);
        return json(state || {});
      }

      return new Response("Not found", { status: 404 });
    } catch (e: any) {
      return json({ error: e.message || "server error" }, 500);
    }
  }
} satisfies ExportedHandler<Env>;

async function getState(env: Env, taskId: string) {
  const raw = await env.KV.get(key(taskId));
  return raw ? JSON.parse(raw) : null;
}

function json(data: any, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" }});
}
```

Build & run locally in VS Code:

* Run task **“Build”**, then **“Dev: Worker (local)”** (or use the “Wrangler Dev” launch config).

Test (VS Code terminal):

```bash
# Start a job
curl -s -X POST http://localhost:8787/start \
  -H "content-type: application/json" \
  -d '{"type":"rigging","model_url":"https://example.com/model.glb","webhook_token":"abc"}'

# Poll status
curl -s "http://localhost:8787/status?task_id=<TASK_ID>"
```

> When Meshy finishes, configure Meshy to POST the webhook to:
> `http://localhost:8787/webhook/meshy` (dev) or your Workers URL (prod).

---

## 3) UE5 importer (Python) in VS Code

Create `automation/import_ready_assets.py`:

```python
import unreal, json, urllib.request, tempfile, os, sys

# Pass the task_id via env or edit inline:
TASK_ID = os.environ.get("TASK_ID", "")
WORKER_STATUS = os.environ.get("WORKER_STATUS", "http://localhost:8787/status")

if not TASK_ID:
    unreal.log_error("TASK_ID env var missing")
    sys.exit(1)

url = f"{WORKER_STATUS}?task_id={TASK_ID}"
unreal.log(f"Checking status: {url}")
info = json.loads(urllib.request.urlopen(url).read().decode())

if info.get("status") != "completed":
    unreal.log_warning(f"Task {TASK_ID} not ready (status={info.get('status')})")
    sys.exit(0)

dl = info.get("download_url") or info.get("signed_download_url")
if not dl:
    unreal.log_error("No download URL found in status.")
    sys.exit(1)

tmp = os.path.join(tempfile.gettempdir(), f"{TASK_ID}.fbx")
urllib.request.urlretrieve(dl, tmp)

imp = unreal.AssetImportTask()
imp.filename = tmp
imp.destination_path = "/Game/Characters/Imported"
imp.replace_existing = True
imp.automated = True
imp.save = True

unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([imp])
unreal.log(f"Imported {tmp} to /Game/Characters/Imported")
```

Run it from VS Code:

* Set env vars in terminal or wrap a small `.bat`/`.sh`
* Then run task **“UE5: Import (headless)”**

Example (Windows PowerShell before running the task):

```powershell
$env:TASK_ID = "<TASK_ID_FROM_/start_OR_/status>"
$env:WORKER_STATUS = "http://localhost:8787/status"
```

---

## 4) Optional Phase-2: copy to R2 and return signed URL

If/when you want to store binaries in R2:

* In the webhook handler, `fetch(payload.download_url)` and stream to `env.R2.put("rigged-models/<task_id>/model.fbx", stream)`.
* Return a short-lived **signed URL** from `/status` (you can implement AWS SigV4 signing or simply add a `/download?task_id=` endpoint that streams from R2).

**Minimal stream copy example** (drop into the webhook path, after signature check):

```ts
if (payload.status === "completed" && payload.download_url) {
  const r = await fetch(payload.download_url);
  if (!r.ok || !r.body) throw new Error("download from Meshy failed");
  const r2Key = `rigged-models/${payload.task_id}/model.fbx`;
  await env.R2.put(r2Key, r.body); // stream -> R2
  payload.r2_key = r2Key;
  // Optionally: add your own short-lived tokenized /download route
}
```

Then, add a simple private `/download` that checks a one-time token in KV and streams:

```ts
if (req.method === "GET" && url.pathname === "/download") {
  const taskId = url.searchParams.get("task_id")!;
  const state = await getState(env, taskId);
  if (!state?.r2_key) return json({ error: "not found" }, 404);
  const obj = await env.R2.get(state.r2_key);
  if (!obj || !obj.body) return json({ error: "missing object" }, 404);
  return new Response(obj.body, { headers: { "content-type": "application/octet-stream" }});
}
```

> That avoids writing SigV4 yourself and is fine at prototype scale.

---

## 5) Prod deploy from VS Code

1. Set real bindings in `wrangler.toml` (KV/R2 IDs).
2. Add secrets:

```sh
wrangler secret put MESHY_API_KEY
wrangler secret put WEBHOOK_SECRET
```

1. Deploy:

```sh
npm run build
wrangler deploy
```

1. Point Meshy webhook to:
   `https://<your-worker>.<account>.workers.dev/webhook/meshy`

---

## That’s it

You can now:

1. **Start** jobs from VS Code terminal with `curl /start`
2. **Watch** statuses via `/status`
3. **Import** in UE5 headless via the VS Code task

If you want, I can drop a **ready-to-run repo** (all files above + a REST client `.http` test file and a tiny CLI script) onto the canvas so you can clone it directly.
