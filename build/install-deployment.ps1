param([Parameter(Mandatory = $true)][string]$Source)

$ErrorActionPreference = 'Stop'
$directory = Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) 'MEA-Cowork-Enterprise'
$destination = Join-Path $directory 'installation.json'
$administrators = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$users = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-545')

function Test-DeploymentUrl([string]$Value, [bool]$OriginOnly) {
    $url = $null
    return [Uri]::TryCreate($Value, [UriKind]::Absolute, [ref]$url) -and
        $url.Scheme -in 'http', 'https' -and $url.Host -and
        !$url.UserInfo -and !$url.Query -and !$url.Fragment -and
        (!$OriginOnly -or $url.AbsolutePath -eq '/')
}

$inputFile = Get-Item -LiteralPath $Source
if ($inputFile.Length -gt 65536) { throw 'Deployment configuration exceeds 64 KiB.' }
$json = Get-Content -LiteralPath $Source -Raw -Encoding UTF8
$config = ConvertFrom-Json -InputObject $json
if (($config.PSObject.Properties['schemaVersion'] -and
     ($config.schemaVersion -isnot [int] -or $config.schemaVersion -ne 1)) -or
    !(Test-DeploymentUrl $config.orgServerBaseUrl $true) -or
    ($config.PSObject.Properties['orgWebBaseUrl'] -and !(Test-DeploymentUrl $config.orgWebBaseUrl $false)) -or
    ($config.PSObject.Properties['orgRsaPublicKey'] -and [string]::IsNullOrWhiteSpace($config.orgRsaPublicKey))) {
    throw 'Invalid Cowork deployment configuration.'
}

$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetOwner($administrators)
$acl.SetAccessRuleProtection($true, $false)
foreach ($principal in @($administrators, $system, $users)) {
    $rights = if ($principal -eq $users) { 'ReadAndExecute' } else { 'FullControl' }
    $rule = [Security.AccessControl.FileSystemAccessRule]::new(
        $principal, $rights, 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
}
[IO.Directory]::CreateDirectory($directory, $acl) | Out-Null
$item = Get-Item -LiteralPath $directory
$currentAcl = Get-Acl -LiteralPath $directory
if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint -or
    $currentAcl.GetSecurityDescriptorSddlForm('Owner,Access') -ne $acl.GetSecurityDescriptorSddlForm('Owner,Access')) {
    throw 'Unexpected permissions on the Cowork deployment directory.'
}
$lockPath = Join-Path $directory '.deployment.lock'
$lock = [IO.File]::Open($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
try {
    $replaceSample = $false
    if (Test-Path -LiteralPath $destination) {
        $installedFile = Get-Item -LiteralPath $destination
        if ($installedFile.PSIsContainer -or ($installedFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'The existing Cowork deployment configuration is unsafe.'
        }
        $installed = Get-Content -LiteralPath $destination -Raw -Encoding UTF8 | ConvertFrom-Json
        $installedOrigin = [Uri]$installed.orgServerBaseUrl
        if ($installedOrigin -eq [Uri]$config.orgServerBaseUrl) { return }

        # Only the placeholder from the old test installer can be replaced automatically.
        if ($installedOrigin -ne [Uri]'https://cowork.intra.example.com') {
            throw 'This computer is already configured for a different Cowork deployment.'
        }
        $replaceSample = $true
    }

    $temporary = Join-Path $directory ([Guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllText($temporary, $json, [Text.UTF8Encoding]::new($false))
        if ($replaceSample) {
            $backup = "$temporary.bak"
            [IO.File]::Replace($temporary, $destination, $backup)
            Remove-Item -LiteralPath $backup -ErrorAction SilentlyContinue
        } else {
            [IO.File]::Move($temporary, $destination)
        }
    } finally {
        if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
    }
} finally {
    $lock.Dispose()
}
