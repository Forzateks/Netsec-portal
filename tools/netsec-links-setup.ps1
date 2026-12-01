# NetSec Portal - one-time PC setup for the Lab Map (v226)
#
# Makes "Open SSH" and "Open RDP" on the Lab Map start straight away on this PC,
# by registering netsecssh:// and netsecrdp:// links for the current Windows
# user. No admin rights needed.
#
#   Install:  powershell -ExecutionPolicy Bypass -File netsec-links-setup.ps1
#   Remove:   powershell -ExecutionPolicy Bypass -File netsec-links-setup.ps1 -Uninstall
#
# What it changes (this user only):
#   %LOCALAPPDATA%\NetSecSSH\*.ps1                      - the two launchers below
#   HKCU\Software\Classes\netsecssh and \netsecrdp      - the link types
# When you open RDP with a username, the RDP launcher also stores that name as
# Remote Desktop's own "username hint" for that address, as mstsc itself does.
# It stores no passwords. SSH and Remote Desktop ask for the password themselves.

[CmdletBinding()]
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$dir         = Join-Path $env:LOCALAPPDATA 'NetSecSSH'
$launcher    = Join-Path $dir 'netsecssh.ps1'
$rdpLauncher = Join-Path $dir 'netsecrdp.ps1'
$key         = 'HKCU:\Software\Classes\netsecssh'
$rdpKey      = 'HKCU:\Software\Classes\netsecrdp'

$launcherText = @'
# NetSec Portal SSH launcher. Installed by netsec-links-setup.ps1 - do not edit.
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

$rdpText = @'
# NetSec Portal Remote Desktop launcher. Installed by netsec-links-setup.ps1 - do not edit.
# Any web page can try to open a netsecrdp:// link, so nothing in the link is
# trusted: only a private IPv4 address and a plain username are accepted. No
# .rdp file is used and nothing else can be passed to Remote Desktop.
[CmdletBinding()]
param([Parameter(Position = 0)][string]$Url)

$HintRoot = 'HKCU:\Software\Microsoft\Terminal Server Client\Servers'

function Resolve-NetSecRdp {
  param([string]$Link)
  $pattern = '\Anetsecrdp://(?<ip>[0-9]{1,3}(?:\.[0-9]{1,3}){3})/?(?:\?user=(?<user>[a-z0-9%._-]{0,300}))?\z'
  $m = [regex]::Match([string]$Link, $pattern, [System.Text.RegularExpressions.RegexOptions]'IgnoreCase, CultureInvariant')
  if (-not $m.Success) { throw 'This link is not a valid NetSec RDP link.' }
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
  $user = ''
  $raw = $m.Groups['user'].Value
  if ($raw) {
    $user = [Uri]::UnescapeDataString($raw)
    if ($user -cnotmatch '\A[A-Za-z0-9._@\\-]{1,100}\z') { throw 'The username in this link is not allowed.' }
  }
  return @{ Ip = $m.Groups['ip'].Value; User = $user }
}

function Get-MstscPath {
  $sys = if ([Environment]::Is64BitOperatingSystem -and -not [Environment]::Is64BitProcess) { 'Sysnative' } else { 'System32' }
  return (Join-Path $env:SystemRoot "$sys\mstsc.exe")
}

try {
  $target = Resolve-NetSecRdp $Url
  if ($target.User) {
    $serverKey = Join-Path $HintRoot $target.Ip
    if (-not (Test-Path -LiteralPath $serverKey)) { [void](New-Item -Path $serverKey -Force) }
    Set-ItemProperty -LiteralPath $serverKey -Name 'UsernameHint' -Value $target.User
  }
  $mstsc = Get-MstscPath
  Start-Process -FilePath $mstsc -ArgumentList ('/v:' + $target.Ip)
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'NetSec Remote Desktop')
}
'@

function Register-NetSecLink {
  param([string]$Path, [string]$Label, [string]$Command)
  [void](New-Item -Path "$Path\shell\open\command" -Force)
  Set-ItemProperty -LiteralPath $Path -Name '(default)' -Value $Label
  Set-ItemProperty -LiteralPath $Path -Name 'URL Protocol' -Value ''
  Set-ItemProperty -LiteralPath "$Path\shell\open\command" -Name '(default)' -Value $Command
}

if ($Uninstall) {
  foreach ($k in @($key, $rdpKey)) { if (Test-Path -LiteralPath $k) { Remove-Item -LiteralPath $k -Recurse -Force } }
  foreach ($f in @($launcher, $rdpLauncher)) { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force } }
  if ((Test-Path -LiteralPath $dir) -and -not (Get-ChildItem -LiteralPath $dir -Force)) { Remove-Item -LiteralPath $dir -Force }
  Write-Host 'NetSec links have been removed from this PC.' -ForegroundColor Green
} else {
  [void](New-Item -ItemType Directory -Path $dir -Force)
  $utf8 = New-Object Text.UTF8Encoding($true)
  [IO.File]::WriteAllText($launcher, $launcherText, $utf8)
  [IO.File]::WriteAllText($rdpLauncher, $rdpText, $utf8)
  $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  Register-NetSecLink $key    'URL:NetSec SSH' ('"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + $launcher + '" "%1"')
  Register-NetSecLink $rdpKey 'URL:NetSec RDP' ('"' + $ps + '" -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $rdpLauncher + '" "%1"')
  Write-Host 'Done. "Open SSH" and "Open RDP" on the Lab Map now work on this PC.' -ForegroundColor Green
}
if ([Environment]::UserInteractive) { [void](Read-Host 'Press Enter to close') }
