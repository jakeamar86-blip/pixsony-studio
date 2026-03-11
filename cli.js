#!/usr/bin/env node
/**
 * Meshy CLI - Command-line interface for Meshy Orchestrator
 * 
 * Usage:
 *   node cli.js start --type text_to_3d --prompt "A cute robot"
 *   node cli.js status --task-id <TASK_ID>
 *   node cli.js download --task-id <TASK_ID> --output ./model.glb
 *   node cli.js batch --file prompts.json
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

// Configuration
const BASE_URL = process.env.MESHY_WORKER_URL || 'http://localhost:8787';

// ANSI colors
const colors = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    dim: '\x1b[2m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    cyan: '\x1b[36m',
};

function log(message, color = 'reset') {
    console.log(`${colors[color]}${message}${colors.reset}`);
}

function logError(message) {
    console.error(`${colors.red}✗ ${message}${colors.reset}`);
}

function logSuccess(message) {
    console.log(`${colors.green}✓ ${message}${colors.reset}`);
}

function logInfo(message) {
    console.log(`${colors.cyan}ℹ ${message}${colors.reset}`);
}

/**
 * Make HTTP request
 */
function request(method, urlPath, body = null) {
    return new Promise((resolve, reject) => {
        const url = new URL(urlPath, BASE_URL);
        const isHttps = url.protocol === 'https:';
        const lib = isHttps ? https : http;

        const options = {
            hostname: url.hostname,
            port: url.port || (isHttps ? 443 : 80),
            path: url.pathname + url.search,
            method: method,
            headers: {
                'Content-Type': 'application/json',
            },
        };

        const req = lib.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => (data += chunk));
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, data: JSON.parse(data) });
                } catch {
                    resolve({ status: res.statusCode, data });
                }
            });
        });

        req.on('error', reject);
        if (body) req.write(JSON.stringify(body));
        req.end();
    });
}

/**
 * Start a new job
 */
async function startJob(options) {
    const { type, prompt, modelUrl, imageUrl, artStyle } = options;

    log(`\n📦 Starting ${type} job...`, 'cyan');

    const body = { type };
    if (prompt) body.prompt = prompt;
    if (modelUrl) body.model_url = modelUrl;
    if (imageUrl) body.image_url = imageUrl;
    if (artStyle) body.art_style = artStyle;

    try {
        const { status, data } = await request('POST', '/start', body);

        if (status === 201) {
            logSuccess(`Job started successfully!`);
            log(`   Task ID: ${colors.bright}${data.task_id}${colors.reset}`);
            log(`   Status:  ${data.status}`);
            log(`\n   Check status with: node cli.js status --task-id ${data.task_id}`);
            return data;
        } else {
            logError(`Failed to start job: ${data.error || JSON.stringify(data)}`);
            return null;
        }
    } catch (error) {
        logError(`Request failed: ${error.message}`);
        return null;
    }
}

/**
 * Check job status
 */
async function checkStatus(taskId, poll = false, interval = 5000) {
    log(`\n🔍 Checking status for task: ${taskId}`, 'cyan');

    const check = async () => {
        try {
            const { status, data } = await request('GET', `/status?task_id=${taskId}`);

            if (status === 200) {
                const statusColor = {
                    queued: 'yellow',
                    processing: 'blue',
                    completed: 'green',
                    failed: 'red',
                }[data.status] || 'reset';

                log(`   Status: ${colors[statusColor]}${data.status}${colors.reset}`);

                if (data.progress !== undefined) {
                    const bar = '█'.repeat(Math.floor(data.progress / 5)) + '░'.repeat(20 - Math.floor(data.progress / 5));
                    log(`   Progress: [${bar}] ${data.progress}%`);
                }

                if (data.error_message) {
                    logError(`Error: ${data.error_message}`);
                }

                return data;
            } else {
                logError(`Failed to get status: ${data.error || 'Unknown error'}`);
                return null;
            }
        } catch (error) {
            logError(`Request failed: ${error.message}`);
            return null;
        }
    };

    if (poll) {
        log(`   Polling every ${interval / 1000}s... (Ctrl+C to stop)\n`);

        while (true) {
            const data = await check();
            if (!data || data.status === 'completed' || data.status === 'failed') {
                return data;
            }
            await new Promise((r) => setTimeout(r, interval));
            process.stdout.write('\x1b[4A'); // Move cursor up 4 lines
        }
    } else {
        return await check();
    }
}

/**
 * Download completed model
 */
async function downloadModel(taskId, outputPath) {
    log(`\n📥 Downloading model for task: ${taskId}`, 'cyan');

    // First check status
    const { data } = await request('GET', `/status?task_id=${taskId}`);

    if (data.status !== 'completed') {
        logError(`Task is not completed (status: ${data.status})`);
        return false;
    }

    const downloadUrl = `${BASE_URL}/download?task_id=${taskId}`;
    const finalPath = outputPath || `${taskId}.glb`;

    try {
        const url = new URL(downloadUrl);
        const lib = url.protocol === 'https:' ? https : http;

        return new Promise((resolve, reject) => {
            const file = fs.createWriteStream(finalPath);

            lib.get(downloadUrl, (response) => {
                if (response.statusCode === 302 || response.statusCode === 301) {
                    // Follow redirect
                    lib.get(response.headers.location, (redirectResponse) => {
                        redirectResponse.pipe(file);
                        file.on('finish', () => {
                            file.close();
                            logSuccess(`Downloaded to: ${finalPath}`);
                            resolve(true);
                        });
                    });
                } else if (response.statusCode === 200) {
                    response.pipe(file);
                    file.on('finish', () => {
                        file.close();
                        logSuccess(`Downloaded to: ${finalPath}`);
                        resolve(true);
                    });
                } else {
                    logError(`Download failed with status: ${response.statusCode}`);
                    resolve(false);
                }
            }).on('error', (err) => {
                fs.unlink(finalPath, () => { });
                reject(err);
            });
        });
    } catch (error) {
        logError(`Download failed: ${error.message}`);
        return false;
    }
}

/**
 * Batch process multiple prompts
 */
async function batchProcess(filePath, concurrency = 3) {
    log(`\n📋 Batch processing from: ${filePath}`, 'cyan');

    let prompts;
    try {
        const content = fs.readFileSync(filePath, 'utf-8');
        prompts = JSON.parse(content);
    } catch (error) {
        logError(`Failed to read prompts file: ${error.message}`);
        return;
    }

    if (!Array.isArray(prompts)) {
        logError('Prompts file must contain a JSON array');
        return;
    }

    log(`   Found ${prompts.length} prompts to process`);
    log(`   Concurrency: ${concurrency}\n`);

    const results = [];
    const queue = [...prompts];

    const worker = async () => {
        while (queue.length > 0) {
            const prompt = queue.shift();
            const options = typeof prompt === 'string'
                ? { type: 'text_to_3d', prompt }
                : prompt;

            const result = await startJob(options);
            if (result) {
                results.push(result);
            }
        }
    };

    // Run workers in parallel
    const workers = [];
    for (let i = 0; i < Math.min(concurrency, prompts.length); i++) {
        workers.push(worker());
    }
    await Promise.all(workers);

    log(`\n========================================`, 'cyan');
    logSuccess(`Batch complete! Started ${results.length}/${prompts.length} jobs`);
    log(`========================================\n`, 'cyan');

    // Output task IDs
    log('Task IDs:');
    results.forEach((r) => log(`  - ${r.task_id}`));

    return results;
}

/**
 * Health check
 */
async function healthCheck() {
    log(`\n🏥 Health check: ${BASE_URL}`, 'cyan');

    try {
        const { status, data } = await request('GET', '/health');

        if (status === 200) {
            logSuccess(`Server is healthy`);
            log(`   Timestamp: ${data.timestamp}`);
            return true;
        } else {
            logError(`Server returned status ${status}`);
            return false;
        }
    } catch (error) {
        logError(`Server is not reachable: ${error.message}`);
        return false;
    }
}

/**
 * Parse command line arguments
 */
function parseArgs() {
    const args = process.argv.slice(2);
    const command = args[0];
    const options = {};

    for (let i = 1; i < args.length; i++) {
        const arg = args[i];
        if (arg.startsWith('--')) {
            const key = arg.slice(2).replace(/-/g, '_');
            const value = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
            options[key] = value;
        }
    }

    return { command, options };
}

/**
 * Show help
 */
function showHelp() {
    console.log(`
${colors.cyan}Meshy CLI${colors.reset} - Command-line interface for Meshy Orchestrator

${colors.bright}Usage:${colors.reset}
  node cli.js <command> [options]

${colors.bright}Commands:${colors.reset}
  ${colors.green}start${colors.reset}      Start a new Meshy job
  ${colors.green}status${colors.reset}     Check job status
  ${colors.green}download${colors.reset}   Download completed model
  ${colors.green}batch${colors.reset}      Process multiple prompts from file
  ${colors.green}health${colors.reset}     Check worker health

${colors.bright}Start Options:${colors.reset}
  --type         Job type: text_to_3d, image_to_3d, rigging (default: text_to_3d)
  --prompt       Text prompt for text_to_3d
  --model-url    Model URL for rigging
  --image-url    Image URL for image_to_3d
  --art-style    Art style (e.g., cartoon, realistic)

${colors.bright}Status Options:${colors.reset}
  --task-id      Task ID to check (required)
  --poll         Poll until complete
  --interval     Poll interval in ms (default: 5000)

${colors.bright}Download Options:${colors.reset}
  --task-id      Task ID to download (required)
  --output       Output file path (default: <task_id>.glb)

${colors.bright}Batch Options:${colors.reset}
  --file         Path to JSON file with prompts (required)
  --concurrency  Number of parallel jobs (default: 3)

${colors.bright}Environment:${colors.reset}
  MESHY_WORKER_URL   Base URL of the worker (default: http://localhost:8787)

${colors.bright}Examples:${colors.reset}
  node cli.js start --type text_to_3d --prompt "A cute cartoon robot"
  node cli.js status --task-id abc123 --poll
  node cli.js download --task-id abc123 --output robot.glb
  node cli.js batch --file prompts.json --concurrency 5
  node cli.js health
`);
}

// Main
async function main() {
    const { command, options } = parseArgs();

    switch (command) {
        case 'start':
            await startJob({
                type: options.type || 'text_to_3d',
                prompt: options.prompt,
                modelUrl: options.model_url,
                imageUrl: options.image_url,
                artStyle: options.art_style,
            });
            break;

        case 'status':
            if (!options.task_id) {
                logError('--task-id is required');
                process.exit(1);
            }
            await checkStatus(
                options.task_id,
                options.poll === true,
                parseInt(options.interval) || 5000
            );
            break;

        case 'download':
            if (!options.task_id) {
                logError('--task-id is required');
                process.exit(1);
            }
            await downloadModel(options.task_id, options.output);
            break;

        case 'batch':
            if (!options.file) {
                logError('--file is required');
                process.exit(1);
            }
            await batchProcess(options.file, parseInt(options.concurrency) || 3);
            break;

        case 'health':
            await healthCheck();
            break;

        case 'help':
        case '--help':
        case '-h':
        default:
            showHelp();
            break;
    }
}

main().catch((error) => {
    logError(error.message);
    process.exit(1);
});
