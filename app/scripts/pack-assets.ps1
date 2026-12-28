$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stage = Join-Path (Get-Location) 'bundle'
$icon = Join-Path $stage 'resources\app\icon.ico'
# A multi-resolution version of the in-app mint M and audio bars.
$sizes = @(16,24,32,48,64,128,256)
$bytes = [System.IO.BinaryWriter]::new([System.IO.File]::Create($icon))
try {
  $bytes.Write([uint16]0)
  $bytes.Write([uint16]1)
  $bytes.Write([uint16]$sizes.Count)
  $offset = 6 + 16 * $sizes.Count
  $images = [System.Collections.Generic.List[byte[]]]::new()
  foreach ($size in $sizes) {
    $image = [System.Drawing.Bitmap]::new($size,$size)
    $g = [System.Drawing.Graphics]::FromImage($image)
    $g.SmoothingMode = 'AntiAlias'
    $g.ScaleTransform(($size / 96.0),($size / 96.0))
    $shape = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $shape.AddArc(1,1,42,42,180,90)
    $shape.AddArc(53,1,42,42,270,90)
    $shape.AddArc(53,53,42,42,0,90)
    $shape.AddArc(1,53,42,42,90,90)
    $shape.CloseFigure()
    $tile = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(20,35,44))
    $g.FillPath($tile,$shape)
    $paint = [System.Drawing.Drawing2D.LinearGradientBrush]::new([System.Drawing.Point]::new(19,30),[System.Drawing.Point]::new(77,58),[System.Drawing.Color]::FromArgb(121,249,213),[System.Drawing.Color]::FromArgb(178,166,255))
    $pen = [System.Drawing.Pen]::new($paint,11)
    $pen.StartCap='Round'
    $pen.EndCap='Round'
    $pen.LineJoin='Round'
    $g.DrawLines($pen,[System.Drawing.Point[]]@('24,61','24,26','48,51','72,26','72,61'))
    $pen.Width=7
    $g.DrawLine($pen,37,60,37,68)
    $g.DrawLine($pen,48,65,48,74)
    $g.DrawLine($pen,59,60,59,68)
    $mem = [System.IO.MemoryStream]::new()
    $image.Save($mem,[System.Drawing.Imaging.ImageFormat]::Png)
    $images.Add($mem.ToArray())
    $bytes.Write([byte]($size % 256))
    $bytes.Write([byte]($size % 256))
    $bytes.Write([uint16]0)
    $bytes.Write([uint16]1)
    $bytes.Write([uint16]32)
    $bytes.Write([int]$mem.Length)
    $bytes.Write([int]$offset)
    $offset += $mem.Length
    foreach ($obj in @($mem,$pen,$paint,$shape,$tile,$g,$image)) { $obj.Dispose() }
  }
  foreach ($png in $images) { $bytes.Write($png) }
} finally { $bytes.Dispose() }
[System.IO.Compression.ZipFile]::CreateFromDirectory($stage,(Join-Path (Get-Location) 'bundle.zip'),[System.IO.Compression.CompressionLevel]::Optimal,$false)
