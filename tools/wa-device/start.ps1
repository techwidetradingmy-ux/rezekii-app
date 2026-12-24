$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$protected=Get-Content -LiteralPath "$PSScriptRoot\.env.office" | ConvertTo-SecureString
$env:REZEKII_DEVICE_KEY=[Net.NetworkCredential]::new('', $protected).Password
& 'C:\Program Files\nodejs\node.exe' "$PSScriptRoot\office.mjs"
exit $LASTEXITCODE