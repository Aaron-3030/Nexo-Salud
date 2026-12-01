param(
    [Parameter(Mandatory = $true)][string]$Destino,
    [string]$Herramientas
)

$ErrorActionPreference = 'Stop'
$directorio = Get-Item -LiteralPath $Destino
if (!$directorio.PSIsContainer -or $directorio.PSProvider.Name -ne 'FileSystem') {
    throw 'Indica una carpeta privada existente para el respaldo.'
}
$proyecto = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
for ($padre = $directorio; $padre; $padre = $padre.Parent) {
    if ($padre.FullName -ieq $proyecto -or ($padre.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Usa una carpeta privada fuera del proyecto, sin vínculos ni puntos de unión.'
    }
}

if (!$env:PGHOST -or !$env:PGPORT -or !$env:PGUSER -or !$env:PGDATABASE -or $env:PGDATABASE -match '[:=]' -or
    $env:PGPORT -notmatch '^[0-9]{1,5}$' -or $env:PGHOST -match ',' -or $env:PGHOSTADDR -or $env:PGSERVICE) {
    throw 'Configura PGHOST, PGPORT, PGUSER y PGDATABASE para un solo destino. Usa el nombre de la base en PGDATABASE.'
}
if ($env:PGHOST -notin 'localhost','127.0.0.1','::1' -and ($env:PGSSLMODE -ne 'verify-full' -or $env:PGHOST -match '-pooler\.')) {
    throw 'Usa una conexión directa con PGSSLMODE=verify-full para respaldar una base remota.'
}

$pgDump = if ($Herramientas) { Join-Path $Herramientas 'pg_dump.exe' } else { (Get-Command pg_dump -CommandType Application).Source }
$pgRestore = if ($Herramientas) { Join-Path $Herramientas 'pg_restore.exe' } else { (Get-Command pg_restore -CommandType Application).Source }
$nombre = 'nexo-salud-{0}-{1}' -f [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'), [Guid]::NewGuid().ToString('N').Substring(0,8)
$parcial = Join-Path $directorio.FullName ($nombre + '.parcial')
$final = Join-Path $directorio.FullName ($nombre + '.dump')

try {
    & $pgDump --format=custom --no-password --file $parcial
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $parcial -PathType Leaf)) { throw 'PostgreSQL no pudo generar el respaldo.' }
    & $pgRestore --list $parcial | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo leer el catálogo del respaldo.' }
    # Decodifica todo el archivo sin conectarse a una base ni guardar el SQL de salida.
    & $pgRestore --exit-on-error --file=NUL $parcial
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo leer el contenido completo del respaldo.' }
    $sha256 = (Get-FileHash -LiteralPath $parcial -Algorithm SHA256).Hash
    [IO.File]::Move($parcial, $final)
    [pscustomobject]@{ Archivo = $final; Bytes = (Get-Item -LiteralPath $final).Length; SHA256 = $sha256 }
} finally {
    if (Test-Path -LiteralPath $parcial -PathType Leaf) { Remove-Item -LiteralPath $parcial -Force }
}
