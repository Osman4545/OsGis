@echo off
cd /d "%~dp0"
python -m pip install -r engine\requirements.txt || goto :err
python engine\test_engine.py || goto :err
call npm install || goto :err
call npm run dist || goto :err
echo Kurulum dosyasi: dist\OsGis-Setup.exe
pause
exit /b 0
:err
echo HATA olustu.
pause
exit /b 1
