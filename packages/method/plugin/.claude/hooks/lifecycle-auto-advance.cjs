#!/usr/bin/env node
/**
 * PostToolUse: Lifecycle Auto-Advancement
 * Fires on Write/Edit tool uses that create files within .nomark/lifecycles/ artifact directories.
 * When a file write satisfies all exit criteria for the current stage, auto-completes the stage.
 * Respects trust gates (pauses if trust < threshold).
 * Hook ID: lifecycle-auto-advance
 */
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');

const HOOK_ID = 'lifecycle-auto-advance';
const HOOK_EVENTS = ['PostToolUse'];

function readStdin() {
  try {
    return require("fs").readFileSync(0, "utf8");
  } catch {}
  try {
    return require("fs").readFileSync("/dev/stdin", "utf8");
  } catch {}
  return "";
}

function run(input, env = process.env) {
  if ((env.NOMARK_DISABLED_HOOKS || '').includes(HOOK_ID)) return { exitCode: 0 };

  let parsed;
  try {
    parsed = JSON.parse(input);
  } catch {
    return { exitCode: 0 };
  }

  const toolName = parsed.tool_name || '';
  const toolInput = parsed.tool_input || {};

  if (toolName !== 'Write' && toolName !== 'Edit') {
    return { exitCode: 0 };
  }

  const filePath = toolInput.file_path || toolInput.path || '';
  if (!filePath.includes('.nomark/lifecycles/') || !filePath.includes('/artifacts/')) {
    return { exitCode: 0 };
  }

  const lifecyclesDir = path.join(process.cwd(), '.nomark', 'lifecycles');
  const relative = path.relative(lifecyclesDir, filePath);
  const parts = relative.split(path.sep);

  if (parts.length < 5 || parts[1] !== 'instances' || parts[3] !== 'artifacts') {
    return { exitCode: 0 };
  }

  const lifecycleName = parts[0];
  const instanceName = parts[2];
  const statePath = path.join(lifecyclesDir, lifecycleName, 'instances', instanceName, 'state.json');

  if (!fs.existsSync(statePath)) {
    return { exitCode: 0 };
  }

  let stdout;
  try {
    const enginePath = path.join(process.cwd(), 'scripts', 'lifecycle-engine.cjs');
    if (!fs.existsSync(enginePath)) {
      return { exitCode: 0 };
    }

    const result = execSync(
      `node "${enginePath}" advance "${lifecycleName}" "${instanceName}" hook 2>&1`,
      { encoding: 'utf8', timeout: 5000 }
    );

    if (result.includes('Advanced to stage') || result.includes('Lifecycle') && result.includes('complete')) {
      const output = {
        decision: 'approve',
        reason: `Lifecycle auto-advance: ${result.trim()}`
      };
      stdout = JSON.stringify(output);
    }
  } catch (err) {
    // Exit criteria not met or trust gate blocked — silent, expected
  }

  return stdout ? { exitCode: 0, stdout } : { exitCode: 0 };
}

if (require.main === module) {
  const verdict = run(readStdin());
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(verdict.stderr);
  process.exit(verdict.exitCode || 0);
}

module.exports = { run, HOOK_ID, HOOK_EVENTS };
