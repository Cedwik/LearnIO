#!/bin/sh
# Compile le cœur Rust en WebAssembly et le place dans docs/ (le site).
# Prérequis, une seule fois : rustup target add wasm32-unknown-unknown
set -eu
cd "$(dirname "$0")/core"
cargo test
cargo build --release --target wasm32-unknown-unknown ${LEARNIO_CARGO_FLAGS:-}
cp target/wasm32-unknown-unknown/release/learnio_core.wasm ../docs/learnio_core.wasm
echo "docs/learnio_core.wasm mis à jour"
cd .. && ./assemble-site.sh
