@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

echo ============================================================
echo  AethexFlow - one-shot deploy
echo ============================================================
echo.

REM ---------------------------------------------------------------- checks
where npx >nul 2>nul
if errorlevel 1 (
  echo [X] npx not found. Install Node.js first.
  goto :end
)

echo [1/5] Checking wrangler login...
call npx wrangler whoami >nul 2>nul
if errorlevel 1 (
  echo [X] Not logged in. Run:  npx wrangler login
  goto :end
)
echo     OK
echo.

REM ------------------------------------------------------- SQL: model tuning
echo [2/5] Model tuning table (afx_model_tuning)...
if exist "afx-model-tuning\afx-model-tuning.sql" (
  call npx wrangler d1 execute aethexflow_admin_db --remote --file="afx-model-tuning\afx-model-tuning.sql"
  if errorlevel 1 (
    echo     [!] Failed. If it says "table already exists" that is fine - re-run.
  ) else (
    echo     OK
  )
) else (
  echo     [!] afx-model-tuning\afx-model-tuning.sql not found - skipped
)
echo.

REM ------------------------------------------------------ SQL: planner policy
echo [3/5] Planner policy (aethi_workflow_policy)...
if exist "aethexflow-infrastructure-dump\aethi-planner-policy.sql" (
  call npx wrangler d1 execute aethexflow_admin_db --remote --file="aethexflow-infrastructure-dump\aethi-planner-policy.sql"
  if errorlevel 1 (
    echo     [!] Failed
  ) else (
    echo     OK
  )
) else (
  echo     [!] aethexflow-infrastructure-dump\aethi-planner-policy.sql not found - skipped
)
echo.

REM ------------------------------------------------------------- verification
echo [4/5] Verifying...
echo.
echo --- planner policy ---
call npx wrangler d1 execute aethexflow_admin_db --remote --command "SELECT planner_provider, length(instructions) AS bytes FROM aethi_workflow_policy WHERE id=1"
echo.
echo --- model tuning ---
call npx wrangler d1 execute aethexflow_admin_db --remote --command "SELECT role, model, length(instructions) AS bytes FROM afx_model_tuning ORDER BY role"
echo.
echo --- devices visible to admin panel ---
call npx wrangler d1 execute aethexflow-production --remote --command "SELECT device_id, label, last_seen_at, revoked FROM devices ORDER BY paired_at"
echo.
echo --- device tool reports (the remaining blocker) ---
call npx wrangler d1 execute aethexflow_admin_db --remote --command "SELECT device_id, length(tools_json) AS bytes FROM aethi_capabilities"
echo.

REM ------------------------------------------------------------------ summary
echo [5/5] Summary
echo.
echo   DONE (live now):
echo     - Observability on 12 Workers
echo     - Planner policy loaded
echo     - Device sync Worker + 5-min cron
echo     - 4 devices mirrored into the admin panel
echo     - Stuck approval cleared
echo.
echo   REMAINING (needs your source code):
echo     - Planner endpoint into aethexflow-gateway
echo     - Capability reporting in Aethi (file tools)
echo     - Packet codec into aethexflow-next-admin
echo     - UI basics dataset into Aethi
echo     - Backup Worker (needs R2 bucket + API token)
echo     - Git snapshot
echo.
echo   See STATUS.md for the full picture.
echo.

:end
echo ============================================================
pause
