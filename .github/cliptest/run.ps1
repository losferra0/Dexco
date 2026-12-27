$ErrorActionPreference = 'Continue'
$root = $PWD.Path; $out = "$root\out"; md $out, "$root\g" -Force | Out-Null
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
function Note($t) { foreach ($l in $t) { Write-Host "::notice::$l" } }
Note "build $([Environment]::OSVersion.Version) $((Get-CimInstance Win32_VideoController | % { "$($_.Name) $($_.CurrentRefreshRate)Hz" }) -join '; ')"
git worktree add "$root\old" origin/main 2>&1 | Out-Null
& $csc /nologo /target:exe /out:"$root\g\game.exe" "$root\.github\cliptest\game.cs"
foreach ($d in $root, "$root\old") { & "$d\app\build\make-helper.cmd" }
Push-Location app; npm ci --no-audit --no-fund 2>&1 | Select -Last 3; Pop-Location
cmd /c mklink /J "$root\old\app\node_modules" "$root\app\node_modules" | Out-Null
# What the default interval is, and what each value gives: the helper with another number, and a reader of its lines.
$src = Get-Content "$root\app\src\main\native\glhelper.cs" -Raw
foreach ($v in 'default', '1', '16') {
  $set = if ($v -eq 'default') { '' } else { "s5.SetMinUpdateInterval($([int]$v * 10000));" }
  $s = $src.Replace('s5.SetMinUpdateInterval(Shortest);', 'Console.Error.WriteLine("default interval " + s5.MinUpdateInterval() + " x100ns");' + $set).Replace('t + 40000 < next', 'false')
  Set-Content "$root\probe-$v.cs" $s -Encoding utf8; & $csc /nologo /target:exe /out:"$root\probe-$v.exe" "$root\probe-$v.cs"
}
$env:SW = $env:SWITCHES; $env:CMD = "$root\cmd.txt"
foreach ($hz in '') {
  $p = if ($hz) { Start-Process "$root\g\game.exe" $hz -PassThru -RedirectStandardOutput "$out\game$hz.txt" } else { Start-Process "$root\g\game.exe" -PassThru -RedirectStandardOutput "$out\game$hz.txt" }
  Start-Sleep 5
  foreach ($v in 'default', '1') {
    $r = node "$root\.github\cliptest\probe.js" "$root\probe-$v.exe" "$root\g" "$root\app\src\main\native\glhelper.exe" 2>&1
    Note "probe hz=$hz interval=$v $r"
  }
  foreach ($n in 'old', 'new') {
    $env:NAME = "$n$hz"; $env:OUT = $out; $env:GAMEDIR = "$root\g"; $env:APPDIR = if ($n -eq 'old') { "$root\old\app" } else { "$root\app" }
    & "$root\app\node_modules\electron\dist\electron.exe" "$root\.github\cliptest" 2>&1 | Out-File "$out\$n$hz.log"
    Note (Get-Content "$out\$n$hz.txt" -ErrorAction SilentlyContinue)
  }
  Stop-Process $p; Note ((Get-Content "$out\game$hz.txt" | Select -First 5) -join ' | ')
}
