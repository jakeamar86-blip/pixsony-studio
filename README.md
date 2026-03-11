# Meshy Orchestrator

A Cloudflare Worker-based orchestrator for Meshy AI 3D model generation with automatic UE5 import.

## Features

- 🚀 **Cloudflare Worker** - Serverless, edge-deployed API
- 🎨 **Meshy AI Integration** - Text-to-3D, Image-to-3D, and Rigging
- 📦 **R2 Storage** - Persistent model storage with streaming downloads
- 🎮 **UE5 Import** - Headless automation for Unreal Engine 5
- 🔐 **Webhook Security** - HMAC signature verification
- 📊 **Dashboard** - Real-time monitoring UI
- 💻 **CLI Tool** - Command-line batch processing
- ⚡ **Queue Manager** - Retry logic with exponential backoff

## Quick Start

### Prerequisites

- Node.js 20+
- Cloudflare account with KV and R2 enabled
- Meshy API key from [meshy.ai](https://www.meshy.ai/)

### One-Line Setup (PowerShell)

```powershell
.\setup.ps1
```

Or manually:

```bash
npm install
npm run build
npm run dev
```

### Validate Environment

```powershell
.\validate-env.ps1
```

### Run Tests

```bash
npm test           # Run all tests once
npm run test:watch # Run tests in watch mode
```

## Configuration

1. **Create Cloudflare resources:**

   ```bash
   wrangler kv:namespace create "MESHY_TASKS"
   wrangler r2 bucket create rigged-models
   ```

2. **Update `wrangler.toml`** with your KV namespace ID

3. **Configure secrets in `.dev.vars`:**

   ```ini
   MESHY_API_KEY=your_api_key_here
   WEBHOOK_SECRET=your_secret_here
   ```

4. **For production:**

   ```bash
   wrangler secret put MESHY_API_KEY
   wrangler secret put WEBHOOK_SECRET
   ```

## API Endpoints

| Method | Endpoint | Description |
| ------ | -------- | ----------- |
| POST | `/start` | Start a new 3D generation job |
| GET | `/status?task_id=<ID>` | Check job status |
| GET | `/download?task_id=<ID>` | Download completed model |
| POST | `/webhook/meshy` | Webhook for Meshy callbacks |
| GET | `/health` | Health check |
| GET | `/metrics` | Get system metrics |

### Start Job Examples

**Text-to-3D:**

```bash
curl -X POST http://localhost:8787/start \
  -H "Content-Type: application/json" \
  -d '{"type":"text_to_3d","prompt":"A cute robot","art_style":"cartoon"}'
```

**Image-to-3D:**

```bash
curl -X POST http://localhost:8787/start \
  -H "Content-Type: application/json" \
  -d '{"type":"image_to_3d","image_url":"https://example.com/image.png"}'
```

## CLI Tool

Full-featured command-line interface:

```bash
# Start a job
node cli.js start --type text_to_3d --prompt "A cute robot"

# Check status with polling
node cli.js status --task-id <ID> --poll

# Download completed model
node cli.js download --task-id <ID> --output model.glb

# Batch process multiple prompts
node cli.js batch --file examples/batch-prompts.json --concurrency 5

# Health check
node cli.js health
```

## Dashboard

Open `dashboard.html` in a browser for a real-time monitoring UI with:

- Job statistics (queued, processing, completed, failed)
- New job submission form
- Live job progress tracking
- Download links for completed models

## UE5 Integration

1. Configure UE5 path in `.vscode/tasks.json`
2. Set environment variables:

   ```powershell
   $env:TASK_ID = "your-task-id"
   ```

3. Run VS Code task: **UE5: Import (headless)**

## Project Structure

```text
├── src/
│   ├── crypto.ts      # HMAC signature verification
│   ├── meshy.ts       # Meshy API client
│   ├── worker.ts      # Main Cloudflare Worker
│   ├── queue.ts       # Job queue with retry logic
│   └── metrics.ts     # Monitoring & metrics
├── automation/
│   └── import_ready_assets.py  # UE5 import script
├── examples/
│   └── batch-prompts.json      # Sample batch file
├── .vscode/
│   ├── tasks.json     # VS Code build tasks
│   └── launch.json    # Debug configurations
├── cli.js             # Command-line tool
├── dashboard.html     # Monitoring dashboard
├── setup.ps1          # Automated setup script
├── validate-env.ps1   # Environment validator
├── test.http          # REST client tests
├── wrangler.toml      # Cloudflare Worker config
├── tsconfig.json      # TypeScript config
└── package.json       # Node.js dependencies
```

## VS Code Tasks

- **Build** - Compile TypeScript (Ctrl+Shift+B)
- **Dev: Worker (local)** - Start local dev server
- **Deploy: Worker** - Build and deploy to Cloudflare
- **UE5: Import (headless)** - Import model into UE5
- **Install Dependencies** - Run npm install

## Deployment

```bash
npm run deploy
```

Configure Meshy to send webhooks to:

```text
https://your-worker.your-subdomain.workers.dev/webhook/meshy
```

## License

MIT
