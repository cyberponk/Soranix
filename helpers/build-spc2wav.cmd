@rem Builds helpers\spc2wav.exe with MinGW-w64 (g++ on PATH), static: no DLLs needed.
cd /d "%~dp0"
g++ -O2 -s -static -municode -fno-exceptions -x c++ -o spc2wav.exe spc2wav.c snes_spc\SNES_SPC.cpp snes_spc\SNES_SPC_misc.cpp snes_spc\SNES_SPC_state.cpp snes_spc\SPC_DSP.cpp snes_spc\SPC_Filter.cpp snes_spc\spc.cpp
