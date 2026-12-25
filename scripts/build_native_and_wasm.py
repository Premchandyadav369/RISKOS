#!/usr/bin/env python3
"""
RISKOS Build Pipeline: Compiles real C++20 and Rust native + WebAssembly (WASM) kernels.
Outputs:
  1. backend/cpp/libriskos_fast.dll (.so/.dylib) - C++20 backend acceleration
  2. matchingEngine.wasm                           - C++20 L3 FIFO matching engine (wasm32-freestanding)
  3. rust_quant_core.wasm                          - Rust quant pricing/risk/Hawkes/tick core (wasm32-unknown-unknown)
"""

import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def find_bin(name, extra_paths):
    found = shutil.which(name)
    if found:
        return found
    for p in extra_paths:
        if os.path.exists(p):
            return p
    return None


def main():
    home = os.path.expanduser("~")
    zig = find_bin("zig", [os.path.join(home, "tools", "zig", "zig.exe")])
    cargo = find_bin("cargo", [os.path.join(home, ".cargo", "bin", "cargo.exe")])

    # 1. Build C++ backend shared library
    sys.path.insert(0, os.path.join(ROOT, "backend", "cpp"))
    import build_native
    cpp_ok = build_native.build()
    print(f"[Build] Backend C++ DLL/SO: {'OK' if cpp_ok else 'SKIPPED'}")

    # 2. Build C++20 matchingEngine.wasm using zig c++ (clang wasm32-freestanding)
    if zig:
        exports = [
            "engine_reset",
            "engine_insert_limit_u32",
            "engine_execute_market_u32",
            "engine_cancel_order_u32",
            "engine_get_best_bid",
            "engine_get_best_ask",
            "engine_get_buy_depth_count",
            "engine_get_sell_depth_count",
            "engine_get_buy_level_price",
            "engine_get_buy_level_volume",
            "engine_get_buy_level_orders",
            "engine_get_sell_level_price",
            "engine_get_sell_level_volume",
            "engine_get_sell_level_orders",
            "engine_get_total_trades",
            "engine_get_total_volume",
            "engine_benchmark_burst",
            "benchmark_burst",
        ]
        cmd = [
            zig,
            "c++",
            "-std=c++20",
            "-O3",
            "-target", "wasm32-freestanding",
            "-fno-exceptions",
            "-fno-rtti",
            "-nostdlib",
            "-Wl,--no-entry",
            "-Wl,--export-dynamic",
        ] + [f"-Wl,--export={sym}" for sym in exports] + [
            os.path.join(ROOT, "cpp", "matching_engine.cpp"),
            "-o",
            os.path.join(ROOT, "matchingEngine.wasm"),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            print("[Build] C++ WASM stderr:\n" + res.stderr)
            sys.exit(res.returncode)
        wasm_size = os.path.getsize(os.path.join(ROOT, "matchingEngine.wasm"))
        print(f"[Build] C++20 matchingEngine.wasm built OK ({wasm_size} bytes)")
    else:
        print("[Build] ERROR: zig compiler not found for C++ WASM build", file=sys.stderr)
        sys.exit(1)

    # 3. Build Rust rust_quant_core.wasm
    if cargo:
        env = os.environ.copy()
        cargo_bin = os.path.dirname(cargo)
        env["PATH"] = cargo_bin + os.pathsep + env.get("PATH", "")
        rust_dir = os.path.join(ROOT, "rust")
        res = subprocess.run(
            [cargo, "build", "--target", "wasm32-unknown-unknown", "--release"],
            cwd=rust_dir,
            env=env,
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            print("[Build] Rust WASM stderr:\n" + res.stderr)
            sys.exit(res.returncode)
        built_wasm = os.path.join(rust_dir, "target", "wasm32-unknown-unknown", "release", "riskos_core.wasm")
        out_wasm = os.path.join(ROOT, "rust_quant_core.wasm")
        shutil.copy2(built_wasm, out_wasm)
        print(f"[Build] Rust rust_quant_core.wasm built OK ({os.path.getsize(out_wasm)} bytes)")
    else:
        print("[Build] ERROR: cargo not found for Rust WASM build", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
