# Dot-source before cargo/npm in this folder: . .\env.ps1
# C: was full during the spike, so cargo's registry and the linker's temp files live here on D:.
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$env:CARGO_HOME = Join-Path $here '.cargo-home'
$env:TEMP = Join-Path $here '.tmp'
$env:TMP = $env:TEMP
$env:npm_config_cache = Join-Path $here '.tmp\npm-cache'
New-Item -ItemType Directory -Force $env:CARGO_HOME, $env:TEMP | Out-Null
