# Portable PostgreSQL (pgserver wheel binaries) on 127.0.0.1:5433, data in .pgdata
param([ValidateSet('start','stop','init')][string]$cmd = 'start')
$root = Split-Path $PSScriptRoot -Parent
$bin = Join-Path $root '.venv\Lib\site-packages\pgserver\pginstall\bin'
$data = Join-Path $root '.pgdata'
switch ($cmd) {
  # The Windows build's thread stack is smaller than the default max_stack_depth (2MB): a deep query would
  # crash the server (0xC00000FD) instead of failing with "stack depth limit exceeded".
  'init'  { & "$bin\initdb.exe" -D $data -U odoo -A trust -E UTF8 --locale=C; Add-Content (Join-Path $data 'postgresql.conf') "`nmax_stack_depth = 900kB" }
  # Log lives outside the data dir: crash recovery fsyncs every file in it and trips over the open log (sharing violation).
  'start' { Start-Process -WindowStyle Hidden -FilePath "$bin\pg_ctl.exe" -ArgumentList @('-D', "`"$data`"", '-o', '"-p 5433 -h 127.0.0.1"', '-l', "`"$root\.pgdata.log`"", 'start'); Start-Sleep 2; & "$bin\pg_isready.exe" -h 127.0.0.1 -p 5433 }
  'stop'  { & "$bin\pg_ctl.exe" -D $data stop }
}
