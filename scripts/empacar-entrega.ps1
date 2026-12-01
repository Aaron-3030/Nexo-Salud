param([Parameter(Mandatory=$true)][string]$Destino)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$raiz = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$padre = (Resolve-Path -LiteralPath (Split-Path -Parent ([IO.Path]::GetFullPath($Destino)))).Path
$zipPath = Join-Path $padre (Split-Path -Leaf $Destino)
if ([IO.Path]::GetExtension($zipPath) -ine '.zip' -or
    $zipPath.StartsWith($raiz.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Elige un archivo .zip fuera de la carpeta del proyecto.'
}
if (Test-Path -LiteralPath $zipPath) { throw 'El archivo de destino ya existe.' }

$archivos = @(git -c core.quotePath=false -C $raiz ls-files --cached --others --exclude-standard |
    ForEach-Object { $_.Replace('\','/') } | Sort-Object -Unique | Where-Object {
        $_ -match '^(?:README\.md|package(?:-lock)?\.json|\.env\.example|\.gitignore|LICENSE(?:\.md)?|(?:public|src|sql|tests|scripts|docs)/.+|\.github/workflows/.+\.ya?ml)$' -and
        ($_ -in '.env.example','.gitignore' -or $_ -notmatch '(?:^|/)(?:\.[^/]+|node_modules|(?:secretos?|credenciales|respaldos?|tmp|temp))(?=/|$)' -or $_ -match '^\.github/workflows/[^/]+\.ya?ml$') -and
        ($_ -in '.env.example','.gitignore','LICENSE' -or $_ -match '\.(?:js|json|sql|html|css|md|svg|png|jpg|jpeg|webp|ico|ya?ml|ps1)$')
    })
if ($LASTEXITCODE -ne 0) { throw 'No se pudo leer el inventario del proyecto.' }
foreach ($requerido in 'README.md','.env.example','.gitignore','package.json','package-lock.json','public/index.html','public/login.html','src/app.js','sql/migraciones/13_especialidad_normalizada.sql','sql/migraciones/14_especialidad_historica.sql','tests/ejecutar.js','docs/capturas/INSTRUCCIONES_CAPTURAS.md') {
    if ($requerido -notin $archivos) { throw "Falta $requerido en el paquete." }
}

$secretos = @()
$local = Join-Path $raiz '.env'
if (Test-Path -LiteralPath $local) {
    foreach ($linea in Get-Content -LiteralPath $local) {
        if ($linea -match '^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.+)$') {
            $llave = $Matches[1]
            $valor = $Matches[2].Trim().Trim([char[]]@('"',"'"))
            if ($valor.Length -lt 7) { continue }
            if ($llave -match 'CLAVE|TOKEN|SECRET|PASSWORD') { $secretos += $valor }
            if ($llave -eq 'DATABASE_URL') {
                $secretos += $valor
                $partes = ([uri]$valor).UserInfo -split ':',2
                if ($partes.Count -eq 2 -and $partes[1].Length -ge 7) { $secretos += [uri]::UnescapeDataString($partes[1]) }
            }
        }
    }
}
foreach ($archivo in $archivos) {
    $item = Get-Item -LiteralPath (Join-Path $raiz $archivo) -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Archivo no apto: $archivo" }
    if ($archivo -match '\.(?:js|json|sql|html|css|md|ya?ml|ps1)$' -or $archivo -eq '.env.example') {
        $contenido = [IO.File]::ReadAllText($item.FullName)
        foreach ($secreto in $secretos) { if ($contenido.Contains($secreto)) { throw "Se detectó un valor privado en $archivo." } }
    }
}

$zip = [IO.Compression.ZipFile]::Open($zipPath, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($archivo in $archivos) {
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $raiz $archivo),$archivo)
    }
} finally { $zip.Dispose() }
$verificacion = [IO.Compression.ZipFile]::OpenRead($zipPath)
try {
    if ($verificacion.Entries.Count -ne $archivos.Count -or ($verificacion.Entries.FullName | Where-Object { $_ -notin $archivos })) {
        throw 'El inventario del ZIP difiere del plan.'
    }
} finally { $verificacion.Dispose() }
Write-Output "$zipPath ($($archivos.Count) archivos)"
