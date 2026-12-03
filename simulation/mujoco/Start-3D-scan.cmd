@echo off
setlocal
cd /d "%~dp0"
where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo FFmpeg is required. Install it and reopen this window.
    pause
    exit /b 1
)

set "PYTHONPATH="
set "RUNTIME=%LOCALAPPDATA%\AI Inspector\mujoco-go2"
set "PY=python"
python -c "import glfw, OpenGL, PIL, mujoco; assert mujoco.__version__ == '4.0.1'" >nul 2>&1
if errorlevel 1 (
    if not exist "%RUNTIME%\Scripts\python.exe" (
        python -m venv "%RUNTIME%" || goto failed
    )
    set "PY=%RUNTIME%\Scripts\python.exe"
    "%RUNTIME%\Scripts\python.exe" -c "import glfw, OpenGL, PIL, mujoco; assert mujoco.__version__ == '4.0.1'" >nul 2>&1
    if errorlevel 1 (
        "%RUNTIME%\Scripts\python.exe" -m pip install mujoco==4.0.1 glfw PyOpenGL Pillow || goto failed
    )
)

set "OUTPUT=.local\go2-%RANDOM%-%RANDOM%"
"%PY%" run-go2.py "%OUTPUT%" || goto failed
start "" "%OUTPUT%\go2-window-scan.mp4"
exit /b 0

:failed
echo The MuJoCo demo could not finish. See the message above.
pause
exit /b 1
