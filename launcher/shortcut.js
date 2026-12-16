// Creates or removes the WildStrata desktop and Start menu shortcuts for the
// launcher.   node launcher/shortcut.js [--remove]
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

/** Values for the shortcut, passed to PowerShell through the environment. */
export function shortcutSettings(nodePath = process.execPath) {
  return {
    WILDSTRATA_TARGET: nodePath,
    WILDSTRATA_ARGS: `"${join(root, 'launcher', 'launch.js')}"`,
    WILDSTRATA_DIR: root,
    WILDSTRATA_ICON: join(root, 'assets', 'branding', 'icon.ico'),
  };
}

const create = `
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $link = $shell.CreateShortcut((Join-Path $folder 'WildStrata.lnk'))
  $link.TargetPath = $env:WILDSTRATA_TARGET
  $link.Arguments = $env:WILDSTRATA_ARGS
  $link.WorkingDirectory = $env:WILDSTRATA_DIR
  $link.IconLocation = $env:WILDSTRATA_ICON
  $link.Description = 'Play WildStrata'
  $link.WindowStyle = 7
  $link.Save()
  Write-Output $link.FullName
}`;

const remove = `
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $path = Join-Path $folder 'WildStrata.lnk'
  if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path; Write-Output $path }
}`;

function main() {
  if (process.platform !== 'win32') throw new Error('Shortcuts are only supported on Windows.');
  const removing = process.argv.includes('--remove');
  const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', removing ? remove : create], {
    encoding: 'utf8',
    env: { ...process.env, ...shortcutSettings() },
  }).trim();
  console.log(output ? `${removing ? 'Removed' : 'Created'}:\n${output}` : 'No WildStrata shortcuts were found.');
  if (!removing && !existsSync(join(root, 'dist', 'index.html'))) {
    console.log('Run `pnpm build` before starting WildStrata from the shortcut.');
  }
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
