# Builds "Multi Muse.exe" with the compiler that comes with Windows. The icon is web/public/icon.svg, drawn again.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot
$icon = Join-Path $env:TEMP "multi-muse-$PID.ico"
$pictures = foreach ($size in 16, 24, 32, 48, 256) {
  $map = New-Object Drawing.Bitmap $size, $size
  $g = [Drawing.Graphics]::FromImage($map); $g.SmoothingMode = 'AntiAlias'; $g.ScaleTransform($size / 32, $size / 32)
  $shape = New-Object Drawing.Drawing2D.GraphicsPath
  foreach ($c in @(0, 0, 180), @(18, 0, 270), @(18, 18, 0), @(0, 18, 90)) { $shape.AddArc($c[0], $c[1], 14, 14, $c[2], 90) }
  $shape.CloseFigure()
  $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml('#171817'))), $shape)
  $g.FillRectangle([Drawing.Brushes]::White, 7, 9, 4, 14); $g.FillRectangle([Drawing.Brushes]::White, 14, 9, 4, 14)
  $g.FillRectangle((New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml('#3ecf8e'))), 21, 9, 4, 14)
  $g.Dispose(); $data = New-Object IO.MemoryStream; $map.Save($data, 'Png'); $map.Dispose()
  @{ Size = $size; Data = $data.ToArray() }
}
$out = New-Object IO.BinaryWriter ([IO.File]::Create($icon))
$out.Write([uint16]0); $out.Write([uint16]1); $out.Write([uint16]$pictures.Count)
$at = 6 + 16 * $pictures.Count
foreach ($p in $pictures) {
  $side = [byte]($p.Size % 256)
  $out.Write($side); $out.Write($side); $out.Write([uint16]0); $out.Write([uint16]1); $out.Write([uint16]32); $out.Write([uint32]$p.Data.Length); $out.Write([uint32]$at)
  $at += $p.Data.Length
}
foreach ($p in $pictures) { $out.Write([byte[]]$p.Data) }
$out.Close()
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize /target:winexe /r:System.Windows.Forms.dll "/win32icon:$icon" "/out:$root\Multi Muse.exe" "$PSScriptRoot\launcher.cs"
$code = $LASTEXITCODE
Remove-Item $icon
exit $code
