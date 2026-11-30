# Copia os backups do VPS para este PC (cópia fora do servidor).
# Roda pela tarefa agendada "LeadZero backup"; se o PC estiver desligado no horário, roda quando ligar.
# Os arquivos têm dados de clientes: a pasta de destino fica fora do repositório e nunca vai para o git.
$ErrorActionPreference = 'Stop'
$Server = 'root@187.53.103.37'
$Dest = Join-Path $env:USERPROFILE 'Backups\leadzero'
$KeepDays = 30
$Log = Join-Path $Dest 'pull.log'

New-Item -ItemType Directory -Force $Dest | Out-Null
try {
  # BatchMode: falha em vez de ficar esperando senha.
  & scp.exe -q -p -o BatchMode=yes -o ConnectTimeout=20 "${Server}:/root/backups/*.dump" "${Server}:/root/backups/*.tgz" $Dest
  if ($LASTEXITCODE -ne 0) { throw "scp saiu com código $LASTEXITCODE" }
  Get-ChildItem $Dest -File -Include *.dump, *.tgz -Recurse |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } |
    Remove-Item -Force
  $count = (Get-ChildItem $Dest -File -Include *.dump, *.tgz -Recurse).Count
  Add-Content $Log "$(Get-Date -Format 'yyyy-MM-dd HH:mm') ok: $count arquivos"
} catch {
  Add-Content $Log "$(Get-Date -Format 'yyyy-MM-dd HH:mm') ERRO: $_"
  exit 1
}
