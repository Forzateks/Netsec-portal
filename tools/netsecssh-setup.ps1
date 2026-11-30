# NetSec Portal - one-time SSH link setup (v217)
#
# Makes the "Open SSH" button on the Lab Map work on this PC, by registering
# netsecssh:// links for the current Windows user. No admin rights needed.
#
#   Install:  powershell -ExecutionPolicy Bypass -File netsecssh-setup.ps1
#   Remove:   powershell -ExecutionPolicy Bypass -File netsecssh-setup.ps1 -Uninstall
#
# What it changes (this user only):
#   %LOCALAPPDATA%\NetSecSSH\netsecssh.ps1   - the launcher below
#   HKCU\Software\Classes\netsecssh          - the link type
# It stores no passwords. SSH asks for the password itself.

[CmdletBinding()]
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$dir      = Join-Path $env:LOCALAPPDATA 'NetSecSSH'
$launcher = Join-Path $dir 'netsecssh.ps1'
$key      = 'HKCU:\Software\Classes\netsecssh'

$launcherText = @'
# NetSec Portal SSH launcher. Installed by netsecssh-setup.ps1 - do not edit.
# Any web page can try to open a netsecssh:// link, so nothing in the link is
# trusted: only a plain username, a private IPv4 address and the four SSH
# options listed here are accepted. Anything else is refused.
[CmdletBinding()]
param([Parameter(Position = 0)][string]$Url)

$AllowedOptions = @(
  '-oKexAlgorithms=+diffie-hellman-group1-sha1',
  '-oHostKeyAlgorithms=+ssh-rsa',
  '-oCiphers=+aes128-cbc',
  '-oMACs=+hmac-sha1'
)
$UserPattern = '\A[a-z0-9_][a-z0-9._-]{0,63}\z'

function Resolve-NetSecSsh {
  param([string]$Link)
  $pattern = '\Anetsecssh://(?:(?<user>[a-z0-9_][a-z0-9._-]{0,63})@)?(?<ip>[0-9]{1,3}(?:\.[0-9]{1,3}){3})/?(?:\?opts=(?<opts>[a-z0-9%+=,._-]{0,400}))?\z'
  $m = [regex]::Match([string]$Link, $pattern, [System.Text.RegularExpressions.RegexOptions]'IgnoreCase, CultureInvariant')
  if (-not $m.Success) { throw 'This link is not a valid NetSec SSH link.' }

  $octets = @()
  foreach ($part in $m.Groups['ip'].Value.Split('.')) {
    if ($part.Length -gt 1 -and $part[0] -eq '0') { throw 'The address in this link is not valid.' }
    $n = [int]$part
    if ($n -gt 255) { throw 'The address in this link is not valid.' }
    $octets += $n
  }
  $private = ($octets[0] -eq 10) -or
             ($octets[0] -eq 172 -and $octets[1] -ge 16 -and $octets[1] -le 31) -or
             ($octets[0] -eq 192 -and $octets[1] -eq 168)
  if (-not $private) { throw 'Only private (lab) addresses are allowed.' }

  $opts = @()
  $raw = $m.Groups['opts'].Value
  if ($raw) {
    foreach ($o in ([Uri]::UnescapeDataString($raw) -split ' ')) {
      if ($o -eq '') { continue }
      if ($AllowedOptions -cnotcontains $o) { throw 'This link asks for an SSH option that is not allowed.' }
      $opts += $o
    }
  }
  return @{ User = $m.Groups['user'].Value; Ip = $m.Groups['ip'].Value; Options = $opts }
}

function Get-SshPath {
  # A 32-bit host sees SysWOW64 as System32, where OpenSSH does not exist.
  $sys = if ([Environment]::Is64BitOperatingSystem -and -not [Environment]::Is64BitProcess) { 'Sysnative' } else { 'System32' }
  $p = Join-Path $env:SystemRoot "$sys\OpenSSH\ssh.exe"
  if (Test-Path -LiteralPath $p) { return $p }
  $c = Get-Command ssh.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  throw 'SSH was not found. Turn on "OpenSSH Client" in Windows Settings > Optional features.'
}

try {
  $target = Resolve-NetSecSsh $Url
  $ssh = Get-SshPath
  while (-not $target.User) {
    $typed = ([string](Read-Host ('Username for ' + $target.Ip))).Trim()
    if ($typed -match $UserPattern) { $target.User = $typed }
    else { Write-Host 'Use letters, numbers, dot, dash or underscore only.' -ForegroundColor Yellow }
  }
  $sshArgs = @($target.Options) + @('--', ($target.User + '@' + $target.Ip))
  Write-Host ('Connecting to ' + $target.User + '@' + $target.Ip + ' ...')
  & $ssh @sshArgs
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
}
Write-Host ''
[void](Read-Host 'Press Enter to close')
'@

if ($Uninstall) {
  if (Test-Path -LiteralPath $key)      { Remove-Item -LiteralPath $key -Recurse -Force }
  if (Test-Path -LiteralPath $launcher) { Remove-Item -LiteralPath $launcher -Force }
  if ((Test-Path -LiteralPath $dir) -and -not (Get-ChildItem -LiteralPath $dir -Force)) { Remove-Item -LiteralPath $dir -Force }
  Write-Host 'NetSec SSH links have been removed from this PC.' -ForegroundColor Green
} else {
  [void](New-Item -ItemType Directory -Path $dir -Force)
  [IO.File]::WriteAllText($launcher, $launcherText, (New-Object Text.UTF8Encoding($true)))
  $ps  = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $cmd = '"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + $launcher + '" "%1"'
  [void](New-Item -Path "$key\shell\open\command" -Force)
  Set-ItemProperty -LiteralPath $key -Name '(default)' -Value 'URL:NetSec SSH'
  Set-ItemProperty -LiteralPath $key -Name 'URL Protocol' -Value ''
  Set-ItemProperty -LiteralPath "$key\shell\open\command" -Name '(default)' -Value $cmd
  Write-Host 'Done. The "Open SSH" button on the Lab Map now works on this PC.' -ForegroundColor Green
}
if ([Environment]::UserInteractive) { [void](Read-Host 'Press Enter to close') }
