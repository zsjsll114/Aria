@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0\.."

echo ============================================================
echo  Aria Local GPU Audio AI Setup (Mini-BS-RoFormer-V2-46.8M)
echo  Zero PyTorch! ONNX DirectML FP16, <= 200MB VRAM
echo ============================================================
echo.

if not exist ".venv-ai\Scripts\python.exe" (
    echo [1/3] Creating isolated .venv-ai...
    python -m venv .venv-ai
) else (
    echo [1/3] Reusing existing .venv-ai...
)

echo [2/3] Installing lightweight ONNX Runtime DirectML + NumPy + SoundFile + ONNX (~45MB)...
.venv-ai\Scripts\python.exe -m pip install --upgrade pip
.venv-ai\Scripts\python.exe -m pip install onnxruntime-directml numpy soundfile safetensors onnx

if not exist "cache\models\mini_bs_roformer_v2_fp16.onnx" (
    echo [3/3] Downloading HiDolen/Mini-BS-RoFormer-V2-46.8M and building FP16 ONNX (~90MB)...
    .venv-ai\Scripts\python.exe scripts\export_mini_bs_roformer_onnx.py
) else (
    echo [3/3] mini_bs_roformer_v2_fp16.onnx already ready!
)

echo.
echo Setup complete! Restart Aria to enable Mini-BS-RoFormer-V2-46.8M GPU separation (<=200MB VRAM).
pause
