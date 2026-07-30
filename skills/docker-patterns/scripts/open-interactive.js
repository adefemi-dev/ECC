#!/usr/bin/env node

'use strict';

const { spawn, spawnSync } = require('child_process');

const hostCwd = process.cwd();

function usage() {
  process.stdout.write(`
Open a running Docker container in a visible terminal window with a real PTY.

Usage:
  node skills/docker-patterns/scripts/open-interactive.js --container <name> [options]

Options:
  --container <name>  Running container to attach to.
  --workdir <path>    Initial container directory (default: /workspace).
  --terminal <name>   Host terminal application (default: ECC_TERMINAL or wezterm).
  --dry-run           Print the launch plan without opening a window.
  --json              Emit the launch plan as JSON.
  -- <command> [...]  Run a command in the PTY instead of the default bash shell.
  --help, -h          Show this help.
`);
}

function parseArgs(argv) {
  const options = {
    command: ['bash'],
    container: undefined,
    dryRun: false,
    json: false,
    terminal: process.env.ECC_TERMINAL || 'wezterm',
    workdir: '/workspace',
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--') {
      const command = argv.slice(index + 1);
      if (command.length === 0) {
        throw new Error('-- requires a command.');
      }
      options.command = command;
      break;
    } else if (['--container', '--terminal', '--workdir'].includes(argument)) {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`Missing value for ${argument}`);
      }
      options[argument.slice(2)] = value;
      index += 1;
    } else if (argument === '--dry-run') {
      options.dryRun = true;
    } else if (argument === '--json') {
      options.json = true;
    } else if (argument === '--help' || argument === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }

  if (options.help) return options;
  if (!options.container) {
    throw new Error('--container is required.');
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(options.container)) {
    throw new Error('Invalid --container name.');
  }
  if (!options.workdir.startsWith('/')) {
    throw new Error('--workdir must be an absolute container path.');
  }
  if (options.terminal !== 'wezterm') {
    throw new Error(
      `Unsupported terminal "${options.terminal}". This launcher currently supports wezterm.`
    );
  }

  return options;
}

function buildLaunchPlan(options) {
  const containerArgs = [
    'docker',
    'exec',
    '-it',
    '-w',
    options.workdir,
    options.container,
    ...options.command,
  ];
  return {
    command: 'wezterm',
    args: [
      'cli',
      'spawn',
      '--new-window',
      '--cwd',
      hostCwd,
      '--',
      ...containerArgs,
    ],
    fallbackArgs: [
      'start',
      '--cwd',
      hostCwd,
      '--',
      ...containerArgs,
    ],
    container: options.container,
    terminal: options.terminal,
    workdir: options.workdir,
  };
}

function printPlan(plan, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return;
  }
  process.stdout.write(
    `Open ${plan.container} in ${plan.terminal} at ${plan.workdir}\n`
  );
}

function assertContainerIsRunning(container) {
  const result = spawnSync(
    'docker',
    ['inspect', '--format', '{{.State.Running}}', container],
    { encoding: 'utf8', shell: false }
  );
  if (result.error) {
    throw new Error(`Unable to inspect Docker: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`Docker container "${container}" was not found.`);
  }
  if (result.stdout.trim() !== 'true') {
    throw new Error(`Docker container "${container}" is not running.`);
  }
}

function launch(plan) {
  const probe = spawnSync(plan.command, ['--version'], {
    encoding: 'utf8',
    shell: false,
  });
  if (probe.error) {
    throw new Error(`Unable to find WezTerm: ${probe.error.message}`);
  }
  if (probe.status !== 0) {
    throw new Error(`Unable to run WezTerm (status ${probe.status}).`);
  }

  const muxResult = spawnSync(plan.command, plan.args, {
    encoding: 'utf8',
    shell: false,
  });
  if (!muxResult.error && muxResult.status === 0) {
    return;
  }

  const child = spawn(plan.command, plan.fallbackArgs, {
    cwd: hostCwd,
    detached: true,
    shell: false,
    stdio: 'ignore',
  });
  child.unref();
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      usage();
      return;
    }

    const plan = buildLaunchPlan(options);
    printPlan(plan, options.json);
    if (options.dryRun) return;

    assertContainerIsRunning(options.container);
    launch(plan);
  } catch (error) {
    process.stderr.write(`Error: ${error.message}\n`);
    process.exitCode = 1;
  }
}

main();
