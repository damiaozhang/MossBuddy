$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$ocr = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$result = [Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$bitmap = [Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
$format = [Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Foundation,ContentType=WindowsRuntime]::Gray8
$language = $ocr::AvailableRecognizerLanguages | Where-Object { $_.LanguageTag -match '^zh-(Hans|CN)' } | Select-Object -First 1
if (!$language) { [Console]::WriteLine('language'); exit 1 }
$engine = $ocr::TryCreateFromLanguage($language)
$async = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$wait = $async.MakeGenericMethod($result)
$inputStream = [IO.BinaryReader]::new([Console]::OpenStandardInput())
while ($true) {
    try { $w = $inputStream.ReadInt32(); $h = $inputStream.ReadInt32() } catch { break }
    $bytes = $inputStream.ReadBytes($w * $h)
    if ($bytes.Length -ne $w * $h) { break }
    $buffer = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($bytes)
    $frame = $bitmap::CreateCopyFromBuffer($buffer,$format,$w,$h)
    try {
        $task = $wait.Invoke($null,@($engine.RecognizeAsync($frame)))
        $read = $task.GetAwaiter().GetResult()
        $words = @(
            $lineIndex = 0
            foreach ($line in $read.Lines) {
                foreach ($word in $line.Words) {
                    $r = $word.BoundingRect
                    ,@($lineIndex,$word.Text,$r.X,$r.Y,$r.Width,$r.Height)
                }
                $lineIndex++
            }
        )
        [Console]::WriteLine((ConvertTo-Json -InputObject $words -Depth 4 -Compress))
    } finally { $frame.Dispose() }
}
