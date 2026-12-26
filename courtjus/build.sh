#!/bin/sh
# Court-Jus : lance les tests du cœur, le compile en WebAssembly et le place dans docs/courtjus/ (le site).
# Prérequis, une seule fois : rustup target add wasm32-unknown-unknown
set -eu
cd "$(dirname "$0")/core"
cargo test
cargo build --release --target wasm32-unknown-unknown ${COURTJUS_CARGO_FLAGS:-}
cp target/wasm32-unknown-unknown/release/courtjus_core.wasm ../../docs/courtjus/courtjus_core.wasm
echo "docs/courtjus/courtjus_core.wasm mis à jour"
