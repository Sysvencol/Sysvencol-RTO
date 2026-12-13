@echo off
chcp 65001 >nul
setlocal EnableExtensions

:: Auto-elevar a Administrador si no se ejecuto con permisos elevados
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Solicitando permisos de Administrador...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo ====================================================================
echo   SYSVENCOL, C.A. - Monitor RTO Next v3.0 (Configuracion Unificada)
echo   Desarrollado por Ing. Andres Ortiz (SVC APPs)
echo ====================================================================
echo.

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"

echo [1/3] Abriendo puertos de Firewall Windows LAN (TCP 7878 / UDP 7879)...
netsh advfirewall firewall delete rule name="SVC APPs Monitor RTO TCP 7878" >nul 2>&1
netsh advfirewall firewall delete rule name="SVC APPs Monitor RTO UDP 7879" >nul 2>&1
netsh advfirewall firewall delete rule name="SVC APPs Monitor RTO App" >nul 2>&1
netsh advfirewall firewall delete rule name="SVC APPs Monitor RTO Cliente" >nul 2>&1

netsh advfirewall firewall add rule name="SVC APPs Monitor RTO TCP 7878" dir=in action=allow protocol=TCP localport=7878 profile=any >nul
netsh advfirewall firewall add rule name="SVC APPs Monitor RTO UDP 7879" dir=in action=allow protocol=UDP localport=7879 profile=any >nul
if exist "%APP_DIR%\MonitorRTO.exe" (
    netsh advfirewall firewall add rule name="SVC APPs Monitor RTO App" dir=in action=allow program="%APP_DIR%\MonitorRTO.exe" profile=any >nul
)
if exist "%APP_DIR%\MonitorRTO-Cliente.exe" (
    netsh advfirewall firewall add rule name="SVC APPs Monitor RTO Cliente" dir=in action=allow program="%APP_DIR%\MonitorRTO-Cliente.exe" profile=any >nul
)
echo       OK - Firewall LAN configurado (TCP 7878, UDP 7879 y ejecutables).

echo.
echo [2/3] Instalando certificado digital SVC APPs desde el ejecutable firmado...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$exe = '%APP_DIR%\MonitorRTO.exe'; if (!(Test-Path $exe)) { $exe = '%APP_DIR%\MonitorRTO-Cliente.exe' }; " ^
  "if (Test-Path $exe) { " ^
  "  $sig = Get-AuthenticodeSignature $exe; " ^
  "  if ($sig.SignerCertificate) { " ^
  "    $tmp = Join-Path $env:TEMP 'SVC-APPs-Cert.cer'; " ^
  "    [System.IO.File]::WriteAllBytes($tmp, $sig.SignerCertificate.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert)); " ^
  "    Import-Certificate -FilePath $tmp -CertStoreLocation 'Cert:\LocalMachine\Root' | Out-Null; " ^
  "    Import-Certificate -FilePath $tmp -CertStoreLocation 'Cert:\LocalMachine\TrustedPublisher' | Out-Null; " ^
  "    Remove-Item $tmp -Force -ErrorAction SilentlyContinue; " ^
  "    Write-Host '      OK - Certificado SVC APPs instalado en Root y TrustedPublisher.'; " ^
  "  } else { Write-Host '      AVISO - No se encontro firma digital en el ejecutable.'; } " ^
  "} else { Write-Host '      AVISO - No se encontro MonitorRTO.exe ni MonitorRTO-Cliente.exe en esta carpeta.'; }"

echo.
echo [3/3] Verificando conectividad ICMP (Ping) entrante en Firewall Windows...
netsh advfirewall firewall delete rule name="SVC APPs Monitor RTO ICMPv4" >nul 2>&1
netsh advfirewall firewall add rule name="SVC APPs Monitor RTO ICMPv4" dir=in action=allow protocol=icmpv4:8,any profile=any >nul
echo       OK - Respuesta ICMP (Ping) habilitada para monitoreo LAN.

echo.
echo ====================================================================
echo   LISTO. Esta PC ya esta configurada para Monitor RTO Next v3.0.
echo   - PC Monitor: ejecuta MonitorRTO.exe
echo   - PC Cliente: ejecuta MonitorRTO-Cliente.exe
echo ====================================================================
echo.
pause
